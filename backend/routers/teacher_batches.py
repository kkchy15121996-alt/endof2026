"""Teacher batch catalog, enrolment checkout, partner payout profiles and settlements."""

import asyncio
import base64
import csv
import html
import ipaddress
import json
import os
import re
import secrets
import socket
import uuid
from datetime import datetime, timezone
from html.parser import HTMLParser
from typing import Any
from urllib.parse import urlparse

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from pymongo.errors import DuplicateKeyError
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.exceptions import InvalidTag

from lib.auth import require_admin, require_portal_permission, require_user, role_of
from lib.db import db
from lib.pay_settings import razorpay_creds
from lib.razorpay import live_creds, rzp, valid_signature

router = APIRouter()

_NOW = lambda: datetime.now(timezone.utc)
_BATCH_FIELDS = {
    "title", "description", "cover_image_url", "mrp", "offer_price", "category",
    "sub_category", "valid_till", "modules", "lessons", "coin_discount_allowed", "source_url",
}
_PAYOUT_FIELDS = {
    "account_holder_name", "bank_name", "account_number", "ifsc_code", "upi_id", "pan_optional",
}
_URL_HOST_SUFFIXES = (".youtube.com", ".youtu.be")


def _id() -> str:
    return uuid.uuid4().hex


def _amount(value: Any, field: str) -> float:
    try:
        amount = round(float(value), 2)
    except (TypeError, ValueError) as exc:
        raise HTTPException(422, f"{field} must be a valid amount") from exc
    if amount < 0 or amount > 10_000_000:
        raise HTTPException(422, f"{field} must be between 0 and 10000000")
    return amount


def _clean_batch_fields(body: dict, *, partial: bool = False) -> dict:
    values = {key: body[key] for key in _BATCH_FIELDS if key in body}
    if not partial or "title" in values:
        title = str(values.get("title", "")).strip()
        if not title:
            raise HTTPException(422, "Course title is required")
        values["title"] = title[:240]
    for key, limit in (("description", 12000), ("cover_image_url", 3000), ("category", 120),
                       ("sub_category", 120), ("valid_till", 100), ("source_url", 3000)):
        if key in values:
            values[key] = str(values[key] or "").strip()[:limit]
    if values.get("source_url"):
        values["source_url"] = _safe_fetch_url(values["source_url"])
    for key in ("mrp", "offer_price"):
        if key in values:
            values[key] = _amount(values[key], key)
    if "mrp" in values and "offer_price" in values and values["offer_price"] > values["mrp"] and values["mrp"] > 0:
        raise HTTPException(422, "Offer price cannot be higher than MRP")
    if "cover_image_url" in values and values["cover_image_url"]:
        parsed = urlparse(values["cover_image_url"])
        if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
            raise HTTPException(422, "Cover image must be an HTTPS URL")
    for key in ("modules", "lessons"):
        if key in values:
            items = values[key]
            if not isinstance(items, list):
                raise HTTPException(422, f"{key} must be a list")
            normalized = []
            for item in items[:300]:
                if isinstance(item, str):
                    item = {"title": item}
                if not isinstance(item, dict):
                    continue
                title = str(item.get("title", "")).strip()[:240]
                url = str(item.get("url", "")).strip()[:3000]
                if url:
                    parsed = urlparse(url)
                    host = (parsed.hostname or "").lower()
                    if parsed.scheme != "https" or not host or parsed.username or parsed.password:
                        raise HTTPException(422, f"{key} URLs must use HTTPS")
                    if key == "lessons" and not (host == "youtube.com" or host == "youtu.be" or any(host.endswith(suffix) for suffix in _URL_HOST_SUFFIXES)):
                        raise HTTPException(422, "Lesson links must be hosted on YouTube")
                if title:
                    normalized.append({"title": title, **({"url": url} if url else {})})
            values[key] = normalized
    if "coin_discount_allowed" in values:
        values["coin_discount_allowed"] = bool(values["coin_discount_allowed"])
    return values


async def _partner_module_user(request: Request, module: str) -> dict:
    user = await require_user(request)
    if not user.get("partner_id") or role_of(user) != "partner":
        raise HTTPException(403, "Partner access only")
    await require_portal_permission(user, module, "can_view")
    return user


async def _partner_user(request: Request) -> dict:
    return await _partner_module_user(request, "batches")


async def _partner_module_action(request: Request, module: str) -> dict:
    user = await _partner_module_user(request, module)
    action = {
        "GET": "can_view",
        "POST": "can_create",
        "PUT": "can_edit",
        "PATCH": "can_edit",
        "DELETE": "can_delete",
    }.get(request.method.upper(), "can_view")
    await require_portal_permission(user, module, action)
    return user


async def _partner_action(request: Request) -> dict:
    return await _partner_module_action(request, "batches")


async def _super_admin(request: Request) -> dict:
    user = await require_admin(request)
    if role_of(user) != "admin":
        raise HTTPException(403, "Super Admin access only")
    return user


def _mask_account(value: object) -> str:
    digits = re.sub(r"\D", "", str(value or ""))
    return f"••••{digits[-4:]}" if digits else ""


def _public_payout(partner: dict) -> dict:
    payout = _read_payout_details(partner)
    return {
        "account_holder_name": payout.get("account_holder_name", ""),
        "bank_name": payout.get("bank_name", ""),
        "account_number_masked": _mask_account(payout.get("account_number")),
        "has_account_number": bool(payout.get("account_number")),
        "ifsc_code": payout.get("ifsc_code", ""),
        "upi_id": payout.get("upi_id", ""),
        "pan_optional": payout.get("pan_optional", ""),
    }


def _payout_encryption_key() -> bytes:
    configured = os.environ.get("PAYOUT_ENCRYPTION_KEY", "").strip()
    if not configured:
        raise HTTPException(503, "Payout vault is not configured; set PAYOUT_ENCRYPTION_KEY before saving bank details")
    try:
        key = bytes.fromhex(configured) if re.fullmatch(r"[a-fA-F0-9]{64}", configured) else base64.urlsafe_b64decode(configured + "=" * (-len(configured) % 4))
    except (ValueError, base64.binascii.Error) as exc:
        raise HTTPException(503, "PAYOUT_ENCRYPTION_KEY must be a 32-byte hex or URL-safe base64 key") from exc
    if len(key) != 32:
        raise HTTPException(503, "PAYOUT_ENCRYPTION_KEY must decode to exactly 32 bytes")
    return key


def _encrypt_payout_details(details: dict) -> str:
    key = _payout_encryption_key()
    nonce = secrets.token_bytes(12)
    encrypted = AESGCM(key).encrypt(nonce, json.dumps(details, separators=(",", ":")).encode("utf-8"), b"kapaglobal-payout-v1")
    return base64.urlsafe_b64encode(nonce + encrypted).decode("ascii")


