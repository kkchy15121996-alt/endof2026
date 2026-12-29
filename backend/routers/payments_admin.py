"""Payment settings admin (merged from Kapa Pay): COD, India gateways (Razorpay Test + Live key boxes),
international gateways, GoKwik, UPI Direct, test-connection pings, UPI callback log and the confirm queue."""

import asyncio
import hashlib
import hmac
import json
import time
import uuid
from typing import Any

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from lib.auth import require_admin
from lib.db import db
from lib.orders import mark_paid, now_iso
from lib.pay_settings import SID, get_settings, is_masked, mask_doc, preserve, provider_section
from lib.razorpay import ping as razorpay_ping
from models.store import ReviewIn

admin_router = APIRouter(prefix="/admin/payments", dependencies=[Depends(require_admin)])
public_router = APIRouter(prefix="/payments")


class SettingsUpdate(BaseModel):
    cod: dict[str, Any] | None = None
    india_gateways: dict[str, Any] | None = None
    international_gateways: dict[str, Any] | None = None
    gokwik: dict[str, Any] | None = None
    upi_direct: dict[str, Any] | None = None


@admin_router.get("/settings")
async def read_settings():
    return mask_doc(await get_settings())


@admin_router.put("/settings")
async def update_settings(payload: SettingsUpdate):
    stored = await get_settings()
    data = preserve(payload.model_dump(exclude_none=True), stored)
    rz = data.get("india_gateways", {}).get("razorpay")
    if rz and rz.get("mode") not in (None, "test", "live"):
        raise HTTPException(422, "mode must be test or live")
    for mode in ("test", "live"):
        kid = (rz or {}).get(f"{mode}_key_id", "")
        if kid and not kid.startswith(f"rzp_{mode}_"):
            raise HTTPException(422, f"{mode.title()} Key ID must start with rzp_{mode}_")
    data["updated_at"] = now_iso()
    await db.payment_settings.update_one({"_id": SID}, {"$set": data}, upsert=True)
    return mask_doc(await get_settings())


# ---------- test connection ----------
class TestConnectionReq(BaseModel):
    provider: str
    mode: str = ""  # razorpay only: test | live
    credentials: dict[str, Any] | None = None


def _fail(msg: str) -> dict:
    return {"success": False, "message": msg}


async def _ping(provider: str, c: dict, h: httpx.AsyncClient) -> dict:
    g = lambda k: str(c.get(k, "")).strip()  # noqa: E731
    if provider == "cashfree":
        if not g("app_id") or not g("secret_key"):
            return _fail("App ID and Secret Key are required")
        r = await h.get("https://api.cashfree.com/pg/orders", params={"limit": 1},
                        headers={"x-client-id": g("app_id"), "x-client-secret": g("secret_key"), "x-api-version": "2023-08-01"})
        return {"success": True, "message": "Cashfree authenticated"} if r.status_code in (200, 400) else _fail("Invalid App ID or Secret Key" if r.status_code in (401, 403) else f"Cashfree error ({r.status_code})")
    if provider == "phonepe":
        if not g("merchant_id") or not g("salt_key"):
            return _fail("Merchant ID and Salt Key are required")
        path = f"/pg/v1/status/{g('merchant_id')}/test_ping"
        checksum = hashlib.sha256((path + g("salt_key")).encode()).hexdigest() + "###" + (g("salt_index") or "1")
        r = await h.get(f"https://api-preprod.phonepe.com/apis/pg-sandbox{path}", headers={"X-VERIFY": checksum, "X-MERCHANT-ID": g("merchant_id")})
        return {"success": True, "message": "PhonePe authenticated"} if r.status_code in (200, 400) else _fail(f"PhonePe error ({r.status_code})")
    if provider == "paytm":
        if len(g("mid")) < 8 or len(g("merchant_key")) < 8:
            return _fail("MID or Merchant Key format looks invalid")
        return {"success": True, "message": "Paytm credentials format validated (not verified live)"}
    if provider == "payu":
        if not g("merchant_key") or not g("merchant_salt"):
            return _fail("Merchant Key and Salt are required")
        hsh = hashlib.sha512(f"{g('merchant_key')}|verify_payment|test|{g('merchant_salt')}".encode()).hexdigest()
        r = await h.post("https://info.payu.in/merchant/postservice.php?form=2", data={"key": g("merchant_key"), "command": "verify_payment", "var1": "test", "hash": hsh})
        if r.status_code != 200:
            return _fail(f"PayU error ({r.status_code})")
        return _fail("Invalid Merchant Key or Salt") if "invalid" in r.text.lower() and "hash" in r.text.lower() else {"success": True, "message": "PayU authenticated"}
    if provider == "zoho":
        if not g("client_id") or not g("refresh_token"):
            return _fail("Client ID and Refresh Token are required")
        r = await h.post("https://accounts.zoho.in/oauth/v2/token", data={"refresh_token": g("refresh_token"), "client_id": g("client_id"), "client_secret": g("client_secret"), "grant_type": "refresh_token"})
        return {"success": True, "message": "Zoho Payments authenticated"} if r.status_code == 200 and "access_token" in r.text else _fail("Invalid Zoho credentials")
    if provider == "stripe":
        if not g("secret_key"):
            return _fail("Secret Key is required")
        r = await h.get("https://api.stripe.com/v1/balance", auth=(g("secret_key"), ""))
        return {"success": True, "message": "Stripe authenticated"} if r.status_code == 200 else _fail("Invalid Stripe Secret Key" if r.status_code == 401 else f"Stripe error ({r.status_code})")
    if provider == "paypal":
        if not g("client_id") or not g("client_secret"):
            return _fail("Client ID and Client Secret are required")
        r = await h.post("https://api-m.paypal.com/v1/oauth2/token", auth=(g("client_id"), g("client_secret")), data={"grant_type": "client_credentials"})
        return {"success": True, "message": "PayPal authenticated"} if r.status_code == 200 else _fail("Invalid PayPal credentials" if r.status_code == 401 else f"PayPal error ({r.status_code})")
    if provider == "gokwik":
        if not (g("mid") and g("app_id") and g("app_secret")):
            return _fail("MID, App ID and App Secret are required")
        return {"success": True, "message": "GoKwik credentials format validated (not verified live)"}
    raise HTTPException(400, "Unsupported provider")


