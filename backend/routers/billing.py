"""Razorpay checkout for courses (one-time orders) and monthly subscriptions.

Amounts always come from the server catalog; access is granted only after a verified signature
plus a server-side status fetch, or a signed webhook. Fulfilment is idempotent.
"""

import hmac
import json
import logging
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from pymongo.errors import DuplicateKeyError

from lib.access import FREE_MAINS_PER_DAY, FREE_MENTOR_PER_DAY, active_course_ids, grant, is_premium, is_valid, usage
from lib.activity import record_activity
from lib.auth import current_user, require_user
from lib.db import db
from lib.invoices import ensure_payment_invoice, gst_amount_paise
from lib.orders import mark_paid
from lib.pay_settings import razorpay_creds
from lib.razorpay import live_creds, rzp, sign, valid_signature
from models.billing import (
    AiUsage, BillingConfig, CheckoutIn, CheckoutOut, CourseContents, DemoConfirmIn, EntitlementOut, MyAccess, VerifyIn,
)
from models.content import Material, TestSeries

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/billing")
webhook_router = APIRouter()


def _now() -> datetime:
    return datetime.now(timezone.utc)


@router.get("/config", response_model=BillingConfig)
async def config():
    c = await razorpay_creds()
    return BillingConfig(enabled=c.usable, key_id="" if c.demo else c.key_id, mode=c.mode if c.enabled else "",
                         demo=c.usable and c.demo, webhook=bool(c.webhook_secret))


async def _my_access(user: dict) -> MyAccess:
    ents = await db.entitlements.find({"user_id": user["id"]}).to_list(100)
    titles = {c["id"]: c["title"] async for c in db.courses.find({"id": {"$in": [e["course_id"] for e in ents]}}, {"id": 1, "title": 1})}
    premium = await is_premium(user)
    mains, mentor = await usage(user)
    return MyAccess(
        premium=premium,
        course_ids=sorted(await active_course_ids(user)),
        entitlements=[EntitlementOut(course_id=e["course_id"], course_title=titles.get(e["course_id"], "Course"), kind=e.get("kind", "course"),
                                     active=is_valid(e), cancelled=e.get("cancelled", False), expires_at=e.get("expires_at")) for e in ents],
        usage=AiUsage(mains_used=mains, mains_limit=0 if premium else FREE_MAINS_PER_DAY,
                      mentor_used=mentor, mentor_limit=0 if premium else FREE_MENTOR_PER_DAY),
    )


@router.get("/me", response_model=MyAccess)
async def my_access(user: dict = Depends(require_user)):
    return await _my_access(user)


async def _plan_for(course: dict, amount: int) -> str:
    cached = await db.rzp_plans.find_one({"course_id": course["id"], "amount": amount})
    if cached:
        return cached["plan_id"]
    plan = await rzp("POST", "/plans", {"period": "monthly", "interval": 1,
                                        "item": {"name": course["title"][:80], "amount": amount, "currency": "INR"},
                                        "notes": {"course_id": course["id"]}})
    await db.rzp_plans.insert_one({"course_id": course["id"], "amount": amount, "plan_id": plan["id"], "created_at": _now()})
    return plan["id"]


