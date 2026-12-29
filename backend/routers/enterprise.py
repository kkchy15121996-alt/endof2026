"""Customer activity, admin insights and GST invoice endpoints."""

import io
import re
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, EmailStr, Field
from pymongo import ReturnDocument
from starlette.concurrency import run_in_threadpool

from lib.auth import hash_password, require_admin, require_user, role_of
from lib.db import db
from lib.invoices import ensure_order_invoice, ensure_payment_invoice, gst_amount_paise

track_router = APIRouter(prefix="/track")
admin_router = APIRouter(prefix="/admin", dependencies=[Depends(require_admin)])
invoice_router = APIRouter()

GST_DEFAULTS = {
    "legal_name": "",
    "gstin": "",
    "pan": "",
    "address": "",
    "pincode": "",
    "state": "",
    "state_code": "",
    "gst_rate": 0.0,
    "hsn_sac": "",
    "invoice_prefix": "INV/",
    "signatory_name": "",
    "signatory_image_url": "",
    "terms": "",
}


class ActivityIn(BaseModel):
    event_type: str = Field(min_length=1, max_length=60)
    page: str = Field(default="", max_length=300)
    duration_seconds: int = Field(default=0, ge=0, le=7200)
    metadata: dict = Field(default_factory=dict)


class LocationIn(BaseModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)


class GstSettingsIn(BaseModel):
    legal_name: str = ""
    gstin: str = ""
    pan: str = ""
    address: str = ""
    pincode: str = ""
    state: str = ""
    state_code: str = ""
    gst_rate: float = Field(default=0, ge=0, le=100)
    hsn_sac: str = ""
    invoice_prefix: str = "INV/"
    signatory_name: str = ""
    signatory_image_url: str = ""
    terms: str = ""