@admin_router.post("/test-connection")
async def test_connection(req: TestConnectionReq):
    stored = await get_settings()
    creds = dict(provider_section(stored, req.provider))
    for k, v in (req.credentials or {}).items():
        if not (is_masked(v) or v == ""):
            creds[k] = v
    if req.provider == "razorpay":
        mode = "live" if req.mode == "live" else "test"
        ok, msg = await razorpay_ping(str(creds.get(f"{mode}_key_id", "")).strip(), str(creds.get(f"{mode}_key_secret", "")).strip())
        demo = ok and str(creds.get(f"{mode}_key_id", "")).lower().startswith("rzp_test_demo")
        await db.payment_settings.update_one({"_id": SID}, {"$set": {f"india_gateways.razorpay.status_{mode}": "demo" if demo else "connected" if ok else "error"}})
        return {"success": ok, "message": msg}
    try:
        async with httpx.AsyncClient(timeout=10) as h:
            result = await _ping(req.provider, creds, h)
    except httpx.HTTPError as e:
        result = _fail(f"Network error: {type(e).__name__}")
    top = "india_gateways" if req.provider in stored["india_gateways"] else "international_gateways" if req.provider in stored["international_gateways"] else req.provider
    path = f"{top}.{req.provider}.status" if top != req.provider else f"{top}.status"
    await db.payment_settings.update_one({"_id": SID}, {"$set": {path: "connected" if result["success"] else "error"}})
    return result


# ---------- UPI Direct bank callbacks ----------
def _pick(body: dict, *keys: str):
    for src in (body, body.get("payload") if isinstance(body.get("payload"), dict) else {}):
        for k in keys:
            if src.get(k) not in (None, ""):
                return src[k]
    return None


async def process_callback(raw: bytes, signature: str | None, source: str) -> dict:
    try:
        body = json.loads(raw or b"{}")
    except ValueError:
        body = {}
    secret = (await get_settings())["upi_direct"].get("webhook_secret", "")
    if not secret:
        sig = "no_secret_configured"
    elif not signature:
        sig = "missing"
    else:
        sig = "valid" if hmac.compare_digest(hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest(), signature.strip()) else "invalid"
    ref = _pick(body, "order_id", "orderId", "order_ref", "reference", "merchantTranId", "tr")
    amount, utr = _pick(body, "amount", "amt", "txnAmount"), _pick(body, "utr", "rrn", "UTR", "RRN", "bankRRN")
    order = await db.orders.find_one({"$or": [{"order_id": ref}, {"payment.txn_ref": ref}]}) if ref else None
    if sig != "valid":
        result = "rejected"  # money is only settled on a correctly signed callback
    elif not order:
        result = "unmatched"
    elif order["payment"]["status"] == "paid":
        result = "duplicate"
    elif amount is not None and abs(float(amount) - float(order["total"])) > 0.01:
        result = "amount_mismatch"
    else:
        result = "settled"
        await mark_paid(order, "upi_direct", str(utr or ""))
    ev = {"id": str(uuid.uuid4()), "provider": "upi_direct", "source": source, "received_at": now_iso(), "signature_status": sig,
          "result": result, "order_id": order["order_id"] if order else ref, "amount": amount, "utr": utr, "body": body}
    await db.payment_callbacks.insert_one(dict(ev))
    return ev


