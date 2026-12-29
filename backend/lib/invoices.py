"""Idempotent invoice numbering for settled purchases."""

from datetime import datetime, timezone

from pymongo import ReturnDocument

from lib.db import db


def gst_amount_paise(base_amount_paise: int, rate: float) -> int:
    """Return rounded GST in paise for a tax-exclusive base amount."""
    return int(round(base_amount_paise * rate / 100))


async def _number(record: dict, collection, selector: dict) -> dict:
    current = record.get("invoice")
    if current and current.get("number"):
        return current
    settings = await db.invoice_settings.find_one({"key": "main"}, {"_id": 0}) or {}
    counter = await db.invoice_counters.find_one_and_update(
        {"_id": "gst"}, {"$inc": {"seq": 1}}, upsert=True, return_document=ReturnDocument.AFTER,
    )
    prefix = record.get("invoice_prefix") or settings.get("invoice_prefix") or "INV/"
    invoice = {"number": f"{prefix}{counter['seq']:06d}", "issued_at": datetime.now(timezone.utc)}
    await collection.update_one({**selector, "invoice.number": {"$exists": False}}, {"$set": {"invoice": invoice}})
    saved = await collection.find_one(selector, {"_id": 0, "invoice": 1})
    return (saved or {}).get("invoice") or invoice


async def ensure_order_invoice(order_id: str) -> dict | None:
    order = await db.orders.find_one({"order_id": order_id}, {"_id": 0})
    if not order or order.get("payment", {}).get("status") not in ("paid", "cod_collected"):
        return None
    return await _number(order, db.orders, {"order_id": order_id})


async def ensure_payment_invoice(payment_id: str) -> dict | None:
    payment = await db.payments.find_one({"id": payment_id}, {"_id": 0})
    if not payment or payment.get("status") != "paid":
        return None
    return await _number(payment, db.payments, {"id": payment_id})