class RoleIn(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    permissions: dict[str, dict[str, bool]] = Field(default_factory=dict)
    enabled: bool = True


class StaffIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    email: EmailStr
    password: str = Field(min_length=8, max_length=128)
    role_id: str


def _require_owner(user: dict) -> None:
    if role_of(user) != "admin":
        raise HTTPException(403, "only the primary admin can manage staff roles")


@track_router.post("/event")
async def track_event(body: ActivityIn, request: Request, user: dict = Depends(require_user)):
    metadata = {str(k)[:40]: str(v)[:300] for k, v in body.metadata.items() if isinstance(v, (str, int, float, bool))}
    metadata["device_browser"] = request.headers.get("user-agent", "")[:300]
    now = datetime.now(timezone.utc)
    await db.user_activities.insert_one({
        "id": str(uuid.uuid4()),
        "user_id": user["id"],
        "event_type": body.event_type,
        "page": body.page,
        "duration_seconds": body.duration_seconds,
        "metadata": metadata,
        "created_at": now,
    })
    await db.users.update_one({"id": user["id"]}, {"$set": {"last_seen_at": now, "last_active_page": body.page}})
    return {"ok": True}


@track_router.post("/location")
async def share_location(body: LocationIn, user: dict = Depends(require_user)):
    now = datetime.now(timezone.utc)
    await db.users.update_one({"id": user["id"]}, {"$set": {
        "location": {"latitude": body.latitude, "longitude": body.longitude, "shared_at": now},
    }})
    return {"ok": True}


@track_router.delete("/location")
async def stop_sharing_location(user: dict = Depends(require_user)):
    await db.users.update_one({"id": user["id"]}, {"$unset": {"location": ""}})
    return {"ok": True}


@admin_router.get("/access")
async def admin_access(user: dict = Depends(require_admin)):
    if role_of(user) == "admin":
        return {"role": "admin", "permissions": {}}
    role = await db.admin_roles.find_one({"id": user.get("staff_role_id"), "enabled": True}, {"_id": 0})
    return {"role": "manager", "permissions": (role or {}).get("permissions", {})}


@admin_router.get("/roles")
async def list_roles(user: dict = Depends(require_admin)):
    _require_owner(user)
    return await db.admin_roles.find({}, {"_id": 0}).sort("name", 1).to_list(200)


@admin_router.post("/roles")
async def create_role(body: RoleIn, user: dict = Depends(require_admin)):
    _require_owner(user)
    if await db.admin_roles.find_one({"name": body.name.strip()}):
        raise HTTPException(409, "A role with this name already exists")
    role = {"id": str(uuid.uuid4()), **body.model_dump(), "name": body.name.strip(), "created_at": datetime.now(timezone.utc)}
    await db.admin_roles.insert_one(dict(role))
    return role


@admin_router.put("/roles/{role_id}")
async def update_role(role_id: str, body: RoleIn, user: dict = Depends(require_admin)):
    _require_owner(user)
    updated = await db.admin_roles.find_one_and_update({"id": role_id}, {"$set": {**body.model_dump(), "name": body.name.strip()}}, return_document=ReturnDocument.AFTER)
    if not updated:
        raise HTTPException(404, "Role not found")
    return {k: v for k, v in updated.items() if k != "_id"}


@admin_router.get("/staff")
async def list_staff(user: dict = Depends(require_admin)):
    _require_owner(user)
    return await db.staff_users.find({}, {"_id": 0, "password_hash": 0}).sort("created_at", -1).to_list(500)


@admin_router.post("/staff")
async def create_staff(body: StaffIn, user: dict = Depends(require_admin)):
    _require_owner(user)
    email = str(body.email).lower()
    role = await db.admin_roles.find_one({"id": body.role_id, "enabled": True})
    if not role:
        raise HTTPException(422, "Choose an enabled staff role")
    if await db.users.find_one({"email": email}):
        raise HTTPException(409, "An account with this email already exists")
    staff_user = {
        "id": str(uuid.uuid4()), "name": body.name.strip(), "email": email,
        "password_hash": hash_password(body.password), "created_at": datetime.now(timezone.utc),
        "streak_count": 0, "streak_last": None, "xp": 0, "staff_role_id": role["id"],
    }
    await db.users.insert_one(dict(staff_user))
    staff = {"id": str(uuid.uuid4()), "user_id": staff_user["id"], "name": staff_user["name"], "email": email,
             "role_id": role["id"], "created_at": staff_user["created_at"], "enabled": True}
    await db.staff_users.insert_one(dict(staff))
    return staff


@admin_router.put("/staff/{staff_id}")
async def update_staff(staff_id: str, role_id: str, enabled: bool = True, user: dict = Depends(require_admin)):
    _require_owner(user)
    staff = await db.staff_users.find_one({"id": staff_id})
    role = await db.admin_roles.find_one({"id": role_id, "enabled": True}) if enabled else None
    if not staff:
        raise HTTPException(404, "Staff account not found")
    if enabled and not role:
        raise HTTPException(422, "Choose an enabled staff role")
    changes = {"enabled": enabled, "role_id": role_id if enabled else staff.get("role_id")}
    await db.staff_users.update_one({"id": staff_id}, {"$set": changes})
    await db.users.update_one({"id": staff["user_id"]}, {"$set": {"staff_role_id": role_id} if enabled else {"staff_role_id": None}})
    return {**staff, **changes}


@admin_router.get("/customers")
async def customers(q: str = "", limit: int = 100):
    limit = min(max(limit, 1), 300)
    query = {}
    if q.strip():
        term = re.escape(q.strip())[:80]
        query["$or"] = [{"name": {"$regex": term, "$options": "i"}}, {"email": {"$regex": term, "$options": "i"}}, {"mobile": {"$regex": term, "$options": "i"}}]
    users = await db.users.find(query, {"_id": 0, "password_hash": 0}).sort("created_at", -1).limit(limit).to_list(limit)
    result = []
    for user in users:
        orders = await db.orders.find({"user_id": user["id"]}, {"_id": 0}).sort("created_at", -1).limit(10).to_list(10)
        event_count = await db.user_activities.count_documents({"user_id": user["id"]})
        result.append({
            "id": user["id"], "name": user.get("name", ""), "email": user.get("email", ""),
            "mobile": user.get("mobile", ""), "created_at": user.get("created_at"),
            "last_seen_at": user.get("last_seen_at"), "last_active_page": user.get("last_active_page", ""),
            "location": user.get("location"),
            "activity_count": event_count, "orders": orders,
        })
    return result


@admin_router.get("/customers/{user_id}")
async def customer_detail(user_id: str):
    user = await db.users.find_one({"id": user_id}, {"_id": 0, "password_hash": 0})
    if not user:
        raise HTTPException(404, "Customer not found")
    activities = await db.user_activities.find({"user_id": user_id}, {"_id": 0}).sort("created_at", -1).limit(500).to_list(500)
    orders = await db.orders.find({"user_id": user_id}, {"_id": 0}).sort("created_at", -1).limit(100).to_list(100)
    payments = await db.payments.find({"user_id": user_id, "status": "paid", "course_id": {"$exists": True}}, {"_id": 0}).sort("paid_at", -1).limit(100).to_list(100)
    for payment in payments:
        course = await db.courses.find_one({"id": payment.get("course_id")}, {"_id": 0, "title": 1}) or {}
        payment["item_name"] = course.get("title", "Course")
        payment["invoice"] = await ensure_payment_invoice(payment["id"])
    return {"profile": user, "activities": activities, "orders": orders, "payments": payments}


@admin_router.get("/analytics/business")
async def business_analytics():
    today = datetime.now(timezone.utc).date()
    dates = [(today - timedelta(days=offset)).isoformat() for offset in range(29, -1, -1)]
    revenue = {day: 0.0 for day in dates}
    activity_users: dict[str, set[str]] = {day: set() for day in dates}
    time_by_page: dict[str, int] = {}
    course_purchases: dict[str, int] = {}
    news_reads: dict[str, int] = {}
    score_trend: dict[str, list[float]] = {}

    def day_of(value):
        if isinstance(value, datetime):
            return value.date().isoformat()
        if isinstance(value, str):
            try:
                return datetime.fromisoformat(value.replace("Z", "+00:00")).date().isoformat()
            except ValueError:
                return value[:10]
        return ""

    async for order in db.orders.find({"payment.status": {"$in": ["paid", "cod_collected"]}}, {"order_id": 1, "total": 1, "payment": 1, "created_at": 1, "lines": 1}):
        day = day_of(order.get("payment", {}).get("paid_at") or order.get("created_at"))
        if day in revenue:
            revenue[day] += float(order.get("total", 0))
        for line in order.get("lines", []):
            if line.get("kind") == "course":
                course_purchases[line.get("ref_id", line.get("title", "Course"))] = course_purchases.get(line.get("ref_id", line.get("title", "Course")), 0) + 1
    async for payment in db.payments.find({"status": "paid", "course_id": {"$exists": True}, "kind": {"$ne": "store"}}, {"course_id": 1, "amount": 1, "paid_at": 1, "created_at": 1}):
        day = day_of(payment.get("paid_at") or payment.get("created_at"))
        if day in revenue:
            revenue[day] += float(payment.get("amount", 0)) / 100
        cid = payment.get("course_id")
        if cid:
            course_purchases[cid] = course_purchases.get(cid, 0) + 1
    async for activity in db.user_activities.find({}, {"user_id": 1, "page": 1, "duration_seconds": 1, "event_type": 1, "created_at": 1}):
        day = day_of(activity.get("created_at"))
        if day in activity_users:
            activity_users[day].add(activity.get("user_id", ""))
        page = activity.get("page") or activity.get("event_type", "Other")
        if activity.get("event_type") == "page_visit":
            time_by_page[page] = time_by_page.get(page, 0) + int(activity.get("duration_seconds", 0))
    async for read in db.ca_reads.find({}, {"ca_id": 1}):
        ca_id = read.get("ca_id", "")
        news_reads[ca_id] = news_reads.get(ca_id, 0) + 1
    async for attempt in db.test_attempts.find({}, {"test_id": 1, "score": 1, "max_score": 1, "submitted_at": 1}).sort("submitted_at", 1).limit(1000):
        day = day_of(attempt.get("submitted_at"))
        score_trend.setdefault(day, []).append(
            round(float(attempt.get("score", 0)) / max(float(attempt.get("max_score", 1)), 1) * 100, 1)
        )
    course_ids = list(course_purchases)
    courses = {course["id"]: course.get("title", "Course") async for course in db.courses.find({"id": {"$in": course_ids}}, {"id": 1, "title": 1})}
    ca_ids = list(news_reads)
    stories = {story["id"]: story.get("title", "News") async for story in db.current_affairs.find({"id": {"$in": ca_ids}}, {"id": 1, "title": 1})}
    return {
        "daily_revenue": [{"date": d, "amount": round(revenue[d], 2)} for d in dates],
        "active_users": [{"date": d, "count": len(activity_users[d])} for d in dates],
        "top_courses": [{"name": courses.get(key, key), "purchases": value} for key, value in sorted(course_purchases.items(), key=lambda item: -item[1])[:10]],
        "most_read_news": [{"name": stories.get(key, key), "reads": value} for key, value in sorted(news_reads.items(), key=lambda item: -item[1])[:10]],
        "score_trend": [{"date": key, "average_percent": round(sum(values) / len(values), 1)} for key, values in sorted(score_trend.items())],
        "time_spent": [{"page": key, "minutes": round(value / 60, 1)} for key, value in sorted(time_by_page.items(), key=lambda item: -item[1])[:12]],
    }


@admin_router.get("/gst-settings")
async def get_gst_settings():
    saved = await db.invoice_settings.find_one({"key": "main"}, {"_id": 0, "key": 0}) or {}
    return {**GST_DEFAULTS, **saved}


@admin_router.put("/gst-settings")
async def save_gst_settings(body: GstSettingsIn):
    data = body.model_dump()
    if data["signatory_image_url"] and not await db.media.find_one({"url": data["signatory_image_url"], "is_deleted": False}):
        raise HTTPException(422, "Upload the signatory image to the media library first")
    await db.invoice_settings.update_one({"key": "main"}, {"$set": {**data, "key": "main", "updated_at": datetime.now(timezone.utc)}}, upsert=True)
    return data


async def _store_invoice_record(order_id: str, user: dict, allow_admin: bool = False) -> tuple[dict, dict, dict]:
    order = await db.orders.find_one({"order_id": order_id}, {"_id": 0})
    if order:
        if order["user_id"] != user["id"] and role_of(user) != "admin" and not allow_admin:
            raise HTTPException(404, "Invoice not found")
        if order.get("payment", {}).get("status") not in ("paid", "cod_collected"):
            raise HTTPException(409, "Invoice is available after payment is confirmed")
        cfg = {**GST_DEFAULTS, **(await db.invoice_settings.find_one({"key": "main"}, {"_id": 0, "key": 0}) or {})}
        invoice = await ensure_order_invoice(order_id)
        order = await db.orders.find_one({"order_id": order_id}, {"_id": 0})
        if order.get("delivery_fee", 0) or order.get("cod_fee", 0):
            order = {**order, "lines": [*order.get("lines", []), {
                "title": "Delivery and COD charges", "qty": 1,
                "amount": float(order.get("delivery_fee", 0)) + float(order.get("cod_fee", 0)),
                "gst_rate": 0,
            }]}
        return order, cfg, invoice

    payment = await db.payments.find_one({"order_id": order_id, "status": "paid"}, {"_id": 0})
    if not payment or (payment["user_id"] != user["id"] and role_of(user) != "admin" and not allow_admin):
        raise HTTPException(404, "Invoice not found")
    course = await db.courses.find_one({"id": payment.get("course_id")}, {"_id": 0}) or {}
    cfg = {**GST_DEFAULTS, **(await db.invoice_settings.find_one({"key": "main"}, {"_id": 0, "key": 0}) or {})}
    invoice = await ensure_payment_invoice(payment["id"])
    payment = await db.payments.find_one({"id": payment["id"]}, {"_id": 0})
    payment["item_title"] = course.get("title", payment.get("kind", "Course"))
    customer = await db.users.find_one({"id": payment["user_id"]}, {"_id": 0}) or user
    payment["customer_name"] = customer.get("name", "")
    payment["email"] = customer.get("email", "")
    payment["customer_state"] = payment.get("customer_state") or customer.get("state", "")
    payment["total"] = float(payment.get("amount", 0)) / 100
    payment["created_at"] = payment.get("paid_at") or payment.get("created_at")
    payment["address"] = {}
    payment["lines"] = [{"title": payment["item_title"], "qty": 1, "amount": float(payment.get("base_amount", payment["amount"])) / 100}]
    payment["subtotal"] = float(payment.get("base_amount", payment["amount"])) / 100
    payment["gst_inclusive"] = "base_amount" not in payment
    payment["delivery_fee"] = 0
    return payment, cfg, invoice


@invoice_router.get("/store/orders/{order_id}/invoice.pdf")
@invoice_router.get("/billing/invoices/{order_id}.pdf")
async def download_invoice(order_id: str, user: dict = Depends(require_user)):
    record, cfg, invoice = await _store_invoice_record(order_id, user)
    return await _render_invoice(record, cfg, invoice, order_id)


async def _render_invoice(record: dict, cfg: dict, invoice: dict, order_id: str = ""):
    try:
        from reportlab.lib import colors
        from reportlab.lib.pagesizes import A4
        from reportlab.lib.styles import getSampleStyleSheet
        from reportlab.lib.units import mm
        from reportlab.platypus import Image, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
        from xml.sax.saxutils import escape

        buffer = io.BytesIO()
        doc = SimpleDocTemplate(buffer, pagesize=A4, rightMargin=18 * mm, leftMargin=18 * mm, topMargin=16 * mm, bottomMargin=16 * mm)
        styles = getSampleStyleSheet()
        elements = [
            Paragraph("GST TAX INVOICE", styles["Title"]),
            Paragraph(escape(cfg["legal_name"] or "Seller"), styles["Heading2"]),
            Paragraph(f"{escape(cfg['address'])}<br/>PIN: {escape(cfg['pincode'])} | {escape(cfg['state'])}<br/>GSTIN: {escape(cfg['gstin'])} | PAN: {escape(cfg['pan'])}", styles["Normal"]),
            Spacer(1, 8 * mm),
            Paragraph(f"Invoice: {escape(str(invoice['number']))}<br/>Date: {escape(str(invoice['issued_at']))}<br/>Order: {escape(str(record.get('order_id', order_id)))}", styles["Normal"]),
            Paragraph(f"Bill to: {escape(str(record.get('customer_name', '')))} | {escape(str(record.get('email', '')))}<br/>Address: {escape(str(record.get('address', {}).get('line1', '')))} {escape(str(record.get('address', {}).get('line2', '')))}<br/>PIN: {escape(str(record.get('address', {}).get('pincode', '')))} | State: {escape(str(record.get('address', {}).get('state') or record.get('customer_state', '')))}", styles["Normal"]),
            Spacer(1, 6 * mm),
        ]
        lines = record.get("lines") or [{"title": record.get("item_title", "Purchase"), "qty": 1, "amount": record.get("subtotal", 0)}]
        rate = float(record.get("gst_rate", 0) or 0)
        customer_state = str(record.get("address", {}).get("state") or record.get("customer_state") or "").strip().lower()
        seller_state = str(record.get("seller_state") or cfg["state"]).strip().lower()
        same_state = bool(customer_state and seller_state and customer_state == seller_state)
        tax_headers = [f"CGST ({rate / 2:g}%)", f"SGST ({rate / 2:g}%)"] if same_state else [f"IGST ({rate:g}%)"]
        rows = [["Description", "HSN/SAC", "Qty", "Taxable value", *tax_headers, "Total"]]
        taxable_total = tax_total = gross_total = cgst_total = sgst_total = 0.0
        for line in lines:
            gross = float(line.get("amount", 0))
            line_rate = float(line.get("gst_rate", rate))
            if record.get("gst_inclusive", True):
                gross = round(gross, 2)
                taxable = round(gross / (1 + line_rate / 100), 2) if line_rate else gross
                tax = round(gross - taxable, 2)
            else:
                taxable = round(gross, 2)
                tax = gst_amount_paise(round(taxable * 100), line_rate) / 100
                gross = round(taxable + tax, 2)
            taxable_total += taxable
            tax_total += tax
            gross_total += gross
            if same_state:
                cgst = round(tax / 2, 2)
                sgst = round(tax - cgst, 2)
                cgst_total += cgst
                sgst_total += sgst
                tax_columns = [f"INR {cgst:.2f}", f"INR {sgst:.2f}"]
            else:
                tax_columns = [f"INR {tax:.2f}"]
            rows.append([str(line.get("title", "Item")), cfg["hsn_sac"], str(line.get("qty", 1)), f"INR {taxable:.2f}", *tax_columns, f"INR {gross:.2f}"])
        total_tax_columns = [f"INR {cgst_total:.2f}", f"INR {sgst_total:.2f}"] if same_state else [f"INR {tax_total:.2f}"]
        rows.append(["", "", "", f"INR {taxable_total:.2f}", *total_tax_columns, f"INR {gross_total:.2f}"])
        table = Table(rows, colWidths=[48 * mm, 20 * mm, 10 * mm, 26 * mm, *([20 * mm, 20 * mm] if same_state else [40 * mm]), 30 * mm], repeatRows=1)
        table.setStyle(TableStyle([
            ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0f172a")),
            ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
            ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#cbd5e1")),
            ("ALIGN", (1, 1), (-1, -1), "RIGHT"),
            ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
            ("BACKGROUND", (0, -1), (-1, -1), colors.HexColor("#f1f5f9")),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, -1), 7),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
        ]))
        elements.extend([table, Spacer(1, 6 * mm)])
        if cfg["terms"]:
            elements.append(Paragraph(f"Terms & notes: {escape(cfg['terms'])}", styles["Normal"]))
        if cfg["signatory_name"]:
            elements.extend([Spacer(1, 10 * mm), Paragraph(f"Authorized signatory: {escape(cfg['signatory_name'])}", styles["Normal"])])
        if cfg.get("signatory_image_url"):
            media = await db.media.find_one({"url": cfg["signatory_image_url"], "is_deleted": False}, {"_id": 0})
            if not media or not media.get("storage_path"):
                raise HTTPException(422, "The configured signatory image is unavailable")
            storage_path = str(media["storage_path"])
            local_path = Path(__file__).resolve().parent.parent / "uploads" / Path(storage_path).name
            if Path(storage_path).name == storage_path and local_path.is_file():
                image_data = await run_in_threadpool(local_path.read_bytes)
                content_type = media.get("content_type", "")
            else:
                from storage import get_object
                image_data, content_type = await run_in_threadpool(get_object, storage_path)
            if not content_type.startswith("image/") or len(image_data) > 5 * 1024 * 1024:
                raise HTTPException(422, "The configured signatory file is not a supported image")
            elements.extend([Spacer(1, 2 * mm), Image(io.BytesIO(image_data), width=45 * mm, height=20 * mm, kind="proportional")])
        doc.build(elements)
        buffer.seek(0)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(500, "Could not generate the GST invoice PDF") from exc
    safe_name = re.sub(r"[^A-Za-z0-9_-]", "-", str(invoice["number"]))
    return StreamingResponse(buffer, media_type="application/pdf", headers={"Content-Disposition": f'attachment; filename="{safe_name}.pdf"'})


@admin_router.get("/orders/{order_id}/invoice.pdf")
async def download_admin_invoice(order_id: str, user: dict = Depends(require_admin)):
    record, cfg, invoice = await _store_invoice_record(order_id, user, allow_admin=True)
    return await _render_invoice(record, cfg, invoice, order_id)


@invoice_router.get("/billing/my-invoices")
async def my_course_invoices(user: dict = Depends(require_user)):
    records = await db.payments.find({"user_id": user["id"], "status": "paid", "course_id": {"$exists": True}}, {"_id": 0}).sort("paid_at", -1).to_list(100)
    invoices = []
    for payment in records:
        record, _, invoice = await _store_invoice_record(payment["order_id"], user)
        invoices.append({
            "order_id": payment["order_id"], "invoice_number": invoice["number"],
            "item_name": record.get("item_title", "Course"),
            "amount": record.get("total", 0), "paid_at": record.get("created_at"),
        })
    return invoices