def _read_payout_details(partner: dict) -> dict:
    encrypted = partner.get("payout_details_enc")
    if not encrypted:
        return partner.get("payout_details") or {}
    try:
        payload = base64.urlsafe_b64decode(str(encrypted).encode("ascii"))
        details = AESGCM(_payout_encryption_key()).decrypt(payload[:12], payload[12:], b"kapaglobal-payout-v1")
        value = json.loads(details)
    except HTTPException:
        raise
    except (ValueError, TypeError, json.JSONDecodeError, InvalidTag) as exc:
        raise HTTPException(503, "Saved payout details could not be decrypted; verify PAYOUT_ENCRYPTION_KEY") from exc
    if not isinstance(value, dict):
        raise HTTPException(503, "Saved payout details have an invalid encrypted format")
    return value


def _commission_split(gross_amount: float, commission_pct: float) -> tuple[float, float]:
    gross = round(max(0.0, gross_amount), 2)
    commission = round(gross * max(0.0, min(100.0, commission_pct)) / 100, 2)
    return commission, round(gross - commission, 2)


def _max_batch_coins(price: float, wallet_balance: int, coin_rate: float, max_discount_pct: float) -> int:
    if coin_rate <= 0:
        return 0
    discount_limit = max(0.0, price) * max(0.0, min(100.0, max_discount_pct)) / 100
    return min(max(0, wallet_balance), int(discount_limit / coin_rate))


def _safe_fetch_url(value: object) -> str:
    if not isinstance(value, str) or len(value) > 3000:
        raise HTTPException(422, "Enter a valid course website URL")
    parsed = urlparse(value.strip())
    host = (parsed.hostname or "").lower().rstrip(".")
    if parsed.scheme.lower() != "https" or not host or parsed.username or parsed.password or parsed.port not in (None, 443):
        raise HTTPException(422, "Use a public HTTPS course URL")
    try:
        address = ipaddress.ip_address(host)
    except ValueError:
        address = None
    if address is not None and not address.is_global:
        raise HTTPException(422, "Course URL must resolve to a public website")
    return parsed.geturl()


class _CoursePageParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.meta: dict[str, str] = {}
        self.jsonld: list[str] = []
        self.links: list[str] = []
        self.modules: list[str] = []
        self._script = False
        self._script_parts: list[str] = []
        self._title = False
        self._title_parts: list[str] = []
        self._anchor: str | None = None
        self._anchor_parts: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        values = dict(attrs)
        if tag == "meta":
            key = str(values.get("property") or values.get("name") or "").lower()
            content = str(values.get("content") or "").strip()
            if key and content:
                self.meta[key] = content[:4000]
        elif tag == "script" and str(values.get("type", "")).lower() == "application/ld+json":
            self._script = True
            self._script_parts = []
        elif tag == "title":
            self._title = True
            self._title_parts = []
        elif tag == "a" and values.get("href"):
            self._anchor = str(values["href"])
            self._anchor_parts = []

    def handle_data(self, data: str) -> None:
        if self._script:
            self._script_parts.append(data)
        if self._title:
            self._title_parts.append(data)
        if self._anchor is not None:
            self._anchor_parts.append(data)

    def handle_endtag(self, tag: str) -> None:
        if tag == "script" and self._script:
            self.jsonld.append("".join(self._script_parts)[:30000])
            self._script, self._script_parts = False, []
        elif tag == "title" and self._title:
            self.meta["title"] = "".join(self._title_parts).strip()[:4000]
            self._title, self._title_parts = False, []
        elif tag == "a" and self._anchor is not None:
            text = " ".join("".join(self._anchor_parts).split())
            if text and re.search(r"module|lesson|chapter|lecture|syllabus|youtube", text, re.I):
                self.modules.append(text[:240])
            if "youtube.com" in self._anchor or "youtu.be" in self._anchor:
                self.links.append(self._anchor[:3000])
            self._anchor, self._anchor_parts = None, []


def _extract_course_metadata(parser: _CoursePageParser, source_url: str) -> dict:
    title = parser.meta.get("og:title") or parser.meta.get("twitter:title") or parser.meta.get("title", "")
    description = parser.meta.get("og:description") or parser.meta.get("description", "")
    image = parser.meta.get("og:image") or parser.meta.get("twitter:image", "")
    mrp = offer = None
    module_names = list(dict.fromkeys(parser.modules))
    lesson_urls = list(dict.fromkeys(parser.links))
    objects: list[dict] = []
    for raw in parser.jsonld:
        try:
            parsed = json.loads(raw)
        except (ValueError, TypeError):
            continue
        if isinstance(parsed, dict):
            objects.extend([parsed])
            graph = parsed.get("@graph")
            if isinstance(graph, list):
                objects.extend(item for item in graph if isinstance(item, dict))
        elif isinstance(parsed, list):
            objects.extend(item for item in parsed if isinstance(item, dict))
    for item in objects:
        if not title and item.get("name"):
            title = str(item["name"])
        if not description and item.get("description"):
            description = str(item["description"])
        if not image and item.get("image"):
            raw_image = item["image"]
            if isinstance(raw_image, list):
                raw_image = raw_image[0] if raw_image else ""
            if isinstance(raw_image, dict):
                raw_image = raw_image.get("url", "")
            image = str(raw_image)
        for offer_data in [item.get("offers") or {}]:
            entries = offer_data if isinstance(offer_data, list) else [offer_data]
            for entry in entries:
                if not isinstance(entry, dict):
                    continue
                try:
                    offer = float(entry.get("price") or entry.get("lowPrice") or offer or 0) or offer
                except (TypeError, ValueError):
                    pass
                try:
                    mrp = float(entry.get("highPrice") or entry.get("priceSpecification", {}).get("price") or mrp or 0) or mrp
                except (TypeError, ValueError, AttributeError):
                    pass
        for key in ("syllabus", "hasCourseInstance", "coursePrerequisites"):
            value = item.get(key)
            if isinstance(value, list):
                for module in value:
                    name = module.get("name") if isinstance(module, dict) else module
                    if name:
                        module_names.append(str(name)[:240])
    for key, target in (("product:price:amount", "offer"), ("og:price:amount", "offer"), ("product:original_price:amount", "mrp"), ("og:price:original_amount", "mrp")):
        raw = parser.meta.get(key)
        if raw:
            try:
                if target == "offer" and offer is None:
                    offer = float(raw.replace(",", ""))
                elif target == "mrp" and mrp is None:
                    mrp = float(raw.replace(",", ""))
            except ValueError:
                pass
    parsed_image = urlparse(html.unescape(str(image)))
    if parsed_image.scheme != "https" or not parsed_image.hostname or parsed_image.username or parsed_image.password:
        image = ""
    modules = [{"title": name} for name in dict.fromkeys(module_names)][:100]
    lessons = [{"title": f"Lesson {index + 1}", "url": url} for index, url in enumerate(lesson_urls[:100])]
    return {
        "title": html.unescape(str(title)).strip()[:240],
        "description": html.unescape(str(description)).strip()[:12000],
        "cover_image_url": str(image)[:3000],
        "mrp": mrp or offer or 0,
        "offer_price": offer or mrp or 0,
        "modules": modules,
        "lessons": lessons,
        "source_url": source_url,
    }


