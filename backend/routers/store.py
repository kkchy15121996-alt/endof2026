"""Customer store + checkout with delivery: books / printed notes, courses that ship a printed kit,
Razorpay (or DEMO on the dummy test key), UPI QR to the merchant VPA, Cash on Delivery, order tracking."""

import base64
import io
import random
import time
import uuid
from datetime import datetime, timezone
from urllib.parse import quote as urlquote

import qrcode
from fastapi import APIRouter, Depends, HTTPException
from starlette.concurrency import run_in_threadpool

from lib.access import active_course_ids
from lib.activity import record_activity
from lib.auth import require_admin, require_user, role_of
from lib.db import db
from lib.invoices import ensure_order_invoice, gst_amount_paise
from lib.orders import LABELS, STEPS, delivery_fee, event, mark_paid
from lib.pay_settings import get_settings, razorpay_creds
from lib.razorpay import live_creds, rzp, valid_signature
from models.store import (
    OrderIn, OrderLine, OrderOut, PayMethod, PlaceOrderOut, Product, QuoteIn, QuoteOut, RazorpayOpen, RazorpayVerifyIn,
    ShipStatusIn, TrackingOut, TrackStep, UpiQr, UtrIn,
)
from routers.shipping import CARRIERS, INDIAN_STATES, apply_status, get_shipping, serviceable

router = APIRouter(prefix="/store")
admin_router = APIRouter(prefix="/admin/orders", dependencies=[Depends(require_admin)])


@router.get("/products", response_model=list[Product])
async def products():
    return [Product(**p) for p in await db.products.find({"published": True}, {"_id": 0}).sort("created_at", -1).to_list(200)]


async def _quote(body: QuoteIn, user: dict | None) -> tuple[QuoteOut, int]:
    lines: list[OrderLine] = []
    grams = 0
    if body.course_id:
        c = await db.courses.find_one({"id": body.course_id, "published": True}, {"_id": 0})
        if not c or not c.get("ships_kit"):
            raise HTTPException(404, "Course not found")
        if user and c["id"] in await active_course_ids(user):
            raise HTTPException(409, "You already have access to this course")
        lines.append(OrderLine(kind="course", ref_id=c["id"], title=f"{c['title']} + {c.get('kit_title') or 'printed kit'}", qty=1, unit_price=float(c["price"]), amount=float(c["price"])))
        grams += 1000
    for it in body.items:
        if it.qty < 1 or it.qty > 20:
            raise HTTPException(422, "Quantity must be between 1 and 20")
        p = await db.products.find_one({"id": it.product_id, "published": True}, {"_id": 0})
        if not p:
            raise HTTPException(404, "A product in your cart is no longer available")
        lines.append(OrderLine(kind="product", ref_id=p["id"], title=p["title"], qty=it.qty, unit_price=float(p["price"]), amount=round(float(p["price"]) * it.qty, 2)))
        grams += int(p.get("weight_grams") or 500) * it.qty
    if not lines:
        raise HTTPException(422, "Your cart is empty")
    ship = await get_shipping()
    pay = await get_settings()
    subtotal = round(sum(ln.amount for ln in lines), 2)
    gst_cfg = await db.invoice_settings.find_one({"key": "main"}, {"_id": 0}) or {}
    gst_rate = float(gst_cfg.get("gst_rate") or 0)
    gst_amount = gst_amount_paise(round(subtotal * 100), gst_rate) / 100
    coin_discount = 0.0
    if user and body.coins_to_apply > 0:
        from routers.coins import DEFAULT_RULES
        coin_settings = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "coin_economy": 1}) or {}
        rules = {**DEFAULT_RULES, **(coin_settings.get("coin_economy") or {})}
        wallet = await db.coin_wallets.find_one({"user_id": str(user["id"])}) or {}
        rate = float(rules.get("coin_to_inr_rate", 1))
        if rate > 0:
            maximum = round((subtotal + gst_amount) * float(rules.get("max_coin_discount_pct", 50)) / 100, 2)
            usable_coins = min(int(body.coins_to_apply), int(wallet.get("balance", 0)), int(maximum / rate))
            coin_discount = round(usable_coins * rate, 2)
    fee, label = delivery_fee(ship, body.state, subtotal, sum(ln.qty for ln in lines), grams)
    ok, msg = serviceable(ship, body.pincode)
    has_course = any(ln.kind == "course" for ln in lines)
    rz, cod, upi = await razorpay_creds(), pay["cod"], pay["upi_direct"]
    methods = [
        PayMethod(key="razorpay", label="Card / UPI / Netbanking (Razorpay)", available=rz.usable,
                  note="DEMO — no real money" if rz.usable and rz.demo else ("" if rz.usable else "Not set up yet")),
        PayMethod(key="upi_qr", label="Scan UPI QR", available=bool(upi.get("enabled") and upi.get("vpa")), note=f"Pay to {upi.get('vpa', '')}"),
        PayMethod(key="cod", label="Cash on Delivery", available=bool(cod.get("enabled")) and not has_course,
                  note="Not available for courses" if has_course else (f"+₹{cod.get('extra_fee', 0)} COD fee" if cod.get("extra_fee") else "")),
    ]
    cod_fee = float(cod.get("extra_fee") or 0)
    q = QuoteOut(lines=lines, subtotal=subtotal, gst_amount=gst_amount, delivery_fee=fee, delivery_label=label, cod_fee=cod_fee, total=round(subtotal + fee + gst_amount - coin_discount, 2), coin_discount=coin_discount,
                 needs_shipping=True, serviceable=ok, serviceable_message=msg, methods=methods, states=INDIAN_STATES)
    return q, grams