@router.post("/checkout", response_model=CheckoutOut)
async def checkout(body: CheckoutIn, user: dict = Depends(require_user)):
    course = await db.courses.find_one({"id": body.course_id, "published": True}, {"_id": 0})
    if not course:
        raise HTTPException(404, "Course not found")
    if course["id"] in await active_course_ids(user):
        raise HTTPException(409, "You already have access to this course")
    if course.get("ships_kit") and course.get("kind") != "subscription":
        raise HTTPException(409, "This course ships a printed kit — check out with a delivery address")
    base_amount = int(round(float(course.get("price", 0)) * 100))
    if base_amount < 100:
        raise HTTPException(422, "This course is not on sale yet")
    gst_cfg = await db.invoice_settings.find_one({"key": "main"}, {"_id": 0}) or {}
    gst_rate = float(gst_cfg.get("gst_rate") or 0)
    original_amount = base_amount + gst_amount_paise(base_amount, gst_rate)
    if course.get("kind") == "subscription" and body.coins_to_apply:
        raise HTTPException(422, "KapaCoins can be applied to one-time course purchases, not recurring subscription installments")
    rules_doc = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "coin_economy": 1}) or {}
    from routers.coins import DEFAULT_RULES
    coin_rules = {**DEFAULT_RULES, **(rules_doc.get("coin_economy") or {})}
    wallet = await db.coin_wallets.find_one({"user_id": str(user["id"])}) or {}
    rate = float(coin_rules.get("coin_to_inr_rate", 1))
    max_discount_paise = int(original_amount * float(coin_rules.get("max_coin_discount_pct", 50)) / 100)
    max_coins = min(int(wallet.get("balance", 0)), int(max_discount_paise / (rate * 100))) if rate > 0 else 0
    coins_used = min(body.coins_to_apply, max_coins)
    coin_discount_paise = int(round(coins_used * rate * 100))
    amount = max(0, original_amount - coin_discount_paise)
    checkout_id = body.checkout_id.strip() or uuid.uuid4().hex
    if coins_used and await db.payments.find_one({"user_id": user["id"], "coin_checkout_id": checkout_id}):
        raise HTTPException(409, "This coin checkout was already started; refresh the course page before trying again")
    tax_snapshot = {"gst_rate": gst_rate, "seller_state": gst_cfg.get("state", ""),
                    "customer_state": user.get("state", ""), "invoice_prefix": gst_cfg.get("invoice_prefix", "INV/")}
    creds = await razorpay_creds()
    notes = {"user_id": user["id"], "course_id": course["id"], "coin_checkout_id": checkout_id, "coins_used": coins_used, "coin_discount_paise": coin_discount_paise, "original_amount": original_amount}
    if amount == 0:
        if not coins_used:
            raise HTTPException(422, "A free checkout requires KapaCoins")
        payment_id = str(uuid.uuid4())
        record = {"id": payment_id, **notes, **tax_snapshot, "kind": "course", "order_id": f"coins_{uuid.uuid4().hex[:20]}", "amount": 0, "base_amount": base_amount, "status": "paid", "payment_id": "kapacoins", "created_at": _now(), "paid_at": _now(), "coin_paid": True}
        await db.payments.insert_one(record)
        from routers.coins import _spend
        try:
            await _spend(str(user["id"]), coins_used, f"Course unlock: {course['title']}", "course_checkout", f"course-checkout:{checkout_id}")
        except HTTPException:
            await db.payments.delete_one({"id": payment_id})
            raise
        await grant(str(user["id"]), course["id"], "course", None, f"coins:{checkout_id}")
        await record_activity(str(user["id"]), "purchase_completed", "/my-courses", {"course_id": course["id"], "amount_paise": 0, "coins_used": coins_used})
        return CheckoutOut(mode="coins", key_id="", order_id=record["order_id"], amount=0, original_amount=original_amount, coins_used=coins_used, coin_discount_paise=coin_discount_paise, name=course["title"], description="Unlocked entirely with KapaCoins")
    if creds.usable and creds.demo:  # dummy test key → simulated payment, confirmed by /billing/demo-confirm
        demo_id = f"demo_{uuid.uuid4().hex[:20]}"
        await db.payments.insert_one({"id": str(uuid.uuid4()), **notes, **tax_snapshot, "kind": course.get("kind", "course"), "order_id": demo_id,
                                      "amount": amount, "base_amount": base_amount, "status": "created", "demo": True, "created_at": _now()})
        if coins_used:
            from routers.coins import _spend
            await _spend(str(user["id"]), coins_used, f"Course checkout: {course['title']}", "course_checkout", f"course-checkout:{checkout_id}")
        return CheckoutOut(mode="demo", key_id="", order_id=demo_id, amount=amount, original_amount=original_amount, coins_used=coins_used, coin_discount_paise=coin_discount_paise, name=course["title"],
                           description="DEMO payment · no real money moves", prefill_name=user.get("name", ""), prefill_email=user.get("email", ""))
    creds = await live_creds()
    common = dict(key_id=creds.key_id, amount=amount, name=course["title"], prefill_name=user.get("name", ""), prefill_email=user.get("email", ""))
    if course.get("kind") == "subscription":
        plan_id = await _plan_for(course, amount)
        sub = await rzp("POST", "/subscriptions", {"plan_id": plan_id, "total_count": 60, "quantity": 1, "customer_notify": 1, "notes": notes})
        await db.payments.insert_one({"id": str(uuid.uuid4()), **notes, **tax_snapshot, "kind": "subscription", "subscription_id": sub["id"],
                                      "amount": amount, "base_amount": base_amount, "status": "created", "created_at": _now()})
        return CheckoutOut(mode="subscription", subscription_id=sub["id"], original_amount=original_amount, description=f"Monthly plan · ₹{amount // 100}/month", **common)
    order = await rzp("POST", "/orders", {"amount": amount, "currency": "INR", "receipt": f"c_{uuid.uuid4().hex[:24]}", "notes": notes})
    record = {"id": str(uuid.uuid4()), **notes, **tax_snapshot, "kind": "course", "order_id": order["id"], "amount": amount, "base_amount": base_amount, "status": "created", "created_at": _now()}
    await db.payments.insert_one(record)
    if coins_used:
        from routers.coins import _spend
        try:
            await _spend(str(user["id"]), coins_used, f"Course checkout: {course['title']}", "course_checkout", f"course-checkout:{checkout_id}")
        except HTTPException:
            await db.payments.delete_one({"id": record["id"]})
            raise
    return CheckoutOut(mode="order", order_id=order["id"], original_amount=original_amount, coins_used=coins_used, coin_discount_paise=coin_discount_paise, description="One-time purchase · lifetime access", **common)