async def _fetch_course_metadata(source_url: str) -> dict:
    current_url = _safe_fetch_url(source_url)
    parser: _CoursePageParser | None = None
    for redirect_count in range(6):
        parsed = urlparse(current_url)
        try:
            addresses = await asyncio.wait_for(
                asyncio.to_thread(socket.getaddrinfo, parsed.hostname, parsed.port or 443, 0, socket.SOCK_STREAM),
                timeout=4,
            )
        except (OSError, asyncio.TimeoutError) as exc:
            raise HTTPException(502, "Course website could not be resolved") from exc
        if not addresses or any(not ipaddress.ip_address(address[4][0]).is_global for address in addresses):
            raise HTTPException(422, "Course URL resolves to a non-public network")
        try:
            async with httpx.AsyncClient(timeout=12, follow_redirects=False, headers={"User-Agent": "Mozilla/5.0 (compatible; KapaGlobalCourses/1.0)"}) as client:
                async with client.stream("GET", current_url) as response:
                    if response.status_code in {301, 302, 303, 307, 308}:
                        target = response.headers.get("location")
                        if not target or redirect_count == 5:
                            raise HTTPException(502, "Course website redirected too many times")
                        current_url = _safe_fetch_url(str(response.url.join(target)))
                        continue
                    if response.is_error:
                        raise HTTPException(502, f"Course website returned HTTP {response.status_code}")
                    if not any(kind in response.headers.get("content-type", "").lower() for kind in ("text/html", "application/xhtml")):
                        raise HTTPException(422, "Course URL did not return a web page")
                    chunks: list[bytes] = []
                    size = 0
                    async for chunk in response.aiter_bytes():
                        size += len(chunk)
                        if size > 1_000_000:
                            break
                        chunks.append(chunk)
                    parser = _CoursePageParser()
                    parser.feed(b"".join(chunks).decode(response.encoding or "utf-8", errors="replace"))
                    current_url = _safe_fetch_url(str(response.url))
                    break
        except HTTPException:
            raise
        except httpx.HTTPError as exc:
            raise HTTPException(502, "Could not fetch course metadata") from exc
    if parser is None:
        raise HTTPException(502, "Course website redirected too many times")
    values = _extract_course_metadata(parser, current_url)
    if not values["title"]:
        raise HTTPException(422, "Course title could not be extracted; add the course manually")
    return values


async def _partner_batches(partner_id: str, include_all: bool) -> list[dict]:
    query: dict = {"partner_id": partner_id}
    if not include_all:
        query["status"] = "approved"
    return await db.teacher_batches.find(query, {"_id": 0}).sort("updated_at", -1).to_list(2000)


async def _store_partner_batch(partner_id: str, body: dict, batch_id: str | None = None) -> dict:
    values = _clean_batch_fields(body, partial=bool(batch_id))
    teacher = await db.partner_teachers.find_one({"id": partner_id}) or {}
    if not teacher:
        raise HTTPException(404, "Partner profile not found")
    values.setdefault("category", "General")
    values.setdefault("sub_category", "")
    values.setdefault("description", "")
    values.setdefault("cover_image_url", "")
    values.setdefault("mrp", values.get("offer_price", 0))
    values.setdefault("offer_price", values.get("mrp", 0))
    values.setdefault("valid_till", "")
    values.setdefault("modules", [])
    values.setdefault("lessons", [])
    values.setdefault("coin_discount_allowed", True)
    values.update({
        "partner_id": partner_id,
        "teacher_name": teacher.get("teacher_name") or teacher.get("brand_name") or "Teacher",
        "creator_slug": str(teacher.get("slug") or ""),
        "updated_at": _NOW(),
    })
    if batch_id:
        result = await db.teacher_batches.update_one(
            {"id": batch_id, "partner_id": partner_id, "status": {"$ne": "archived"}},
            {"$set": values},
        )
        if not result.matched_count:
            raise HTTPException(404, "Batch not found")
        return jsonable_encoder(await db.teacher_batches.find_one({"id": batch_id}, {"_id": 0}))
    batch = {"id": _id(), **values, "status": "pending", "created_at": _NOW()}
    try:
        await db.teacher_batches.insert_one(batch)
    except DuplicateKeyError as exc:
        raise HTTPException(409, "Batch already exists") from exc
    return jsonable_encoder({key: value for key, value in batch.items() if key != "_id"})


async def _settings() -> dict:
    settings = await db.site_settings.find_one({"key": "main"}, {"_id": 0}) or {}
    from routers.coins import DEFAULT_RULES
    return {
        "default_batch_commission_pct": float(settings.get("default_batch_commission_pct", 15) or 0),
        "coin_to_inr_rate": float((settings.get("coin_economy") or {}).get("coin_to_inr_rate", DEFAULT_RULES["coin_to_inr_rate"]) or 1),
        "max_coin_discount_pct": float((settings.get("coin_economy") or {}).get("max_coin_discount_pct", DEFAULT_RULES["max_coin_discount_pct"]) or 0),
    }


