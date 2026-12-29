"""Order lifecycle shared by the store, the payment confirm queue and gateway webhooks."""

import math
from datetime import datetime, timezone

from lib.access import grant
from lib.activity import record_activity
from lib.db import db
from lib.invoices import ensure_order_invoice

STEPS = ["order_confirmed", "packed", "courier_assigned", "out_for_delivery", "delivered"]
LABELS = {"order_confirmed": "Order confirmed", "packed": "Packed & ready", "courier_assigned": "Courier assigned",
          "out_for_delivery": "Out for delivery", "delivered": "Delivered", "rto": "Returned to origin"}


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def event(status: str, description: str) -> dict:
    return {"status": status, "timestamp": now_iso(), "description": description}


async def mark_paid(order: dict, provider: str, utr: str = "") -> None:
    """Idempotent: settle the payment, unlock any course in the order, start the delivery timeline."""
    if order["payment"]["status"] == "paid":
        await ensure_order_invoice(order["order_id"])
        return
    sets: dict = {"payment.status": "paid", "payment.provider": provider, "payment.paid_at": now_iso()}
    if utr:
        sets["payment.utr"] = utr
    push = {"shipping.timeline": event("order_confirmed", f"Payment received · {provider}")}
    res = await db.orders.update_one({"order_id": order["order_id"], "payment.status": {"$ne": "paid"}}, {"$set": sets, "$push": push})
    if res.modified_count:
        for line in order["lines"]:
            if line["kind"] == "course":
                await grant(order["user_id"], line["ref_id"], "course", None, f"order:{order['order_id']}")
        await record_activity(order["user_id"], "purchase_completed", f"/orders/{order['order_id']}", {
            "order_id": order["order_id"], "amount": order["total"],
        })
    await ensure_order_invoice(order["order_id"])


def delivery_fee(shipping: dict, state: str, subtotal: float, count: int, grams: int) -> tuple[float, str]:
    groups = shipping.get("delivery_charge_groups") or []
    group = next((g for g in groups if g.get("applies_to") == "states" and state in (g.get("selected_states") or [])), None)
    group = group or next((g for g in groups if g.get("applies_to") == "all_india"), None)
    charge = (group or {}).get("charges", [None])[0] if group and group.get("charges") else None
    if not charge:
        return 0.0, "Free delivery"
    days = f"{charge.get('min_delivery_days', 3)}–{charge.get('max_delivery_days', 7)} days"
    name = charge.get("charge_name") or "Delivery"
    ctype, amt = charge.get("charge_type", "flat"), float(charge.get("charge_amount") or 0)
    free_above = float(charge.get("free_above_order_value") or 0)
    if ctype == "free" or (free_above and subtotal >= free_above):
        return 0.0, f"{name} · free · {days}"
    fee = amt * count if ctype == "per_item" else amt * max(1, math.ceil(grams / 500)) if ctype == "weight_tier" else amt
    return round(fee, 2), f"{name} · {days}"


SAMPLE_PRODUCTS = [
    {"title": "UPSC Prelims PYQ Book (2013–2025)", "subtitle": "Sample product — edit in Admin → Store", "kind": "book", "price": 399, "mrp": 599, "weight_grams": 700,
     "description": "Year-wise solved papers with explanations and trap notes."},
    {"title": "Polity Printed Notes", "subtitle": "Sample product — edit in Admin → Store", "kind": "notes", "price": 249, "mrp": 349, "weight_grams": 400,
     "description": "Spiral-bound Laxmikanth-aligned revision notes with flowcharts."},
    {"title": "Current Affairs Monthly Compilation", "subtitle": "Sample product — edit in Admin → Store", "kind": "book", "price": 149, "mrp": 199, "weight_grams": 300,
     "description": "Priority-tagged monthly magazine for Prelims and Mains."},
]


async def seed_store_samples() -> None:
    """Adds editable sample products once (marker kept so deleting them all never brings them back)."""
    import uuid
    if await db.app_settings.find_one({"_id": "store_seeded"}):
        return
    if not await db.products.count_documents({}):
        for p in SAMPLE_PRODUCTS:
            await db.products.insert_one({"id": str(uuid.uuid4()), "image_url": "", "published": True, "created_at": datetime.now(timezone.utc), **p})
    await db.app_settings.update_one({"_id": "store_seeded"}, {"$set": {"at": now_iso()}}, upsert=True)