async def _fulfil_order(rec: dict, payment_id: str) -> None:
    await db.payments.update_one({"id": rec["id"]}, {"$set": {"status": "paid", "payment_id": payment_id, "paid_at": _now()}})
    await grant(rec["user_id"], rec["course_id"], "course", None, f"pay:{payment_id}")
    await ensure_payment_invoice(rec["id"])
    if rec.get("status") != "paid":
        await record_activity(rec["user_id"], "purchase_completed", "/my-courses", {
            "course_id": rec["course_id"], "amount_paise": rec.get("amount", 0),
        })


async def _fulfil_subscription(rec: dict, sub: dict) -> None:
    end = sub.get("current_end")
    expires = datetime.fromtimestamp(end, timezone.utc) + timedelta(days=2) if end else _now() + timedelta(days=32)
    await db.payments.update_one({"id": rec["id"]}, {"$set": {"status": sub.get("status", "active")}})
    await grant(rec["user_id"], rec["course_id"], "subscription", expires, f"sub:{sub['id']}", subscription_id=sub["id"])


@router.post("/demo-confirm", response_model=MyAccess)
async def demo_confirm(body: DemoConfirmIn, user: dict = Depends(require_user)):
    """DEMO only: completes a simulated payment while Razorpay runs on the dummy test key."""
    creds = await razorpay_creds()
    if not (creds.usable and creds.demo):
        raise HTTPException(403, "Demo payments are off — real Razorpay keys are active")
    rec = await db.payments.find_one({"order_id": body.order_id, "user_id": user["id"], "demo": True})
    if not rec:
        raise HTTPException(404, "Unknown demo order")
    if rec["status"] != "paid":
        await db.payments.update_one({"id": rec["id"]}, {"$set": {"status": "paid", "payment_id": f"demo_pay_{uuid.uuid4().hex[:12]}", "paid_at": _now()}})
        if rec.get("kind") == "subscription":
            await grant(rec["user_id"], rec["course_id"], "subscription", _now() + timedelta(days=30), f"demo:{rec['order_id']}")
        else:
            await grant(rec["user_id"], rec["course_id"], "course", None, f"demo:{rec['order_id']}")
    if rec.get("kind") != "subscription":
        await ensure_payment_invoice(rec["id"])
        if rec["status"] != "paid":
            await record_activity(rec["user_id"], "purchase_completed", "/my-courses", {
                "course_id": rec["course_id"], "amount_paise": rec.get("amount", 0),
            })
    return await _my_access(user)


@router.post("/verify", response_model=MyAccess)
async def verify(body: VerifyIn, user: dict = Depends(require_user)):
    creds = await live_creds()
    if body.razorpay_order_id:
        rec = await db.payments.find_one({"order_id": body.razorpay_order_id, "user_id": user["id"]})
        if not rec:
            raise HTTPException(404, "Unknown order")
        if not valid_signature(creds, f"{rec['order_id']}|{body.razorpay_payment_id}", body.razorpay_signature):
            raise HTTPException(400, "Invalid payment signature")
        pay = await rzp("GET", f"/payments/{body.razorpay_payment_id}", creds=creds)
        if pay.get("order_id") != rec["order_id"] or pay.get("amount") != rec["amount"]:
            raise HTTPException(400, "Payment does not match the order")
        if pay.get("status") == "authorized":
            pay = await rzp("POST", f"/payments/{pay['id']}/capture", {"amount": rec["amount"], "currency": "INR"}, creds=creds)
        if pay.get("status") != "captured":
            raise HTTPException(409, "Payment is not complete yet — access unlocks as soon as it is confirmed")
        await _fulfil_order(rec, pay["id"])
    elif body.razorpay_subscription_id:
        rec = await db.payments.find_one({"subscription_id": body.razorpay_subscription_id, "user_id": user["id"]})
        if not rec:
            raise HTTPException(404, "Unknown subscription")
        if not valid_signature(creds, f"{body.razorpay_payment_id}|{rec['subscription_id']}", body.razorpay_signature):
            raise HTTPException(400, "Invalid subscription signature")
        sub = await rzp("GET", f"/subscriptions/{rec['subscription_id']}", creds=creds)
        if sub.get("status") not in ("authenticated", "active"):
            raise HTTPException(409, "Subscription is not active yet — access unlocks as soon as it is confirmed")
        await _fulfil_subscription(rec, sub)
    else:
        raise HTTPException(422, "order or subscription id required")
    return await _my_access(user)