async def _finish_enrollment(payment: dict, payment_id: str) -> dict:
    current_enrollment = await db.batch_enrollments.find_one({"id": payment.get("batch_enrollment_id")})
    if current_enrollment and current_enrollment.get("payment_status") == "paid":
        result = await db.payments.update_one(
            {"id": payment["id"], "status": {"$in": ["created", "processing"]}},
            {"$set": {"status": "paid", "payment_id": payment_id, "paid_at": _NOW()}},
        )
        current_payment = await db.payments.find_one({"id": payment["id"]}) or {}
        if not result.matched_count and current_payment.get("status") != "paid":
            raise HTTPException(409, "Batch payment is no longer pending")
        if current_payment.get("payment_id") not in (None, payment_id):
            raise HTTPException(409, "This enrollment was confirmed by a different payment")
        return jsonable_encoder({key: value for key, value in current_enrollment.items() if key != "_id"})
    if not current_enrollment:
        raise HTTPException(409, "Batch enrollment record is missing; contact support before retrying payment")
    batch = await db.teacher_batches.find_one({"id": payment.get("batch_id")}) or {}
    if not batch:
        raise HTTPException(404, "Course batch no longer exists")
    partner = await db.partner_teachers.find_one({"id": payment.get("partner_id")}) or {}
    rules = await _settings()
    commission_pct = float(partner.get("default_batch_commission_pct", rules["default_batch_commission_pct"]) or 0)
    commission_pct = max(0.0, min(100.0, commission_pct))
    gross = float(payment.get("gross_amount_inr", batch.get("offer_price", 0)) or 0)
    commission, partner_net = _commission_split(gross, commission_pct)
    enrollment_id = str(payment.get("batch_enrollment_id") or "")
    result = await db.payments.update_one(
        {"id": payment["id"], "status": {"$in": ["created", "processing"]}},
        {"$set": {"status": "paid", "payment_id": payment_id, "paid_at": _NOW()}},
    )
    if not result.modified_count:
        current = await db.payments.find_one({"id": payment["id"]}) or {}
        if current.get("status") != "paid":
            raise HTTPException(409, "Batch payment is no longer pending")
    enrollment_result = await db.batch_enrollments.update_one(
        {"id": enrollment_id, "payment_status": "pending"},
        {"$set": {
            "payment_status": "paid",
            "gross_amount_inr": round(gross, 2),
            "coins_used": int(payment.get("coins_used", 0) or 0),
            "coins_used_inr": round(float(payment.get("coins_used_inr", 0) or 0), 2),
            "paid_amount_inr": round(float(payment.get("amount", 0) or 0) / 100, 2),
            "commission_pct": commission_pct,
            "platform_commission_inr": commission,
            "partner_net_payable_inr": partner_net,
            "paid_at": _NOW(),
            "settled": False,
            "razorpay_payment_id": payment_id,
        }},
    )
    enrollment = await db.batch_enrollments.find_one({"id": enrollment_id}, {"_id": 0})
    if not enrollment or (not enrollment_result.matched_count and enrollment.get("payment_status") != "paid"):
        raise HTTPException(409, "Payment was received but enrollment could not be finalized; retry verification or contact support")
    return jsonable_encoder(enrollment)


async def _refund_pending_batch_coins(payment: dict) -> None:
    coins = int(payment.get("coins_used", 0) or 0)
    if coins <= 0:
        return
    from routers.coins import _award
    await _award(
        str(payment["user_id"]), coins, "Batch checkout refund", "batch_checkout_refund",
        f"batch-refund:{payment['id']}", str(payment.get("partner_id", "")),
    )


@router.post("/partner/batches/sync-url")
async def partner_batch_sync_url(body: dict, user: dict = Depends(_partner_action)):
    return await _store_partner_batch(str(user["partner_id"]), await _fetch_course_metadata(body.get("url", body.get("course_url", ""))))


@router.post("/partner/batches/bulk-csv")
async def partner_batch_bulk_csv(body: dict, user: dict = Depends(_partner_action)):
    content = str(body.get("csv", ""))
    if not content.strip() or len(content) > 2_000_000:
        raise HTTPException(422, "Paste a CSV file under 2 MB")
    try:
        reader = csv.DictReader(content.splitlines())
        rows = list(reader)
    except csv.Error as exc:
        raise HTTPException(422, "Could not read the CSV rows") from exc
    if not rows or len(rows) > 500:
        raise HTTPException(422, "CSV must contain between 1 and 500 course rows")
    created = []
    for row in rows:
        modules_text = row.get("Modules") or row.get("modules") or ""
        modules = [{"title": title.strip()} for title in re.split(r"[|\n;]", modules_text) if title.strip()]
        lessons_text = row.get("Lessons") or row.get("lessons") or ""
        lessons = []
        for index, line in enumerate(lessons_text.splitlines(), 1):
            if not line.strip():
                continue
            title, separator, url = line.partition("|")
            if not separator:
                url, title = title, f"Lesson {index}"
            lessons.append({"title": title.strip() or f"Lesson {index}", "url": url.strip()})
        body_row = {
            "title": row.get("Title") or row.get("title"),
            "description": row.get("Description") or row.get("description", ""),
            "cover_image_url": row.get("CoverImageURL") or row.get("ImageURL") or row.get("cover_image_url", ""),
            "mrp": row.get("MRP") or row.get("mrp") or row.get("OfferPrice") or row.get("offer_price", 0),
            "offer_price": row.get("OfferPrice") or row.get("offer_price") or row.get("MRP") or row.get("mrp", 0),
            "category": row.get("Category") or row.get("category") or "General",
            "sub_category": row.get("SubCategory") or row.get("sub_category") or "",
            "valid_till": row.get("ValidTill") or row.get("valid_till") or "",
            "modules": modules,
            "lessons": lessons,
        }
        created.append(await _store_partner_batch(str(user["partner_id"]), body_row))
    return {"created": len(created), "batches": created}


@router.get("/partner/batches")
async def partner_list_batches(user: dict = Depends(_partner_user)):
    partner_id = str(user["partner_id"])
    batches = await _partner_batches(partner_id, True)
    due = await db.batch_enrollments.find({"partner_id": partner_id, "payment_status": "paid", "settled": {"$ne": True}}, {"_id": 0}).to_list(10000)
    return {"batches": jsonable_encoder(batches), "pending_settlement_inr": round(sum(float(row.get("partner_net_payable_inr", 0)) for row in due), 2)}


@router.post("/partner/batches")
async def partner_create_batch(body: dict, user: dict = Depends(_partner_action)):
    return await _store_partner_batch(str(user["partner_id"]), body)


@router.put("/partner/batches/{batch_id}")
async def partner_update_batch(batch_id: str, body: dict, user: dict = Depends(_partner_action)):
    return await _store_partner_batch(str(user["partner_id"]), body, batch_id)


@router.delete("/partner/batches/{batch_id}")
async def partner_archive_batch(batch_id: str, user: dict = Depends(_partner_user)):
    await require_portal_permission(user, "batches", "can_delete")
    result = await db.teacher_batches.update_one({"id": batch_id, "partner_id": str(user["partner_id"])}, {"$set": {"status": "archived", "updated_at": _NOW()}})
    if not result.matched_count:
        raise HTTPException(404, "Batch not found")
    return {"ok": True}


@router.get("/partner/payout-details")
async def partner_get_payout_details(user: dict = Depends(_partner_user)):
    partner = await db.partner_teachers.find_one({"id": str(user["partner_id"])}, {"_id": 0}) or {}
    return _public_payout(partner)