@router.post("/quote", response_model=QuoteOut)
async def quote(body: QuoteIn, user: dict = Depends(require_user)):
    return (await _quote(body, user))[0]


def _out(o: dict) -> OrderOut:
    s = o.get("shipping", {})
    return OrderOut(order_id=o["order_id"], customer_name=o.get("customer_name", ""), email=o.get("email", ""), lines=o["lines"],
                    subtotal=o["subtotal"], gst_amount=o.get("gst_amount", 0), coin_discount=o.get("coin_discount", 0), coins_used=o.get("coins_used", 0), delivery_fee=o["delivery_fee"], cod_fee=o.get("cod_fee", 0), total=o["total"], address=o["address"],
                    needs_shipping=o.get("needs_shipping", True), payment=o["payment"], shipping_status=s.get("status", "order_confirmed"),
                    carrier=s.get("carrier") or "", awb=s.get("awb") or "", created_at=o["created_at"])


def _qr_png(payload: str) -> str:
    qr = qrcode.QRCode(box_size=8, border=2, error_correction=qrcode.constants.ERROR_CORRECT_M)
    qr.add_data(payload)
    qr.make(fit=True)
    buf = io.BytesIO()
    qr.make_image(fill_color="#0a0a0a", back_color="white").save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


async def _upi(order: dict) -> UpiQr:
    upi = (await get_settings())["upi_direct"]
    p = order["payment"]
    params = f"pa={p['vpa']}&pn={urlquote(upi.get('merchant_name', ''))}&am={order['total']:.2f}&tr={p['txn_ref']}&tn={urlquote('Order ' + order['order_id'])}&cu=INR"
    uri = f"upi://pay?{params}"
    return UpiQr(order_id=order["order_id"], amount=order["total"], vpa=p["vpa"], merchant_name=upi.get("merchant_name", ""), upi_uri=uri,
                 qr_png=await run_in_threadpool(_qr_png, uri), expires_at=p["expires_at"], time_to_pay_mins=int(upi.get("time_to_pay_mins", 15)),
                 verification_mode=upi.get("verification_mode", "with_confirmation"),
                 deep_links={"gpay": f"tez://upi/pay?{params}", "phonepe": f"phonepe://pay?{params}", "paytm": f"paytmmp://pay?{params}"})


def _rzp_open(order: dict, key_id: str, user: dict) -> RazorpayOpen:
    return RazorpayOpen(key_id=key_id, order_id=order["payment"].get("razorpay_order_id", ""), amount=int(round(order["total"] * 100)),
                        name=f"Order {order['order_id']}", prefill_name=order["address"]["name"], prefill_email=user.get("email", ""),
                        prefill_contact=order["address"]["phone"])