@router.post("/subscriptions/{course_id}/cancel", response_model=MyAccess)
async def cancel_subscription(course_id: str, user: dict = Depends(require_user)):
    ent = await db.entitlements.find_one({"user_id": user["id"], "course_id": course_id, "kind": "subscription"})
    if not ent or not ent.get("subscription_id"):
        raise HTTPException(404, "No subscription for this course")
    await rzp("POST", f"/subscriptions/{ent['subscription_id']}/cancel", {"cancel_at_cycle_end": 1})
    await db.entitlements.update_one({"_id": ent["_id"]}, {"$set": {"cancelled": True}})
    return await _my_access(user)


@router.get("/courses/{course_id}/contents", response_model=CourseContents)
async def course_contents(course_id: str, user: dict | None = Depends(current_user)):
    if not await db.courses.find_one({"id": course_id}):
        raise HTTPException(404, "Course not found")
    unlocked = course_id in await active_course_ids(user)
    mats = []
    for d in await db.materials.find({"course_id": course_id}, {"_id": 0}).sort("created_at", 1).to_list(300):
        m = Material(**d)
        if not unlocked:
            m.url, m.body, m.locked = "", "", True
        mats.append(m.model_dump(mode="json"))
    tests = [TestSeries(**t) for t in await db.tests.find({"course_id": course_id}, {"_id": 0}).to_list(100)]
    return CourseContents(course_id=course_id, unlocked=unlocked, materials=mats,
                          tests=[{"id": t.id, "title": t.title, "duration_mins": t.duration_mins, "question_count": len(t.question_ids), "locked": not unlocked} for t in tests])


# Razorpay dashboard → Webhooks: <APP_URL>/api/razorpay/webhook (signed with RAZORPAY_WEBHOOK_SECRET).
@webhook_router.post("/razorpay/webhook")
async def razorpay_webhook(request: Request):
    creds = await razorpay_creds()
    secret = creds.webhook_secret
    if not secret or creds.demo:
        raise HTTPException(503, "webhook not configured")
    raw = await request.body()
    if not hmac.compare_digest(sign(raw, secret), request.headers.get("x-razorpay-signature", "")):
        raise HTTPException(400, "invalid signature")
    event_id = request.headers.get("x-razorpay-event-id") or sign(raw, "dedupe")
    try:
        await db.webhook_events.insert_one({"event_id": event_id, "at": _now()})
    except DuplicateKeyError:
        return {"ok": True, "duplicate": True}
    event = json.loads(raw)
    name, payload = event.get("event", ""), event.get("payload", {})
    if name in ("payment.captured", "order.paid"):
        pay = payload.get("payment", {}).get("entity", {})
        rec = await db.payments.find_one({"order_id": pay.get("order_id")}) if pay.get("order_id") else None
        if rec and rec.get("kind") == "course" and pay.get("amount") == rec["amount"]:
            await _fulfil_order(rec, pay["id"])
        elif rec and rec.get("kind") == "store" and pay.get("amount") == rec["amount"]:
            order = await db.orders.find_one({"order_id": rec["store_order_id"]})
            if order:
                await mark_paid(order, "razorpay", pay["id"])
        elif rec and rec.get("kind") == "batch" and pay.get("amount") == rec["amount"]:
            from routers.teacher_batches import _finish_enrollment
            await _finish_enrollment(rec, pay["id"])
    elif name == "payment.failed":
        pay = payload.get("payment", {}).get("entity", {})
        if pay.get("order_id"):
            rec = await db.payments.find_one({"order_id": pay["order_id"], "status": "created"})
            if not rec or rec.get("kind") != "batch":
                await db.payments.update_one({"order_id": pay["order_id"], "status": "created"}, {"$set": {"status": "failed"}})
    elif name.startswith("subscription."):
        sub = payload.get("subscription", {}).get("entity", {})
        rec = await db.payments.find_one({"subscription_id": sub.get("id")}) if sub.get("id") else None
        if rec:
            if name in ("subscription.authenticated", "subscription.activated", "subscription.charged", "subscription.resumed"):
                await _fulfil_subscription(rec, sub)
            elif name in ("subscription.halted", "subscription.paused", "subscription.completed"):
                await db.entitlements.update_one({"user_id": rec["user_id"], "course_id": rec["course_id"]}, {"$set": {"status": "inactive"}})
            elif name == "subscription.cancelled":
                await db.entitlements.update_one({"user_id": rec["user_id"], "course_id": rec["course_id"]}, {"$set": {"cancelled": True}})
    return {"ok": True}