@router.put("/partner/payout-details")
async def partner_save_payout_details(body: dict, user: dict = Depends(_partner_action)):
    allowed = {key: body[key] for key in _PAYOUT_FIELDS if key in body}
    partner_id = str(user["partner_id"])
    partner = await db.partner_teachers.find_one({"id": partner_id}) or {}
    old = _read_payout_details(partner)
    values = {**old, **allowed}
    for key in ("account_holder_name", "bank_name", "ifsc_code", "upi_id", "pan_optional"):
        values[key] = str(values.get(key, "") or "").strip()[:120]
    if "account_number" in allowed and str(allowed["account_number"]).strip():
        account = re.sub(r"\s+", "", str(allowed["account_number"]))
        if not re.fullmatch(r"\d{6,20}", account):
            raise HTTPException(422, "Bank account number must contain 6 to 20 digits")
        values["account_number"] = account
    if values.get("ifsc_code") and not re.fullmatch(r"[A-Za-z]{4}0[A-Za-z0-9]{6}", values["ifsc_code"]):
        raise HTTPException(422, "Enter a valid IFSC code")
    if values.get("upi_id") and not re.fullmatch(r"[A-Za-z0-9._-]{2,256}@[A-Za-z0-9.-]{2,64}", values["upi_id"]):
        raise HTTPException(422, "Enter a valid UPI ID")
    if not values.get("account_holder_name") or not (values.get("account_number") or values.get("upi_id")):
        raise HTTPException(422, "Add an account holder name and either bank account or UPI details")
    encrypted_values = _encrypt_payout_details(values)
    await db.partner_teachers.update_one(
        {"id": partner_id},
        {"$set": {"payout_details_enc": encrypted_values, "payout_details_updated_at": _NOW()},
         "$unset": {"payout_details": ""}},
    )
    return _public_payout({"payout_details": values})


@router.get("/partner/batch-settlements")
async def partner_batch_settlements(user: dict = Depends(_partner_user)):
    partner_id = str(user["partner_id"])
    rows = await db.batch_enrollments.find({"partner_id": partner_id, "payment_status": "paid"}, {"_id": 0}).sort("paid_at", -1).to_list(5000)
    due = sum(float(row.get("partner_net_payable_inr", 0) or 0) for row in rows if not row.get("settled"))
    paid = sum(float(row.get("partner_net_payable_inr", 0) or 0) for row in rows if row.get("settled"))
    return jsonable_encoder({"rows": rows, "pending_settlement_inr": round(due, 2), "settled_inr": round(paid, 2)})


@router.get("/partner/page-layout")
async def partner_get_page_layout(request: Request):
    user = await _partner_module_user(request, "storefront")
    partner = await db.partner_teachers.find_one({"id": str(user["partner_id"])}, {"_id": 0, "partner_page_layout": 1}) or {}
    return partner.get("partner_page_layout") or {"blocks": []}


@router.put("/partner/page-layout")
async def partner_save_page_layout(body: dict, request: Request):
    user = await _partner_module_action(request, "storefront")
    layout = _clean_page_layout(body)
    await db.partner_teachers.update_one({"id": str(user["partner_id"])}, {"$set": {"partner_page_layout": layout, "page_layout_updated_at": _NOW()}})
    return layout


class _RichHTMLSanitizer(HTMLParser):
    _ALLOWED = {"p", "br", "h1", "h2", "h3", "strong", "b", "em", "i", "ul", "ol", "li", "blockquote", "a", "img", "mark", "code", "pre"}
    _VOID = {"br", "img"}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.parts: list[str] = []
        self.skip_depth = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if self.skip_depth:
            if tag in {"script", "style", "iframe", "object", "svg"}:
                self.skip_depth += 1
            return
        if tag in {"script", "style", "iframe", "object", "svg"}:
            self.skip_depth = 1
            return
        if tag not in self._ALLOWED:
            return
        attributes = dict(attrs)
        safe_attrs = ""
        if tag == "a" and str(attributes.get("href", "")).startswith("https://"):
            safe_attrs = f' href="{html.escape(str(attributes["href"]), quote=True)}" target="_blank" rel="noopener noreferrer"'
        elif tag == "img" and str(attributes.get("src", "")).startswith("https://"):
            safe_attrs = f' src="{html.escape(str(attributes["src"]), quote=True)}" alt="{html.escape(str(attributes.get("alt", "")), quote=True)}" loading="lazy"'
        elif tag == "img":
            return
        self.parts.append(f"<{tag}{safe_attrs}>")

    def handle_endtag(self, tag: str) -> None:
        if self.skip_depth:
            if tag in {"script", "style", "iframe", "object", "svg"}:
                self.skip_depth -= 1
            return
        if tag in self._ALLOWED and tag not in self._VOID:
            self.parts.append(f"</{tag}>")

    def handle_data(self, data: str) -> None:
        if not self.skip_depth:
            self.parts.append(html.escape(data))


def _clean_rich_html(value: object) -> str:
    parser = _RichHTMLSanitizer()
    parser.feed(str(value or "")[:20000])
    return "".join(parser.parts)[:30000]


def _clean_page_layout(body: dict) -> dict:
    blocks = body.get("blocks", [])
    if not isinstance(blocks, list) or len(blocks) > 50:
        raise HTTPException(422, "Page layout must contain no more than 50 blocks")
    cleaned = []
    allowed_types = {"hero", "rich-text", "batches", "products", "videos", "social"}
    for block in blocks:
        if not isinstance(block, dict) or block.get("type") not in allowed_types:
            continue
        image_url = str(block.get("image_url", ""))[:3000]
        if image_url and (urlparse(image_url).scheme != "https" or not urlparse(image_url).hostname):
            raise HTTPException(422, "Page block images must use an HTTPS URL")
        cta_url = str(block.get("cta_url", ""))[:1000]
        if cta_url and (urlparse(cta_url).scheme != "https" or not urlparse(cta_url).hostname):
            raise HTTPException(422, "Page block links must use an HTTPS URL")
        cleaned.append({
            "id": str(block.get("id") or _id())[:80],
            "type": block["type"],
            "title": str(block.get("title", ""))[:200],
            "content": _clean_rich_html(block.get("content", "")) if block["type"] == "rich-text" else str(block.get("content", ""))[:20000],
            "visible": bool(block.get("visible", True)),
            "cta_label": str(block.get("cta_label", ""))[:100],
            "cta_url": cta_url,
            "image_url": image_url,
        })
    return {"blocks": cleaned}


@router.get("/admin/batches")
async def admin_list_batches(_: dict = Depends(_super_admin)):
    return {"batches": jsonable_encoder(await db.teacher_batches.find({}, {"_id": 0}).sort("updated_at", -1).to_list(5000))}


@router.post("/admin/batches/sync-url")
async def admin_sync_batch_url(body: dict, admin: dict = Depends(_super_admin)):
    partner_id = str(body.get("partner_id", "")).strip()
    if not partner_id:
        raise HTTPException(422, "Choose a partner before importing a course URL")
    return await _store_partner_batch(partner_id, await _fetch_course_metadata(body.get("url", body.get("course_url", ""))))