@router.post("/orders", response_model=PlaceOrderOut)
async def place_order(body: OrderIn, user: dict = Depends(require_user)):
    q, _ = await _quote(body, user)
    addr = body.address
    if addr.state not in INDIAN_STATES:
        raise HTTPException(422, "Choose your state from the list")
    ok, msg = serviceable(await get_shipping(), addr.pincode)
    if not ok:
        raise HTTPException(422, msg)
    if not addr.phone.strip().lstrip("+").replace(" ", "").isdigit() or len(addr.phone.strip()) < 10:
        raise HTTPException(422, "Enter a valid phone number")
    method = next((m for m in q.methods if m.key == body.payment_method), None)
    if not method or not method.available:
        raise HTTPException(422, "That payment method is not available for this order")
    cod_fee = q.cod_fee if method.key == "cod" else 0.0
    gst_cfg = await db.invoice_settings.find_one({"key": "main"}, {"_id": 0}) or {}
    gst_rate = float(gst_cfg.get("gst_rate") or 0)
    gst_amount = gst_amount_paise(round(q.subtotal * 100), gst_rate) / 100
    gst_amount = q.gst_amount
    total = round(q.total + cod_fee, 2)
    order_id = f"KR{datetime.now(timezone.utc).strftime('%y%m%d')}{random.randint(1000, 9999)}"
    payment: dict = {"method": method.key, "status": "pending", "demo": False, "utr": "", "customer_utr": "", "reject_reason": ""}
    rz = await razorpay_creds()
    if method.key == "cod":
        payment["status"] = "cod_pending"
    elif method.key == "upi_qr":
        upi = (await get_settings())["upi_direct"]
        payment.update(vpa=upi["vpa"], txn_ref=f"KR{int(time.time() * 1000)}{order_id[-4:]}", expires_at=time.time() + int(upi.get("time_to_pay_mins", 15)) * 60)
    elif rz.demo:
        payment["demo"] = True
    else:
        rzo = await rzp("POST", "/orders", {"amount": int(round(total * 100)), "currency": "INR", "receipt": order_id, "notes": {"order_id": order_id, "user_id": user["id"]}}, creds=await live_creds())
        payment["razorpay_order_id"] = rzo["id"]
    order = {"order_id": order_id, "user_id": user["id"], "customer_name": addr.name, "email": user.get("email", ""),
             "lines": [ln.model_dump() for ln in q.lines], "subtotal": q.subtotal, "delivery_fee": q.delivery_fee, "cod_fee": cod_fee,
             "coin_discount": q.coin_discount, "coins_used": int(round(q.coin_discount / float(((await db.site_settings.find_one({"key":"main"},{"_id":0,"coin_economy":1}) or {}).get("coin_economy") or {}).get("coin_to_inr_rate",1)))) if q.coin_discount else 0,
             "total": total, "gst_amount": gst_amount, "gst_inclusive": False, "address": addr.model_dump(), "needs_shipping": True, "payment": payment, "created_at": datetime.now(timezone.utc),
             "gst_rate": gst_rate, "seller_state": gst_cfg.get("state", ""),
             "invoice_prefix": gst_cfg.get("invoice_prefix", "INV/"),
             "shipping": {"status": "order_confirmed", "carrier": None, "awb": None, "timeline": [event("order_placed", "Order placed")] +
                          ([event("order_confirmed", "Cash on Delivery order confirmed")] if method.key == "cod" else [])}}
    if order["coins_used"]:
        from routers.coins import _spend
        await _spend(str(user["id"]), order["coins_used"], f"Checkout order {order_id}", "checkout", f"checkout:{order_id}")
    await db.orders.insert_one(dict(order))
    await db.users.update_one({"id": user["id"]}, {"$set": {
        "name": addr.name, "mobile": addr.phone,
        "address": {"line1": addr.line1, "line2": addr.line2, "city": addr.city, "state": addr.state, "pincode": addr.pincode, "country": "India"},
    }})
    if payment.get("razorpay_order_id"):  # lets the Razorpay webhook settle this order too
        await db.payments.insert_one({"id": str(uuid.uuid4()), "user_id": user["id"], "kind": "store", "store_order_id": order_id,
                                      "order_id": payment["razorpay_order_id"], "amount": int(round(total * 100)), "status": "created", "created_at": datetime.now(timezone.utc)})
    return PlaceOrderOut(order=_out(order), demo=payment["demo"],
                         upi=await _upi(order) if method.key == "upi_qr" else None,
                         razorpay=_rzp_open(order, rz.key_id, user) if payment.get("razorpay_order_id") else None)