@public_router.post("/webhook/upi_direct")
async def upi_webhook(request: Request):
    raw = await request.body()
    ev = await process_callback(raw, request.headers.get("X-HOD-Signature") or request.headers.get("X-Signature"), "live")
    return {"received": True, "result": ev["result"], "event_id": ev["id"]}


@admin_router.get("/webhook-events")
async def list_callbacks(limit: int = 20):
    return await db.payment_callbacks.find({}, {"_id": 0}).sort("received_at", -1).limit(min(limit, 100)).to_list(100)


@admin_router.delete("/webhook-events")
async def clear_callbacks():
    r = await db.payment_callbacks.delete_many({})
    return {"deleted": r.deleted_count}


class TestCallbackReq(BaseModel):
    order_id: str = ""


@admin_router.post("/webhook-events/test")
async def send_test_callback(req: TestCallbackReq):
    """DEMO helper: posts a correctly signed bank callback for a pending UPI order (or an unmatched one)."""
    secret = (await get_settings())["upi_direct"].get("webhook_secret", "")
    if not secret:
        raise HTTPException(400, "Generate and save a signing secret first")
    order = await db.orders.find_one({"order_id": req.order_id}) if req.order_id else None
    body = {"order_id": order["order_id"] if order else f"TEST{int(time.time())}", "amount": order["total"] if order else 1.0,
            "utr": str(int(time.time() * 1000))[-12:], "status": "SUCCESS"}
    raw = json.dumps(body).encode()
    return await process_callback(raw, hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest(), "test")


# ---------- confirm queue ----------
@admin_router.get("/pending-summary")
async def pending_summary():
    now = time.time()
    pending, awaiting, attention = await asyncio.gather(
        db.orders.count_documents({"payment.method": "upi_qr", "payment.status": "pending", "payment.expires_at": {"$gt": now}}),
        db.orders.count_documents({"payment.status": "awaiting_review"}),
        db.payment_callbacks.count_documents({"result": {"$in": ["unmatched", "rejected", "amount_mismatch"]}}),
    )
    return {"pending_orders": pending + awaiting, "awaiting_review": awaiting, "attention_events": attention}


@admin_router.get("/confirm-queue")
async def confirm_queue(include_resolved: bool = False):
    statuses = ["pending", "awaiting_review"] + (["paid", "rejected", "expired"] if include_resolved else [])
    rows = await db.orders.find({"payment.method": "upi_qr", "payment.status": {"$in": statuses}}, {"_id": 0}).sort("created_at", -1).limit(100).to_list(100)
    return [{"order_id": o["order_id"], "customer_name": o.get("customer_name", ""), "amount": o["total"], "status": o["payment"]["status"],
             "customer_utr": o["payment"].get("customer_utr", ""), "utr": o["payment"].get("utr", ""), "txn_ref": o["payment"].get("txn_ref", ""),
             "reject_reason": o["payment"].get("reject_reason", ""), "created_at": o["created_at"]} for o in rows]


@admin_router.post("/orders/{order_id}/approve")
async def approve(order_id: str, req: ReviewIn):
    order = await db.orders.find_one({"order_id": order_id})
    if not order:
        raise HTTPException(404, "Order not found")
    if order["payment"]["status"] == "paid":
        raise HTTPException(400, "Order already paid")
    utr = (req.utr or order["payment"].get("customer_utr") or "").strip()
    if not utr:
        raise HTTPException(400, "A UTR is required to approve")
    await mark_paid(order, "upi_manual", utr)
    return {"order_id": order_id, "status": "paid", "utr": utr}


@admin_router.post("/orders/{order_id}/reject")
async def reject(order_id: str, req: ReviewIn):
    res = await db.orders.update_one({"order_id": order_id, "payment.status": {"$ne": "paid"}},
                                     {"$set": {"payment.status": "rejected", "payment.reject_reason": req.reason, "payment.reviewed_at": now_iso()}})
    if not res.matched_count:
        raise HTTPException(400, "Order not found or already paid")
    return {"order_id": order_id, "status": "rejected"}