@router.post("/admin/batches")
async def admin_create_batch(body: dict, _: dict = Depends(_super_admin)):
    partner_id = str(body.get("partner_id", "")).strip()
    if not partner_id:
        raise HTTPException(422, "Choose a partner for this batch")
    record = await _store_partner_batch(partner_id, body)
    if body.get("status") in {"approved", "rejected", "pending"}:
        await db.teacher_batches.update_one({"id": record["id"]}, {"$set": {"status": body["status"]}})
        record["status"] = body["status"]
    return record


@router.put("/admin/batches/{batch_id}")
async def admin_update_batch(batch_id: str, body: dict, _: dict = Depends(_super_admin)):
    values = _clean_batch_fields(body, partial=True)
    if "status" in body:
        status = str(body["status"])
        if status not in {"pending", "approved", "rejected", "archived"}:
            raise HTTPException(422, "Batch status must be pending, approved, rejected, or archived")
        values["status"] = status
    if "partner_id" in body:
        partner_id = str(body["partner_id"]).strip()
        if not await db.partner_teachers.find_one({"id": partner_id}):
            raise HTTPException(404, "Partner not found")
        values["partner_id"] = partner_id
    if not values:
        raise HTTPException(422, "No batch fields to update")
    values["updated_at"] = _NOW()
    result = await db.teacher_batches.update_one({"id": batch_id}, {"$set": values})
    if not result.matched_count:
        raise HTTPException(404, "Batch not found")
    return jsonable_encoder(await db.teacher_batches.find_one({"id": batch_id}, {"_id": 0}))


@router.get("/admin/batch-settings")
async def admin_batch_settings(_: dict = Depends(_super_admin)):
    return await _settings()


@router.put("/admin/batch-settings")
async def admin_save_batch_settings(body: dict, _: dict = Depends(_super_admin)):
    if "default_batch_commission_pct" not in body:
        raise HTTPException(422, "default_batch_commission_pct is required")
    commission = _amount(body["default_batch_commission_pct"], "default_batch_commission_pct")
    if commission > 100:
        raise HTTPException(422, "Commission percentage must not exceed 100")
    await db.site_settings.update_one({"key": "main"}, {"$set": {"default_batch_commission_pct": commission}}, upsert=True)
    return await _settings()


@router.put("/admin/batch-settings/partners/{partner_id}")
async def admin_save_partner_batch_commission(partner_id: str, body: dict, _: dict = Depends(_super_admin)):
    if "commission_pct" not in body:
        raise HTTPException(422, "commission_pct is required")
    commission = _amount(body["commission_pct"], "commission_pct")
    if commission > 100:
        raise HTTPException(422, "Commission percentage must not exceed 100")
    result = await db.partner_teachers.update_one(
        {"id": partner_id},
        {"$set": {"default_batch_commission_pct": commission, "updated_at": _NOW()}},
    )
    if not result.matched_count:
        raise HTTPException(404, "Partner not found")
    return {"partner_id": partner_id, "commission_pct": commission}


@router.get("/admin/batch-settlements")
async def admin_batch_settlements(_: dict = Depends(_super_admin)):
    paid = await db.batch_enrollments.find({"payment_status": "paid"}, {"_id": 0}).to_list(20000)
    partners = {str(item.get("id")): item async for item in db.partner_teachers.find({}, {"_id": 0})}
    grouped: dict[str, dict] = {}
    for row in paid:
        partner_id = str(row.get("partner_id", ""))
        partner = partners.get(partner_id, {})
        item = grouped.setdefault(partner_id, {
            "partner_id": partner_id,
            "teacher_name": partner.get("teacher_name") or partner.get("brand_name") or "Teacher",
            "channel_url": partner.get("channel_url", ""),
            "enrollments": 0,
            "gross_sales_inr": 0.0,
            "coins_redeemed": 0,
            "coins_used_inr": 0.0,
            "platform_commission_inr": 0.0,
            "net_payable_inr": 0.0,
            "settled_inr": 0.0,
            "pending_inr": 0.0,
            "payout_details": _public_payout(partner),
            "settlement_status": "pending",
        })
        item["enrollments"] += 1
        item["gross_sales_inr"] += float(row.get("gross_amount_inr", 0) or 0)
        item["coins_redeemed"] += int(row.get("coins_used", 0) or 0)
        item["coins_used_inr"] += float(row.get("coins_used_inr", 0) or 0)
        item["platform_commission_inr"] += float(row.get("platform_commission_inr", 0) or 0)
        item["net_payable_inr"] += float(row.get("partner_net_payable_inr", 0) or 0)
        if row.get("settled"):
            item["settled_inr"] += float(row.get("partner_net_payable_inr", 0) or 0)
        else:
            item["pending_inr"] += float(row.get("partner_net_payable_inr", 0) or 0)
    for item in grouped.values():
        for key in ("gross_sales_inr", "coins_used_inr", "platform_commission_inr", "net_payable_inr", "settled_inr", "pending_inr"):
            item[key] = round(item[key], 2)
        item["settlement_status"] = "pending" if item["pending_inr"] else "settled"
    return {"rows": list(grouped.values()), "enrollments": jsonable_encoder(paid)}


@router.post("/admin/batch-settlements/{partner_id}/mark-paid")
async def admin_settle_batches(partner_id: str, body: dict, _: dict = Depends(_super_admin)):
    utr = re.sub(r"\s+", "", str(body.get("utr", ""))).upper()
    if not re.fullmatch(r"[A-Z0-9-]{6,40}", utr):
        raise HTTPException(422, "Enter a valid UTR / bank reference (6 to 40 letters or digits)")
    settlement_id = _id()
    result = await db.batch_enrollments.update_many(
        {"partner_id": partner_id, "payment_status": "paid", "settled": {"$ne": True}},
        {"$set": {"settled": True, "settlement_id": settlement_id, "settlement_utr": utr, "settled_at": _NOW()}},
    )
    if not result.modified_count:
        raise HTTPException(409, "There is no pending batch settlement for this teacher")
    settled = await db.batch_enrollments.find({"settlement_id": settlement_id}, {"_id": 0}).to_list(20000)
    amount = round(sum(float(row.get("partner_net_payable_inr", 0) or 0) for row in settled), 2)
    record = {
        "id": settlement_id, "partner_id": partner_id, "utr": utr, "amount_inr": amount,
        "enrollment_count": len(settled), "status": "paid", "paid_at": _NOW(), "paid_by": str(_.get("id", "")),
    }
    await db.batch_settlements.insert_one(record)
    return jsonable_encoder(record)