async def _mine(order_id: str, user: dict) -> dict:
    o = await db.orders.find_one({"order_id": order_id}, {"_id": 0})
    if not o or (o["user_id"] != user["id"] and role_of(user) != "admin"):
        raise HTTPException(404, "Order not found")
    p = o["payment"]
    if p["method"] == "upi_qr" and p["status"] == "pending" and time.time() > p.get("expires_at", 0):
        await db.orders.update_one({"order_id": order_id, "payment.status": "pending"}, {"$set": {"payment.status": "expired"}})
        p["status"] = "expired"
    return o


@router.get("/orders", response_model=list[OrderOut])
async def my_orders(user: dict = Depends(require_user)):
    return [_out(o) for o in await db.orders.find({"user_id": user["id"]}, {"_id": 0}).sort("created_at", -1).to_list(100)]


@router.get("/orders/{order_id}", response_model=OrderOut)
async def get_order(order_id: str, user: dict = Depends(require_user)):
    return _out(await _mine(order_id, user))


@router.post("/orders/{order_id}/upi", response_model=UpiQr)
async def regenerate_upi(order_id: str, user: dict = Depends(require_user)):
    o = await _mine(order_id, user)
    if o["payment"]["method"] != "upi_qr" or o["payment"]["status"] not in ("pending", "expired"):
        raise HTTPException(400, "This order is not waiting for a UPI payment")
    ttp = int((await get_settings())["upi_direct"].get("time_to_pay_mins", 15))
    o["payment"].update(status="pending", expires_at=time.time() + ttp * 60)
    await db.orders.update_one({"order_id": order_id}, {"$set": {"payment.status": "pending", "payment.expires_at": o["payment"]["expires_at"]}})
    return await _upi(o)


@router.post("/orders/{order_id}/utr", response_model=OrderOut)
async def submit_utr(order_id: str, body: UtrIn, user: dict = Depends(require_user)):
    utr = body.utr.strip()
    if not (utr.isdigit() and len(utr) == 12):
        raise HTTPException(422, "UTR must be exactly 12 digits")
    o = await _mine(order_id, user)
    if o["payment"]["method"] != "upi_qr" or o["payment"]["status"] not in ("pending", "awaiting_review", "expired"):
        raise HTTPException(400, f"Order is already {o['payment']['status']}")
    await db.orders.update_one({"order_id": order_id}, {"$set": {"payment.status": "awaiting_review", "payment.customer_utr": utr}})
    return _out(await _mine(order_id, user))


@router.post("/orders/{order_id}/demo-pay", response_model=OrderOut)
async def demo_pay(order_id: str, user: dict = Depends(require_user)):
    """DEMO only — completes a Razorpay order while the dummy test key is active."""
    o = await _mine(order_id, user)
    rz = await razorpay_creds()
    if not (o["payment"].get("demo") and rz.demo):
        raise HTTPException(403, "Demo payments are off — real Razorpay keys are active")
    await mark_paid(o, "razorpay_demo", f"DEMO{int(time.time())}")
    return _out(await _mine(order_id, user))