@router.get("/admin/partner-page-layouts")
async def admin_list_partner_page_layouts(_: dict = Depends(_super_admin)):
    partners = await db.partner_teachers.find({}, {"_id": 0, "id": 1, "teacher_name": 1, "brand_name": 1, "slug": 1, "partner_page_layout": 1}).to_list(2000)
    return {"partners": partners}


@router.get("/admin/partner-page-layouts/{partner_id}")
async def admin_get_partner_page_layout(partner_id: str, _: dict = Depends(_super_admin)):
    partner = await db.partner_teachers.find_one({"id": partner_id}, {"_id": 0, "partner_page_layout": 1})
    if not partner:
        raise HTTPException(404, "Partner not found")
    return partner.get("partner_page_layout") or {"blocks": []}


@router.put("/admin/partner-page-layouts/{partner_id}")
async def admin_save_partner_page_layout(partner_id: str, body: dict, _: dict = Depends(_super_admin)):
    layout = _clean_page_layout(body)
    result = await db.partner_teachers.update_one({"id": partner_id}, {"$set": {"partner_page_layout": layout, "page_layout_updated_at": _NOW()}})
    if not result.matched_count:
        raise HTTPException(404, "Partner not found")
    return layout


@router.get("/batches/creator/{slug}")
async def public_creator_batches(slug: str):
    normalized = re.sub(r"[^a-z0-9-]", "", slug.lower())
    partner = await db.partner_teachers.find_one({"slug": normalized}, {"_id": 0, "id": 1})
    if not partner:
        return {"batches": []}
    now = _NOW()
    batches = await db.teacher_batches.find(
        {"partner_id": partner["id"], "status": "approved"},
        {"_id": 0, "id": 1, "title": 1, "description": 1, "cover_image_url": 1, "mrp": 1, "offer_price": 1, "category": 1, "sub_category": 1, "valid_till": 1, "modules": 1, "lessons": 1, "coin_discount_allowed": 1, "teacher_name": 1},
    ).sort("category", 1).to_list(2000)
    valid = []
    for batch in batches:
        valid_till = str(batch.get("valid_till", "")).strip()
        if valid_till:
            try:
                expiry = datetime.fromisoformat(valid_till.replace("Z", "+00:00"))
                if expiry.tzinfo is None:
                    expiry = expiry.replace(tzinfo=timezone.utc)
                if expiry <= now:
                    continue
            except ValueError:
                pass
        valid.append(batch)
    return jsonable_encoder({"batches": valid})


def _get_batch_settings_coin_rules(settings: dict) -> dict:
    from routers.coins import DEFAULT_RULES
    return {**DEFAULT_RULES, **(settings.get("coin_economy") or {})}


async def _checkout_response(payment: dict, batch: dict, user: dict) -> dict:
    creds = await razorpay_creds()
    return {
        "mode": "order" if payment.get("order_id") and not payment.get("demo") else "demo",
        "key_id": "" if creds.demo else creds.key_id,
        "order_id": payment.get("order_id", ""),
        "amount": int(payment.get("amount", 0)),
        "currency": "INR",
        "name": batch["title"],
        "prefill_name": user.get("name", ""),
        "prefill_email": user.get("email", ""),
        "coins_used": int(payment.get("coins_used", 0)),
    }


@router.post("/batches/enroll")
async def enroll_batch(body: dict, user: dict = Depends(require_user)):
    batch_id = str(body.get("batch_id", "")).strip()
    batch = await db.teacher_batches.find_one({"id": batch_id, "status": "approved"}, {"_id": 0})
    if not batch:
        raise HTTPException(404, "This course batch is not available")
    user_id = str(user["id"])
    existing = await db.batch_enrollments.find_one({"user_id": user_id, "batch_id": batch_id, "payment_status": "paid"})
    if existing:
        raise HTTPException(409, "You are already enrolled in this batch")
    await db.batch_enrollments.delete_many({"user_id": user_id, "batch_id": batch_id, "payment_status": "failed"})
    if await db.batch_enrollments.find_one({"user_id": user_id, "batch_id": batch_id, "payment_status": "pending"}):
        raise HTTPException(409, "You already have a pending checkout for this batch")
    try:
        requested_coins = max(0, int(body.get("coins_to_apply", 0)))
    except (TypeError, ValueError) as exc:
        raise HTTPException(422, "coins_to_apply must be a whole number") from exc
    if requested_coins and not batch.get("coin_discount_allowed", True):
        raise HTTPException(422, "KapaCoins are not enabled for this batch")
    creator_slug = str(batch.get("creator_slug") or "")
    partner = await db.partner_teachers.find_one({"id": batch["partner_id"]}) or {}
    price = _amount(batch.get("offer_price", 0), "offer_price")
    if price < 1:
        if requested_coins:
            raise HTTPException(422, "Free batches do not need KapaCoins")
    settings = await db.site_settings.find_one({"key": "main"}, {"_id": 0}) or {}
    coin_rules = _get_batch_settings_coin_rules(settings)
    rate = float(coin_rules.get("coin_to_inr_rate", 1) or 1)
    wallet = await db.coin_wallets.find_one({"user_id": user_id}) or {}
    max_discount_pct = float(coin_rules.get("max_coin_discount_pct", 50) or 0)
    max_coins = _max_batch_coins(price, int(wallet.get("balance", 0) or 0), rate, max_discount_pct) if batch.get("coin_discount_allowed", True) else 0
    coins_used = min(requested_coins, max_coins)
    coins_used_inr = round(min(price, coins_used * rate), 2)
    amount_inr = round(max(0, price - coins_used_inr), 2)
    checkout_id = str(body.get("checkout_id") or uuid.uuid4().hex)[:120]
    if await db.payments.find_one({"user_id": user_id, "batch_checkout_id": checkout_id}):
        raise HTTPException(409, "This course checkout was already started; refresh and try again")
    enrollment_id = _id()
    enrollment = {
        "id": enrollment_id, "user_id": user_id, "batch_id": batch_id, "partner_id": str(batch["partner_id"]),
        "creator_slug": creator_slug, "title": batch["title"], "teacher_name": batch.get("teacher_name", ""),
        "payment_status": "pending", "gross_amount_inr": price, "coins_used": coins_used,
        "coins_used_inr": coins_used_inr, "paid_amount_inr": amount_inr, "settled": False,
        "created_at": _NOW(),
    }
    payment_id = _id()
    payment: dict = {
        "id": payment_id, "user_id": user_id, "kind": "batch", "batch_id": batch_id,
        "batch_enrollment_id": enrollment_id, "partner_id": str(batch["partner_id"]),
        "batch_checkout_id": checkout_id, "gross_amount_inr": price, "coins_used": coins_used,
        "coins_used_inr": coins_used_inr, "amount": int(round(amount_inr * 100)),
        "status": "created", "created_at": _NOW(),
    }
    if amount_inr > 0:
        creds = await razorpay_creds()
        if creds.demo:
            payment["order_id"] = f"demo_batch_{uuid.uuid4().hex[:20]}"
            payment["demo"] = True
        else:
            real_creds = await live_creds()
            order = await rzp(
                "POST", "/orders",
                {"amount": payment["amount"], "currency": "INR", "receipt": f"b_{uuid.uuid4().hex[:24]}",
                 "notes": {"user_id": user_id, "batch_id": batch_id, "batch_enrollment_id": enrollment_id}},
                creds=real_creds,
            )
            payment["order_id"] = order["id"]
    try:
        await db.batch_enrollments.insert_one(enrollment)
        await db.payments.insert_one(payment)
    except DuplicateKeyError as exc:
        await db.batch_enrollments.delete_one({"id": enrollment_id, "payment_status": "pending"})
        raise HTTPException(409, "An enrollment checkout already exists for this batch") from exc
    if coins_used:
        from routers.coins import _spend
        try:
            await _spend(user_id, coins_used, f"Batch checkout: {batch['title']}", "batch_checkout", f"batch-checkout:{checkout_id}", str(batch["partner_id"]))
        except HTTPException:
            await db.payments.delete_one({"id": payment_id})
            await db.batch_enrollments.delete_one({"id": enrollment_id})
            raise
    if amount_inr == 0:
        enrollment["payment_status"] = "paid"
        await _finish_enrollment(payment, "kapacoins" if coins_used else "free")
        return {"mode": "coins" if coins_used else "free", "batch_id": batch_id, "coins_used": coins_used, "amount": 0}
    return await _checkout_response(payment, batch, user)