@router.post("/orders/{order_id}/razorpay-verify", response_model=OrderOut)
async def razorpay_verify(order_id: str, body: RazorpayVerifyIn, user: dict = Depends(require_user)):
    o = await _mine(order_id, user)
    creds = await live_creds()
    if o["payment"].get("razorpay_order_id") != body.razorpay_order_id:
        raise HTTPException(400, "Payment does not belong to this order")
    if not valid_signature(creds, f"{body.razorpay_order_id}|{body.razorpay_payment_id}", body.razorpay_signature):
        raise HTTPException(400, "Invalid payment signature")
    pay = await rzp("GET", f"/payments/{body.razorpay_payment_id}", creds=creds)
    amount = int(round(o["total"] * 100))
    if pay.get("order_id") != body.razorpay_order_id or pay.get("amount") != amount:
        raise HTTPException(400, "Payment does not match the order")
    if pay.get("status") == "authorized":
        pay = await rzp("POST", f"/payments/{pay['id']}/capture", {"amount": amount, "currency": "INR"}, creds=creds)
    if pay.get("status") != "captured":
        raise HTTPException(409, "Payment is not complete yet — we'll confirm it shortly")
    await mark_paid(o, "razorpay", pay["id"])
    return _out(await _mine(order_id, user))


@router.get("/orders/{order_id}/tracking", response_model=TrackingOut)
async def tracking(order_id: str, user: dict = Depends(require_user)):
    o = await _mine(order_id, user)
    s = o.get("shipping", {})
    cur = s.get("status", "order_confirmed")
    paid_or_cod = o["payment"]["status"] in ("paid", "cod_pending", "cod_collected")
    idx = (STEPS.index(cur) if cur in STEPS else len(STEPS) if cur == "rto" else 0) if paid_or_cod else -1
    carrier = s.get("carrier") or ""
    return TrackingOut(
        order_id=order_id, customer_name=o.get("customer_name", ""), total=o["total"], lines=o["lines"], needs_shipping=o.get("needs_shipping", True),
        payment=o["payment"], status=cur if paid_or_cod else "awaiting_payment", carrier=carrier,
        carrier_name=CARRIERS.get(carrier, {}).get("name", carrier), awb=s.get("awb") or "", tracking_url=s.get("tracking_url") or "",
        rider_name=s.get("rider_name") or "", rider_phone=s.get("rider_phone") or "",
        hyperlocal=carrier in ("shipday", "shadowfax") and bool(s.get("rider_phone")),
        steps=[TrackStep(key=k, label=LABELS[k], done=i <= idx, current=i == idx) for i, k in enumerate(STEPS)],
        timeline=s.get("timeline", []), returns=(await get_shipping())["returns_policy"],
    )


# ---------- admin: orders & fulfilment ----------
@admin_router.get("", response_model=list[OrderOut])
async def all_orders(limit: int = 100):
    return [_out(o) for o in await db.orders.find({}, {"_id": 0}).sort("created_at", -1).limit(min(limit, 300)).to_list(300)]


@admin_router.post("/{order_id}/shipping-status", response_model=OrderOut)
async def set_shipping_status(order_id: str, body: ShipStatusIn):
    if body.status not in STEPS + ["rto"]:
        raise HTTPException(422, "Unknown shipping status")
    if body.carrier and body.carrier not in CARRIERS:
        raise HTTPException(422, "Unknown carrier")
    if not await apply_status(order_id, body.status, body.carrier, {"awb": body.awb, "tracking_url": body.tracking_url}, body.note):
        raise HTTPException(404, "Order not found")
    return _out(await db.orders.find_one({"order_id": order_id}, {"_id": 0}))


@admin_router.post("/{order_id}/cod-collected", response_model=OrderOut)
async def cod_collected(order_id: str):
    res = await db.orders.update_one({"order_id": order_id, "payment.method": "cod", "payment.status": "cod_pending"},
                                     {"$set": {"payment.status": "cod_collected"}, "$push": {"shipping.timeline": event("cod_collected", "Cash collected on delivery")}})
    if not res.matched_count:
        raise HTTPException(400, "Not a pending COD order")
    await ensure_order_invoice(order_id)
    order = await db.orders.find_one({"order_id": order_id}, {"_id": 0})
    await record_activity(order["user_id"], "purchase_completed", f"/orders/{order_id}", {"order_id": order_id, "amount": order["total"]})
    return _out(order)