@router.post("/batches/verify")
async def verify_batch_enrollment(body: dict, user: dict = Depends(require_user)):
    order_id = str(body.get("razorpay_order_id", ""))
    payment_id = str(body.get("razorpay_payment_id", ""))
    signature = str(body.get("razorpay_signature", ""))
    record = await db.payments.find_one({"order_id": order_id, "user_id": str(user["id"]), "kind": "batch"})
    if not record:
        raise HTTPException(404, "Unknown batch checkout")
    if record.get("demo"):
        raise HTTPException(400, "Use the demo confirmation action")
    creds = await live_creds()
    if not valid_signature(creds, f"{order_id}|{payment_id}", signature):
        raise HTTPException(400, "Invalid payment signature")
    from lib.razorpay import rzp as razorpay_request
    captured = await razorpay_request("GET", f"/payments/{payment_id}", creds=creds)
    if captured.get("order_id") != order_id or captured.get("amount") != record["amount"]:
        raise HTTPException(400, "Payment does not match the batch checkout")
    if captured.get("status") == "authorized":
        captured = await razorpay_request("POST", f"/payments/{payment_id}/capture", {"amount": record["amount"], "currency": "INR"}, creds=creds)
    if captured.get("status") != "captured":
        raise HTTPException(409, "Payment is not complete yet")
    enrollment = await _finish_enrollment(record, payment_id)
    return {"ok": True, "enrollment": jsonable_encoder(enrollment)}


@router.post("/batches/cancel")
async def cancel_batch_checkout(body: dict, user: dict = Depends(require_user)):
    checkout_id = str(body.get("checkout_id", ""))
    payment = await db.payments.find_one({"batch_checkout_id": checkout_id, "user_id": str(user["id"]), "kind": "batch", "status": "created"})
    if not payment:
        return {"ok": True}
    changed = await db.payments.update_one({"id": payment["id"], "status": "created"}, {"$set": {"status": "cancelled", "cancelled_at": _NOW()}})
    if changed.modified_count:
        await db.batch_enrollments.update_one({"id": payment["batch_enrollment_id"], "payment_status": "pending"}, {"$set": {"payment_status": "failed"}})
        await _refund_pending_batch_coins(payment)
        account = await db.users.find_one({"id": str(user["id"])}, {"_id": 0, "name": 1, "phone": 1, "phone_number": 1, "email": 1}) or {}
        batch = await db.teacher_batches.find_one({"id": str(payment.get("batch_id", ""))}, {"_id": 0, "title": 1, "partner_id": 1}) or {}
        await db.abandoned_checkouts.update_one({"checkout_id": checkout_id}, {"$set": {"checkout_id": checkout_id, "user_id": str(user["id"]), "partner_id": str(batch.get("partner_id", "")), "kind": "batch", "item_id": str(payment.get("batch_id", "")), "item_title": str(batch.get("title", "Batch")), "contact_name": account.get("name", ""), "email": account.get("email", ""), "phone": account.get("phone") or account.get("phone_number", ""), "status": "open", "created_at": _NOW()}}, upsert=True)
    return {"ok": True}


@router.post("/batches/demo-confirm")
async def confirm_batch_demo(body: dict, user: dict = Depends(require_user)):
    order_id = str(body.get("order_id", ""))
    payment = await db.payments.find_one({"order_id": order_id, "user_id": str(user["id"]), "kind": "batch", "demo": True})
    if not payment:
        raise HTTPException(404, "Unknown demo checkout")
    if payment.get("status") != "paid":
        await _finish_enrollment(payment, f"demo_{uuid.uuid4().hex[:16]}")
    return {"ok": True, "batch_id": payment["batch_id"]}


@router.get("/batches/enrollments/me")
async def my_batch_enrollments(user: dict = Depends(require_user)):
    rows = await db.batch_enrollments.find(
        {"user_id": str(user["id"]), "payment_status": "paid"},
        {"_id": 0},
    ).sort("paid_at", -1).to_list(1000)
    batch_ids = [row["batch_id"] for row in rows]
    batches = {item["id"]: item async for item in db.teacher_batches.find({"id": {"$in": batch_ids}}, {"_id": 0})}
    result = []
    for row in rows:
        batch = batches.get(row["batch_id"], {})
        result.append({**row, "description": batch.get("description", ""), "cover_image_url": batch.get("cover_image_url", ""), "category": batch.get("category", ""), "modules": batch.get("modules", []), "lessons": batch.get("lessons", [])})
    return {"enrollments": jsonable_encoder(result)}


@router.get("/batches/{batch_id}/access")
async def get_batch_access(batch_id: str, user: dict = Depends(require_user)):
    enrollment = await db.batch_enrollments.find_one(
        {"batch_id": batch_id, "user_id": str(user["id"]), "payment_status": "paid"},
        {"_id": 0},
    )
    if not enrollment:
        raise HTTPException(403, "Enroll in this batch to access its lessons")
    batch = await db.teacher_batches.find_one({"id": batch_id}, {"_id": 0, "lessons": 1, "modules": 1, "title": 1})
    return jsonable_encoder({"enrollment": enrollment, "batch": batch or {}})
