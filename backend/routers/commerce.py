"""Multi-vendor affiliate storefronts, partner applications and attribution APIs."""

from __future__ import annotations

import asyncio
import ipaddress
import json
import secrets
import socket
import uuid
from datetime import datetime, timedelta, timezone
from html.parser import HTMLParser
from urllib.parse import parse_qsl, urlencode, urljoin, urlparse, urlunparse

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.responses import RedirectResponse
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from lib.auth import current_user, hash_password, require_portal_permission, require_user, role_of
from lib.db import db

public = APIRouter()
partner = APIRouter(prefix="/partner")
admin = APIRouter(prefix="/admin")

VERTICALS = {"Books & Publishing", "EdTech & Courses", "Student Gadgets", "D2C / Lifestyle", "Educator"}
SYNC_INTERVALS = {"manual": None, "6h": 6, "24h": 24}
MAX_HTML_BYTES = 1_500_000


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _id() -> str:
    return uuid.uuid4().hex


def _public_doc(doc: dict | None) -> dict:
    return {key: value for key, value in (doc or {}).items() if key != "_id"}


async def _require_partner(request: Request, user: dict = Depends(require_user)) -> dict:
    if role_of(user) != "partner" or not user.get("partner_id"):
        raise HTTPException(403, "Partner or vendor access required")
    path = request.url.path
    method = request.method.upper()
    if path == "/api/partner/catalog":
        permission = ("storefront", "can_view")
    elif path == "/api/partner/catalog/sync-url" and method == "POST":
        permission = ("storefront", "can_create")
    elif path.startswith("/api/partner/catalog/products/"):
        permission = ("storefront", "can_delete") if method == "DELETE" else ("storefront", "can_edit")
    elif path.startswith("/api/partner/commerce/analytics") or "/commerce/products/" in path and path.endswith("/events"):
        permission = ("analytics", "can_view")
    elif path == "/api/partner/commerce/conversions":
        permission = ("offers", "can_create")
    elif path == "/api/partner/commerce/payouts/request":
        permission = ("payouts", "can_create")
    else:
        permission = None
    if permission:
        await require_portal_permission(user, *permission)
    return user


async def _require_super_admin(request: Request) -> dict:
    user = await require_user(request)
    if role_of(user) != "admin":
        raise HTTPException(403, "Super Admin access required")
    return user


async def _normalized_https_url(value: str) -> str:
    parsed = urlparse(str(value or "").strip())
    if parsed.scheme.lower() != "https" or not parsed.hostname or parsed.username or parsed.password:
        raise HTTPException(422, "Enter a public HTTPS store URL")
    host = parsed.hostname.lower().rstrip(".")
    if host in {"localhost", "localhost.localdomain"} or host.endswith((".localhost", ".local", ".internal")):
        raise HTTPException(422, "Local and internal store URLs cannot be synced")
    try:
        port = parsed.port or 443
        addresses = await asyncio.to_thread(socket.getaddrinfo, host, port, type=socket.SOCK_STREAM)
        if not addresses or any(not ipaddress.ip_address(item[4][0]).is_global for item in addresses):
            raise HTTPException(422, "Store URL must resolve to a public internet address")
    except (OSError, ValueError) as exc:
        raise HTTPException(422, "Store URL hostname could not be resolved") from exc
    return urlunparse(("https", parsed.netloc, parsed.path or "/", "", parsed.query, ""))


class _PageParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.meta: dict[str, str] = {}
        self.links: list[str] = []
        self.jsonld: list[str] = []
        self.locations: list[str] = []
        self._in_location = False
        self._script = False
        self._script_is_jsonld = False
        self._script_text: list[str] = []

    def handle_starttag(self, tag, attrs):
        attrs = {str(k).lower(): str(v or "") for k, v in attrs}
        tag = tag.lower()
        if tag == "meta":
            key = (attrs.get("property") or attrs.get("name") or "").lower()
            if key and attrs.get("content"):
                self.meta[key] = attrs["content"].strip()
        elif tag == "a" and attrs.get("href"):
            self.links.append(attrs["href"])
        elif tag == "script":
            self._script = True
            self._script_is_jsonld = "ld+json" in attrs.get("type", "").lower()
            self._script_text = []
        elif tag == "loc":
            self._in_location = True

    def handle_data(self, data):
        if self._script and self._script_is_jsonld:
            self._script_text.append(data)
        if self._in_location and data.strip():
            self.locations.append(data.strip())

    def handle_endtag(self, tag):
        if tag.lower() == "script" and self._script:
            if self._script_is_jsonld:
                self.jsonld.append("".join(self._script_text))
            self._script = False
            self._script_is_jsonld = False
            self._script_text = []
        elif tag.lower() == "loc":
            self._in_location = False


def _jsonld_nodes(value):
    if isinstance(value, list):
        for item in value:
            yield from _jsonld_nodes(item)
    elif isinstance(value, dict):
        if isinstance(value.get("@graph"), list):
            yield from _jsonld_nodes(value["@graph"])
        yield value


def _product_from_jsonld(node: dict, page_url: str, brand_name: str) -> dict | None:
    types = node.get("@type", [])
    if isinstance(types, str):
        types = [types]
    if not any(str(kind).lower() == "product" for kind in types):
        return None
    name = str(node.get("name") or "").strip()
    if not name:
        return None
    offer = node.get("offers") or {}
    if isinstance(offer, list):
        offer = offer[0] if offer else {}
    price = float(offer.get("price") or offer.get("lowPrice") or 0) if isinstance(offer, dict) else 0
    mrp = float(offer.get("highPrice") or offer.get("price") or price) if isinstance(offer, dict) else price
    image = node.get("image") or ""
    if isinstance(image, list):
        image = image[0] if image else ""
    if isinstance(image, dict):
        image = image.get("url") or image.get("contentUrl") or ""
    image = urljoin(page_url, str(image)) if image else ""
    return {
        "title": name[:240], "description": str(node.get("description") or "")[:4000],
        "image_url": image, "destination_url": str(node.get("url") or page_url),
        "category": str(node.get("category") or "Featured")[:120], "subcategory": "",
        "price_inr": max(0, price), "mrp_inr": max(price, mrp),
        "sku": str(node.get("sku") or node.get("mpn") or "")[:120], "brand_name": brand_name,
    }


async def _fetch_page(url: str) -> tuple[str, _PageParser]:
    url = await _normalized_https_url(url)
    async with httpx.AsyncClient(timeout=httpx.Timeout(15, connect=5), follow_redirects=False, headers={"User-Agent": "KapaGlobalCatalogSync/1.0 (+https://kapaglobal.in)"}) as client:
        response = await client.get(url)
    if response.is_redirect:
        location = response.headers.get("location", "")
        redirect = await _normalized_https_url(urljoin(url, location))
        if urlparse(redirect).hostname != urlparse(url).hostname:
            raise HTTPException(422, "Store redirects to a different host; submit that HTTPS store URL directly")
        async with httpx.AsyncClient(timeout=httpx.Timeout(15, connect=5), follow_redirects=False, headers={"User-Agent": "KapaGlobalCatalogSync/1.0 (+https://kapaglobal.in)"}) as client:
            response = await client.get(redirect)
        url = redirect
    if response.is_error:
        raise HTTPException(502, f"Store returned HTTP {response.status_code}")
    content_type = response.headers.get("content-type", "").lower()
    if "html" not in content_type and "xml" not in content_type and "text/plain" not in content_type:
        raise HTTPException(415, "Store URL did not return HTML or sitemap metadata")
    body = response.content[:MAX_HTML_BYTES].decode(response.encoding or "utf-8", errors="replace")
    parser = _PageParser()
    parser.feed(body)
    return url, parser


async def _extract_products(url: str, brand_name: str, explicit_rows: list[dict] | None = None, product_urls: list[str] | None = None) -> list[dict]:
    clean_url, parser = await _fetch_page(url)
    products: list[dict] = []
    jsonld_urls: list[str] = []
    for raw in parser.jsonld:
        try:
            for node in _jsonld_nodes(json.loads(raw)):
                item = _product_from_jsonld(node, clean_url, brand_name)
                if item:
                    products.append(item)
                types = node.get("@type", [])
                if isinstance(types, str):
                    types = [types]
                if any(str(kind).lower() == "itemlist" for kind in types):
                    for entry in node.get("itemListElement", []) or []:
                        nested_item = entry.get("item", {}) if isinstance(entry, dict) else {}
                        candidate = (nested_item.get("url") or nested_item.get("@id") or entry.get("url", "")) if isinstance(nested_item, dict) and isinstance(entry, dict) else str(nested_item) if isinstance(nested_item, str) else ""
                        if candidate:
                            jsonld_urls.append(urljoin(clean_url, str(candidate)))
        except (json.JSONDecodeError, TypeError, ValueError):
            continue
    if not products:
        title = parser.meta.get("og:title") or parser.meta.get("twitter:title") or parser.meta.get("title") or ""
        if title:
            image = parser.meta.get("og:image") or parser.meta.get("twitter:image") or ""
            raw_price = parser.meta.get("product:price:amount") or parser.meta.get("og:price:amount") or "0"
            try:
                price = float(raw_price)
            except (TypeError, ValueError):
                price = 0.0
            if price > 0 or product_urls or explicit_rows:
                products.append({"title": title[:240], "description": parser.meta.get("og:description", "")[:4000], "image_url": urljoin(clean_url, image) if image else "", "destination_url": clean_url, "category": "Featured", "subcategory": "", "price_inr": price, "mrp_inr": price, "sku": "", "brand_name": brand_name})
    item_urls = jsonld_urls + [urljoin(clean_url, item) for item in (product_urls or []) if item]
    for raw in parser.links:
        candidate = urljoin(clean_url, raw)
        parsed = urlparse(candidate)
        if parsed.scheme == "https" and parsed.hostname == urlparse(clean_url).hostname and any(marker in parsed.path.lower() for marker in ("/product/", "/products/", "/item/", "/p/")):
            item_urls.append(candidate)
    for candidate in parser.locations:
        parsed = urlparse(candidate)
        if parsed.scheme == "https" and parsed.hostname == urlparse(clean_url).hostname and any(marker in parsed.path.lower() for marker in ("/product/", "/products/", "/item/", "/p/")):
            item_urls.append(candidate)
    if not item_urls:
        try:
            _, sitemap = await _fetch_page(urljoin(clean_url, "/sitemap.xml"))
            sitemap_urls = [candidate for candidate in sitemap.locations if urlparse(candidate).scheme == "https" and urlparse(candidate).hostname == urlparse(clean_url).hostname]
            item_urls.extend(candidate for candidate in sitemap_urls if any(marker in urlparse(candidate).path.lower() for marker in ("/product/", "/products/", "/item/", "/p/")))
            for nested_url in [candidate for candidate in sitemap_urls if urlparse(candidate).path.lower().endswith(".xml")][:5]:
                _, nested = await _fetch_page(nested_url)
                item_urls.extend(candidate for candidate in nested.locations if urlparse(candidate).scheme == "https" and urlparse(candidate).hostname == urlparse(clean_url).hostname and any(marker in urlparse(candidate).path.lower() for marker in ("/product/", "/products/", "/item/", "/p/")))
        except (HTTPException, httpx.HTTPError):
            pass
    for item_url in list(dict.fromkeys(item_urls))[:30]:
        if urlparse(item_url).path == urlparse(clean_url).path:
            continue
        try:
            page_url, item_parser = await _fetch_page(item_url)
            found = []
            for raw in item_parser.jsonld:
                try:
                    found.extend(item for node in _jsonld_nodes(json.loads(raw)) if (item := _product_from_jsonld(node, page_url, brand_name)))
                except (json.JSONDecodeError, TypeError, ValueError):
                    continue
            if not found:
                title = item_parser.meta.get("og:title") or item_parser.meta.get("twitter:title") or ""
                price = float(item_parser.meta.get("product:price:amount") or 0)
                if title:
                    found.append({"title": title[:240], "description": item_parser.meta.get("og:description", "")[:4000], "image_url": urljoin(page_url, item_parser.meta.get("og:image", "")), "destination_url": page_url, "category": "Featured", "subcategory": "", "price_inr": price, "mrp_inr": price, "sku": "", "brand_name": brand_name})
            products.extend(found)
        except (HTTPException, httpx.HTTPError, ValueError):
            continue
    for row in explicit_rows or []:
        title = str(row.get("title") or "").strip()
        destination = str(row.get("destination_url") or row.get("url") or "").strip()
        if not title or not destination:
            continue
        products.append({"title": title[:240], "description": str(row.get("description", ""))[:4000], "image_url": str(row.get("image_url", "")), "destination_url": await _normalized_https_url(destination), "category": str(row.get("category") or "Featured")[:120], "subcategory": str(row.get("subcategory") or "")[:120], "price_inr": max(0, float(row.get("price_inr", row.get("sale_price", 0)) or 0)), "mrp_inr": max(0, float(row.get("mrp_inr", row.get("mrp", row.get("price_inr", 0))) or 0)), "sku": str(row.get("sku", ""))[:120], "coupon_code": str(row.get("coupon_code", ""))[:80], "brand_name": brand_name})
    unique = {}
    for item in products:
        item["discount_pct"] = round(max(0, (item["mrp_inr"] - item["price_inr"]) / item["mrp_inr"] * 100), 1) if item["mrp_inr"] else 0
        unique[item["destination_url"]] = item
    return list(unique.values())[:250]


async def _brand_from_partner(user: dict, brand_id: str = "") -> dict:
    query = {"partner_id": str(user.get("partner_id", ""))}
    if brand_id:
        query["id"] = brand_id
    brand = await db.affiliate_brands.find_one(query)
    if not brand:
        raise HTTPException(404, "Partner storefront not found")
    return brand


async def _sync_brand(brand: dict, url: str | None = None, rows: list[dict] | None = None, product_urls: list[str] | None = None) -> dict:
    sync_url = await _normalized_https_url(url or brand.get("store_url", ""))
    products = await _extract_products(sync_url, brand.get("brand_name", "Partner Store"), rows, product_urls)
    now = _now()
    upserted = 0
    for product in products:
        document = {**product, "brand_id": brand["id"], "brand_slug": brand["slug"], "partner_id": brand.get("partner_id", ""), "is_active": True, "is_featured": False, "coupon_code": str(product.get("coupon_code", ""))[:80], "updated_at": now}
        await db.affiliate_products.update_one({"brand_id": brand["id"], "destination_url": product["destination_url"]}, {"$set": document, "$setOnInsert": {"id": _id(), "created_at": now, "clicks": 0, "views": 0, "coupon_copies": 0}}, upsert=True)
        upserted += 1
    hours = SYNC_INTERVALS.get(brand.get("sync_interval", "manual"))
    await db.affiliate_brands.update_one({"id": brand["id"]}, {"$set": {"store_url": sync_url, "last_synced_at": now, "next_sync_at": now + timedelta(hours=hours) if hours else None, "last_sync_count": upserted, "sync_status": "synced", "updated_at": now}})
    return {"brand_id": brand["id"], "products_synced": upserted, "synced_at": now}


async def _log_product_event(product: dict, event: str, user: dict | None, request: Request, source_page: str = "") -> dict:
    now = _now()
    click_id = _id()
    user_agent = request.headers.get("user-agent", "").lower()
    device = "tablet" if "ipad" in user_agent or ("android" in user_agent and "mobile" not in user_agent) else "mobile" if any(key in user_agent for key in ("mobile", "iphone", "android")) else "desktop"
    event_doc = {"id": click_id, "click_id": click_id, "product_id": product["id"], "brand_id": product["brand_id"], "brand_slug": product.get("brand_slug", ""), "partner_id": product.get("partner_id", ""), "user_id": str(user.get("id", "")) if user else "", "source_page": (source_page or request.headers.get("referer", ""))[:500], "event": event, "device": device, "city": str((user or {}).get("city", "")), "state": str((user or {}).get("state", "")), "timestamp": now, "created_at": now}
    await db.offer_click_logs.insert_one(event_doc)
    field = {"view": "views", "click": "clicks", "coupon_copy": "coupon_copies"}.get(event)
    if field:
        await db.affiliate_products.update_one({"id": product["id"]}, {"$inc": {field: 1}})
    if event == "click" and user:
        from routers.coins import DEFAULT_RULES, _award
        settings = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "coin_economy": 1}) or {}
        rules = {**DEFAULT_RULES, **(settings.get("coin_economy") or {})}
        share = max(0, min(100, float(product.get("coin_reward_share", 100))))
        amount = round(float(rules.get("referral_visit_coins", 2)) * share / 100)
        day_start = _now().replace(hour=0, minute=0, second=0, microsecond=0)
        rewarded_clicks_today = await db.coin_ledger.count_documents({"user_id": str(user["id"]), "source": "referral_click", "created_at": {"$gte": day_start}})
        if amount and rewarded_clicks_today < 20:
            await _award(str(user["id"]), amount, f"Visited {product.get('brand_name', 'partner')} offer", "referral_click", f"affiliate-click:{click_id}", product.get("partner_id", ""))
    return event_doc


async def ensure_defaults():
    await db.affiliate_brands.create_index("slug", unique=True)
    await db.affiliate_products.create_index([("brand_id", 1), ("destination_url", 1)], unique=True)
    await db.offer_click_logs.create_index([("brand_id", 1), ("timestamp", -1)])
    await db.affiliate_conversions.create_index("order_ref", unique=True, sparse=True)
    await db.partner_applications.create_index([("email", 1), ("status", 1)])
    await db.affiliate_product_redemptions.create_index([("user_id", 1), ("product_id", 1)], unique=True)


async def sync_loop():
    while True:
        await asyncio.sleep(900)
        due = await db.affiliate_brands.find({"is_active": True, "sync_interval": {"$in": ["6h", "24h"]}, "next_sync_at": {"$lte": _now()}}).to_list(100)
        for brand in due:
            try:
                await _sync_brand(brand)
            except Exception as exc:
                await db.affiliate_brands.update_one({"id": brand["id"]}, {"$set": {"sync_status": "error", "sync_error": str(exc)[:300], "updated_at": _now()}})


@public.post("/partners/apply")
async def apply_as_partner(body: dict):
    name = str(body.get("company_name") or body.get("channel_name") or "").strip()
    email = str(body.get("email", "")).strip().lower()
    vertical = str(body.get("vertical", "")).strip()
    website = await _normalized_https_url(str(body.get("store_website_url", "")))
    if len(name) < 2 or "@" not in email or vertical not in VERTICALS:
        raise HTTPException(422, "Provide a valid company/channel, email, vertical and store website")
    if await db.partner_applications.find_one({"email": email, "status": "pending"}):
        raise HTTPException(409, "A pitch for this email is already under review")
    commission_type = str(body.get("commission_type", "percent"))
    if commission_type not in {"percent", "per_click", "per_lead"}:
        raise HTTPException(422, "Choose commission as percent, per click or per lead")
    amount = float(body.get("proposed_commission_value", 0) or 0)
    if amount < 0 or amount > (100 if commission_type == "percent" else 100000):
        raise HTTPException(422, "Proposed commission is outside the allowed range")
    application = {"id": _id(), "company_name": name[:160], "email": email[:254], "phone": str(body.get("phone", ""))[:32], "channel_name": str(body.get("channel_name", ""))[:160], "store_website_url": website, "vertical": vertical, "commission_type": commission_type, "proposed_commission_value": amount, "payout_details": {"upi_id": str((body.get("payout_details") or {}).get("upi_id", ""))[:120], "bank_account_name": str((body.get("payout_details") or {}).get("bank_account_name", ""))[:160], "bank_account_number": str((body.get("payout_details") or {}).get("bank_account_number", ""))[:64], "ifsc": str((body.get("payout_details") or {}).get("ifsc", ""))[:20]}, "pitch": str(body.get("pitch", ""))[:4000], "status": "pending", "created_at": _now()}
    await db.partner_applications.insert_one(application)
    return {"application_id": application["id"], "status": "pending", "message": "Your partner pitch has been sent for Super Admin review."}


async def _issue_partner_account(application: dict, commission_type: str, commission_value: float, coin_reward_share: float, platform_fee_pct: float, temporary_password: str = "") -> dict:
    email = str(application.get("email", "")).strip().lower()
    partner_id = str(application.get("partner_id") or _id())
    found = await db.users.find_one({"email": email})
    created_password = ""
    if found:
        if role_of(found) == "admin":
            raise HTTPException(409, "An administrator account cannot be converted to a partner")
        await db.users.update_one({"id": found["id"]}, {"$set": {"partner_id": partner_id, "role": "partner", "is_active": True, "is_verified": True, "email_verified": True}})
    else:
        from lib.auth import hash_password
        created_password = temporary_password or secrets.token_urlsafe(12)
        await db.users.insert_one({"id": _id(), "name": application.get("company_name") or application.get("teacher_name") or email.split("@")[0], "email": email, "mobile": application.get("phone", ""), "password_hash": hash_password(created_password), "partner_id": partner_id, "role": "partner", "is_admin": False, "is_active": True, "is_verified": True, "email_verified": True, "streak_count": 0, "xp": 0, "created_at": _now()})
    brand_name = str(application.get("company_name") or application.get("brand_name") or application.get("teacher_name") or "Partner Store")[:160]
    existing = await db.partner_teachers.find_one({"id": partner_id})
    partner_doc = {**(existing or {}), "id": partner_id, "email": email, "teacher_name": application.get("channel_name") or application.get("teacher_name") or brand_name, "brand_name": brand_name, "channel_url": application.get("store_website_url") or application.get("channel_url", ""), "website_url": application.get("store_website_url") or "", "phone": application.get("phone", ""), "vertical": application.get("vertical", "Educator"), "payout_details": application.get("payout_details", {}), "commission_type": commission_type, "commission_value": commission_value, "coin_reward_share": coin_reward_share, "platform_fee_pct": platform_fee_pct, "trusted_partner": True, "is_active": True, "created_at": existing.get("created_at", _now()) if existing else _now(), "updated_at": _now()}
    await db.partner_teachers.update_one({"id": partner_id}, {"$set": partner_doc}, upsert=True)
    brand = await db.affiliate_brands.find_one({"partner_id": partner_id, "slug": str(brand_name).lower().replace(" ", "-")[:80]})
    if not brand:
        slug_base = "".join(char.lower() if char.isalnum() else "-" for char in brand_name).strip("-")[:70] or "partner-store"
        slug = slug_base
        if await db.affiliate_brands.find_one({"slug": slug}):
            slug = f"{slug_base}-{partner_id[:6]}"
        await db.affiliate_brands.insert_one({"id": _id(), "partner_id": partner_id, "brand_name": brand_name, "slug": slug, "store_url": await _normalized_https_url(application.get("store_website_url") or application.get("channel_url", "")), "vertical": application.get("vertical", "Educator"), "commission_type": commission_type, "commission_value": commission_value, "platform_fee_pct": platform_fee_pct, "coin_reward_share": coin_reward_share, "is_active": True, "sync_interval": "manual", "sync_status": "never_synced", "created_at": _now(), "updated_at": _now()})
    return {"partner_id": partner_id, "email": email, "temporary_password": created_password, "created_account": bool(created_password)}


@admin.get("/partners/applications")
async def admin_partner_applications(status: str = "pending", _admin: dict = Depends(_require_super_admin)):
    query = {} if status == "all" else {"status": status}
    rows = await db.partner_applications.find(query, {"_id": 0}).sort("created_at", -1).to_list(1000)
    for row in rows:
        row["has_bank_account"] = bool((row.get("payout_details") or {}).get("bank_account_number"))
    return rows


@admin.post("/partners/approve")
async def approve_partner_pitch(body: dict, _admin: dict = Depends(_require_super_admin)):
    application = await db.partner_applications.find_one({"id": str(body.get("application_id", "")), "status": "pending"})
    if not application:
        raise HTTPException(404, "Pending partner pitch not found")
    commission_type = str(body.get("commission_type", application.get("commission_type", "percent")))
    if commission_type not in {"percent", "per_click", "per_lead"}:
        raise HTTPException(422, "Invalid commission type")
    commission_value = float(body.get("commission_value", application.get("proposed_commission_value", 0)) or 0)
    coin_share = max(0, min(100, float(body.get("coin_reward_share", 100))))
    platform_fee = max(0, min(100, float(body.get("platform_fee_pct", 20))))
    account = await _issue_partner_account(application, commission_type, commission_value, coin_share, platform_fee, str(body.get("temporary_password", "")))
    await db.partner_applications.update_one({"id": application["id"], "status": "pending"}, {"$set": {"status": "approved", "partner_id": account["partner_id"], "reviewed_at": _now(), "commission_type": commission_type, "commission_value": commission_value, "coin_reward_share": coin_share, "platform_fee_pct": platform_fee}})
    return {"ok": True, "partner_id": account["partner_id"], "email": account["email"], "created_account": account["created_account"], "temporary_password": account["temporary_password"]}


@admin.post("/partners/create")
async def admin_create_partner_login(body: dict, _admin: dict = Depends(_require_super_admin)):
    email = str(body.get("email", "")).strip().lower()
    brand = str(body.get("brand_name") or body.get("name") or "").strip()
    vertical = str(body.get("vertical", "Educator"))
    if "@" not in email or len(brand) < 2 or vertical not in VERTICALS:
        raise HTTPException(422, "Valid email, brand name and vertical are required")
    application = {"email": email, "company_name": brand, "teacher_name": brand, "channel_name": str(body.get("channel_name", brand)), "phone": str(body.get("phone", "")), "store_website_url": await _normalized_https_url(body.get("store_website_url", "https://kapaglobal.in")), "vertical": vertical, "payout_details": body.get("payout_details", {})}
    result = await _issue_partner_account(application, str(body.get("commission_type", "percent")), float(body.get("commission_value", 10)), float(body.get("coin_reward_share", 100)), float(body.get("platform_fee_pct", 20)), str(body.get("temporary_password", "")))
    return {"ok": True, **result}


@public.get("/offers/brands")
async def list_storefront_brands():
    brands = await db.affiliate_brands.find({"is_active": True}, {"_id": 0, "commission_value": 0, "payout_details": 0}).sort("brand_name", 1).to_list(1000)
    for brand in brands:
        brand["product_count"] = await db.affiliate_products.count_documents({"brand_id": brand["id"], "is_active": True})
    return brands


@public.get("/offers/brands/{brand_slug}")
async def storefront_products(brand_slug: str, q: str = "", category: str = "", subcategory: str = "", limit: int = 100, offset: int = 0):
    brand = await db.affiliate_brands.find_one({"slug": brand_slug.lower(), "is_active": True}, {"_id": 0, "commission_value": 0, "payout_details": 0})
    if not brand:
        raise HTTPException(404, "Storefront not found")
    query: dict = {"brand_id": brand["id"], "is_active": True}
    if category:
        query["category"] = category
    if subcategory:
        query["subcategory"] = subcategory
    if q.strip():
        query["$or"] = [{"title": {"$regex": q.strip()[:100], "$options": "i"}}, {"description": {"$regex": q.strip()[:100], "$options": "i"}}]
    products = await db.affiliate_products.find(query, {"_id": 0, "commission_value": 0, "partner_id": 0}).sort([("is_featured", -1), ("updated_at", -1)]).skip(max(0, offset)).limit(min(200, max(1, limit))).to_list(200)
    categories = await db.affiliate_products.distinct("category", {"brand_id": brand["id"], "is_active": True})
    subcategories = await db.affiliate_products.distinct("subcategory", {"brand_id": brand["id"], "is_active": True})
    return {"brand": brand, "products": products, "categories": [item for item in categories if item], "subcategories": [item for item in subcategories if item], "total": await db.affiliate_products.count_documents(query)}


@public.post("/offers/products/{product_id}/view")
async def product_view(product_id: str, request: Request, user: dict | None = Depends(current_user), body: dict | None = None):
    product = await db.affiliate_products.find_one({"id": product_id, "is_active": True})
    if not product:
        raise HTTPException(404, "Product not found")
    event = await _log_product_event(product, "view", user, request, str((body or {}).get("source_page", "")))
    return {"tracked": True, "event_id": event["id"]}


@public.get("/offers/go/{product_id}")
async def product_redirect(product_id: str, request: Request, user: dict | None = Depends(current_user)):
    product = await db.affiliate_products.find_one({"id": product_id, "is_active": True})
    if not product:
        offer = await db.offers_catalog.find_one({"id": product_id, "status": "approved", "is_active": {"$ne": False}})
        if not offer or not (offer.get("tracking_url") or offer.get("referral_url")):
            raise HTTPException(404, "Offer is no longer available")
        destination = await _normalized_https_url(offer.get("tracking_url") or offer.get("referral_url"))
        click_id = _id()
        now = _now()
        offer_event = {"id": click_id, "click_id": click_id, "offer_id": offer["id"], "product_id": offer["id"], "brand_id": offer.get("brand_id", ""), "brand_slug": offer.get("brand_slug", ""), "partner_id": offer.get("partner_id", ""), "user_id": str(user.get("id", "")) if user else "", "event": "click", "source_page": request.query_params.get("source_page", "")[:500], "timestamp": now, "created_at": now, "device": "mobile" if "mobile" in request.headers.get("user-agent", "").lower() else "desktop", "city": str((user or {}).get("city", "")), "state": str((user or {}).get("state", ""))}
        await db.offer_click_logs.insert_one(offer_event)
        await db.offer_traffic.insert_one({"id": click_id, "offer_id": offer["id"], "partner_id": offer.get("partner_id", ""), "source": request.query_params.get("source_page", "offers_dropdown"), "user_id": offer_event["user_id"], "event": "click", "created_at": now})
        await db.offers_catalog.update_one({"id": offer["id"]}, {"$inc": {"clicks": 1}})
        if user:
            from routers.coins import DEFAULT_RULES, _award
            settings = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "coin_economy": 1}) or {}
            rules = {**DEFAULT_RULES, **(settings.get("coin_economy") or {})}
            reward = int(rules.get("referral_visit_coins", 2))
            day_start = _now().replace(hour=0, minute=0, second=0, microsecond=0)
            rewarded_clicks_today = await db.coin_ledger.count_documents({"user_id": str(user["id"]), "source": "referral_click", "created_at": {"$gte": day_start}})
            if reward and rewarded_clicks_today < 20:
                await _award(str(user["id"]), reward, f"Visited {offer.get('brand_name','partner')} offer", "referral_click", f"affiliate-offer-click:{click_id}", offer.get("partner_id", ""))
        parsed = urlparse(destination)
        params = parse_qsl(parsed.query, keep_blank_values=True)
        params.extend([("ref", "kapaglobal"), ("brand", offer.get("brand_slug") or offer.get("partner_id", "")), ("cid", click_id), ("uid", offer_event["user_id"])])
        return RedirectResponse(urlunparse(parsed._replace(query=urlencode(params))), status_code=302)
    destination = await _normalized_https_url(product.get("destination_url", ""))
    click_id = request.query_params.get("click_id", "")
    event = await db.offer_click_logs.find_one({"click_id": click_id, "product_id": product_id, "event": "click"}) if click_id else None
    if not event:
        event = await _log_product_event(product, "click", user, request, request.query_params.get("source_page", ""))
    parsed = urlparse(destination)
    query = parse_qsl(parsed.query, keep_blank_values=True)
    query.extend([("ref", "kapaglobal"), ("brand", product.get("brand_slug", "")), ("cid", event["click_id"]), ("uid", event.get("user_id", ""))])
    return RedirectResponse(urlunparse(parsed._replace(query=urlencode(query))), status_code=302)


@public.post("/offers/products/{product_id}/prepare-redirect")
async def prepare_product_redirect(product_id: str, request: Request, body: dict | None = None, user: dict | None = Depends(current_user)):
    product = await db.affiliate_products.find_one({"id": product_id, "is_active": True})
    if not product:
        raise HTTPException(404, "Offer is no longer available")
    event = await _log_product_event(product, "click", user, request, str((body or {}).get("source_page", "")))
    return {"redirect_path": f"/api/offers/go/{product_id}?{urlencode({'click_id': event['click_id'], 'source_page': str((body or {}).get('source_page', ''))})}"}


@public.post("/offers/products/{product_id}/coupon-copy")
async def copy_product_coupon(product_id: str, request: Request, user: dict | None = Depends(current_user)):
    product = await db.affiliate_products.find_one({"id": product_id, "is_active": True})
    if not product or not product.get("coupon_code"):
        raise HTTPException(404, "No coupon is currently available")
    event = await _log_product_event(product, "coupon_copy", user, request)
    return {"coupon_code": product["coupon_code"], "event_id": event["id"]}


@public.post("/offers/products/{product_id}/redeem")
async def redeem_product_voucher(product_id: str, body: dict, request: Request, user: dict = Depends(require_user)):
    product = await db.affiliate_products.find_one({"id": product_id, "is_active": True})
    if not product or not product.get("coupon_code"):
        raise HTTPException(404, "A voucher is not available for this item")
    required = max(0, int(product.get("voucher_coins_required", 0)))
    if required < 1:
        raise HTTPException(400, "This coupon does not require KapaCoins")
    try:
        await db.affiliate_product_redemptions.insert_one({"id": _id(), "user_id": str(user["id"]), "product_id": product_id, "partner_id": product.get("partner_id", ""), "coins_spent": required, "created_at": _now()})
    except DuplicateKeyError as exc:
        raise HTTPException(409, "This product voucher was already redeemed by this account") from exc
    from routers.coins import _spend
    try:
        await _spend(str(user["id"]), required, f"Voucher unlock: {product['title']}", "affiliate_voucher", f"affiliate-voucher:{user['id']}:{product_id}", product.get("partner_id", ""))
    except HTTPException:
        await db.affiliate_product_redemptions.delete_one({"user_id": str(user["id"]), "product_id": product_id})
        raise
    await _log_product_event(product, "coupon_copy", user, request, "wallet-voucher")
    return {"coupon_code": product["coupon_code"], "coins_spent": required, "tracking_url": f"/api/offers/go/{product_id}?source_page=wallet-voucher"}


@partner.get("/catalog")
async def partner_catalog(user: dict = Depends(_require_partner)):
    brands = await db.affiliate_brands.find({"partner_id": str(user["partner_id"])}, {"_id": 0}).sort("created_at", -1).to_list(100)
    products = await db.affiliate_products.find({"partner_id": str(user["partner_id"])}, {"_id": 0}).sort("updated_at", -1).limit(1000).to_list(1000)
    return {"brands": brands, "products": products}


@partner.post("/catalog/sync-url")
async def partner_sync_catalog(body: dict, user: dict = Depends(_require_partner)):
    brand_id = str(body.get("brand_id", ""))
    if brand_id:
        brand = await _brand_from_partner(user, brand_id)
    else:
        name = str(body.get("brand_name") or user.get("name") or "Partner Store").strip()[:160]
        url = await _normalized_https_url(str(body.get("store_url", "")))
        slug_base = "".join(char.lower() if char.isalnum() else "-" for char in name).strip("-")[:70] or "partner-store"
        slug = slug_base if not await db.affiliate_brands.find_one({"slug": slug_base}) else f"{slug_base}-{str(user['partner_id'])[:6]}"
        brand = {"id": _id(), "partner_id": str(user["partner_id"]), "brand_name": name, "slug": slug, "store_url": url, "vertical": str(body.get("vertical", "Educator")), "commission_type": "percent", "commission_value": float(body.get("commission_value", 10)), "platform_fee_pct": 20, "coin_reward_share": 100, "is_active": True, "sync_interval": str(body.get("sync_interval", "manual")), "sync_status": "never_synced", "created_at": _now(), "updated_at": _now()}
        if brand["sync_interval"] not in SYNC_INTERVALS:
            raise HTTPException(422, "Choose manual, 6h or 24h auto-sync")
        await db.affiliate_brands.insert_one(brand)
    interval = str(body.get("sync_interval", brand.get("sync_interval", "manual")))
    if interval not in SYNC_INTERVALS:
        raise HTTPException(422, "Choose manual, 6h or 24h auto-sync")
    await db.affiliate_brands.update_one({"id": brand["id"]}, {"$set": {"sync_interval": interval}})
    rows = body.get("products") if isinstance(body.get("products"), list) else None
    product_urls = body.get("product_urls") if isinstance(body.get("product_urls"), list) else None
    try:
        return {"brand": {"id": brand["id"], "brand_name": brand["brand_name"], "slug": brand["slug"]}, **await _sync_brand(brand, str(body.get("store_url") or brand.get("store_url") or ""), rows, product_urls)}
    except (httpx.HTTPError, ValueError) as exc:
        await db.affiliate_brands.update_one({"id": brand["id"]}, {"$set": {"sync_status": "error", "sync_error": str(exc)[:300]}})
        raise HTTPException(502, "Store metadata could not be fetched") from exc


@partner.put("/catalog/products/{product_id}")
async def partner_update_product(product_id: str, body: dict, user: dict = Depends(_require_partner)):
    allowed = {"title", "description", "price_inr", "mrp_inr", "category", "subcategory", "coupon_code", "voucher_coins_required", "is_featured", "is_active", "coin_reward_share"}
    product = await db.affiliate_products.find_one({"id": product_id, "partner_id": str(user["partner_id"])})
    if not product:
        raise HTTPException(404, "Partner product not found")
    updates = {key: value for key, value in body.items() if key in allowed}
    if "price_inr" in updates and float(updates["price_inr"]) < 0 or "mrp_inr" in updates and float(updates["mrp_inr"]) < 0:
        raise HTTPException(422, "Prices must be zero or positive")
    if "coin_reward_share" in updates:
        updates["coin_reward_share"] = max(0, min(100, float(updates["coin_reward_share"])))
    if "price_inr" in updates or "mrp_inr" in updates:
        sale = float(updates.get("price_inr", product.get("price_inr", 0)))
        mrp = float(updates.get("mrp_inr", product.get("mrp_inr", sale)))
        updates["discount_pct"] = round(max(0, (mrp-sale)/mrp*100), 1) if mrp else 0
    updates["updated_at"] = _now()
    await db.affiliate_products.update_one({"id": product_id}, {"$set": updates})
    return _public_doc(await db.affiliate_products.find_one({"id": product_id}))


@partner.delete("/catalog/products/{product_id}")
async def partner_delete_product(product_id: str, user: dict = Depends(_require_partner)):
    result = await db.affiliate_products.update_one({"id": product_id, "partner_id": str(user["partner_id"])}, {"$set": {"is_active": False, "updated_at": _now()}})
    if not result.matched_count:
        raise HTTPException(404, "Partner product not found")
    return {"ok": True}


@partner.get("/commerce/analytics")
async def partner_commerce_analytics(days: int = 0, user: dict = Depends(_require_partner)):
    pid = str(user["partner_id"])
    since = _now() - timedelta(days=days) if days else None
    query = {"partner_id": pid}
    if since:
        query["timestamp"] = {"$gte": since}
    events = await db.offer_click_logs.find(query, {"_id": 0}).sort("timestamp", -1).to_list(20000)
    conversions = await db.affiliate_conversions.find({"partner_id": pid, "status": "approved", **({"created_at": {"$gte": since}} if since else {})}, {"_id": 0}).to_list(10000)
    products = await db.affiliate_products.find({"partner_id": pid}, {"_id": 0}).to_list(2000)
    brand_ids = {item["id"] for item in await db.affiliate_brands.find({"partner_id": pid}, {"id": 1}).to_list(100)}
    payout_requests = await db.partner_payout_requests.find({"partner_id": pid}, {"_id": 0}).sort("created_at", -1).to_list(200)
    days_map = {}
    source_counts: dict[str, int] = {}
    device_counts: dict[str, int] = {}
    location_counts: dict[str, int] = {}
    for event in events:
        timestamp = event.get("timestamp")
        day = timestamp.date().isoformat() if isinstance(timestamp, datetime) else "unknown"
        days_map.setdefault(day, {"date": day, "views": 0, "clicks": 0, "coupon_copies": 0, "conversions": 0})
        if event.get("event") in {"view", "click", "coupon_copy"}:
            days_map[day][{"view":"views", "click":"clicks", "coupon_copy":"coupon_copies"}[event["event"]]] += 1
        source = str(event.get("source_page") or "Direct / unknown").split("?", 1)[0][:80]
        device = str(event.get("device") or "unknown")
        location = " · ".join(part for part in (event.get("city"), event.get("state")) if part) or "Location not provided"
        source_counts[source] = source_counts.get(source, 0) + (1 if event.get("event") == "click" else 0)
        device_counts[device] = device_counts.get(device, 0) + 1
        location_counts[location] = location_counts.get(location, 0) + 1
    for conversion in conversions:
        timestamp = conversion.get("created_at")
        day = timestamp.date().isoformat() if isinstance(timestamp, datetime) else "unknown"
        days_map.setdefault(day, {"date": day, "views": 0, "clicks": 0, "coupon_copies": 0, "conversions": 0})
        days_map[day]["conversions"] += 1
    gross = sum(float(row.get("gross_commission_inr", 0)) for row in conversions)
    platform = sum(float(row.get("platform_commission_inr", 0)) for row in conversions)
    product_stats = []
    for product in products:
        rows = [row for row in events if row.get("product_id") == product["id"]]
        conv = [row for row in conversions if row.get("product_id") == product["id"]]
        product_stats.append({"id": product["id"], "title": product.get("title", "Offer"), "brand_name": product.get("brand_name", ""), "views": sum(row.get("event")=="view" for row in rows), "clicks": sum(row.get("event")=="click" for row in rows), "coupon_copies": sum(row.get("event")=="coupon_copy" for row in rows), "conversions": len(conv), "gmv_inr": round(sum(float(row.get("order_amount_inr",0)) for row in conv),2), "commission_inr": round(sum(float(row.get("gross_commission_inr",0)) for row in conv),2)})
    return {"kpis": {"total_store_views": sum(row.get("event")=="view" for row in events), "verified_referral_clicks": sum(row.get("event")=="click" for row in events), "coupon_codes_copied": sum(row.get("event")=="coupon_copy" for row in events), "completed_conversions": len(conversions), "gross_revenue_inr": round(sum(float(row.get("order_amount_inr",0)) for row in conversions),2), "commission_owed_inr": round(platform,2), "net_partner_earnings_inr": round(gross-platform,2)}, "daily": sorted(days_map.values(), key=lambda row: row["date"]), "sources": [{"source": key, "clicks": value} for key, value in sorted(source_counts.items(), key=lambda item: -item[1])], "devices": [{"device": key, "traffic": value} for key, value in sorted(device_counts.items(), key=lambda item: -item[1])], "locations": [{"location": key, "traffic": value} for key, value in sorted(location_counts.items(), key=lambda item: -item[1])], "products": sorted(product_stats, key=lambda row: (-row["clicks"], row["title"])), "payouts": payout_requests, "brand_count": len(brand_ids)}


@partner.get("/commerce/products/{product_id}/events")
async def partner_product_events(product_id: str, limit: int = 100, user: dict = Depends(_require_partner)):
    product = await db.affiliate_products.find_one({"id": product_id, "partner_id": str(user["partner_id"])})
    if not product:
        raise HTTPException(404, "Partner product not found")
    rows = await db.offer_click_logs.find({"product_id": product_id, "partner_id": str(user["partner_id"])}, {"_id": 0, "user_id": 0}).sort("timestamp", -1).limit(min(500, max(1, limit))).to_list(500)
    return {"product": {"id": product_id, "title": product.get("title", "")}, "events": rows}


@partner.post("/commerce/conversions")
async def partner_report_conversion(body: dict, user: dict = Depends(_require_partner)):
    click_id = str(body.get("click_id", "")).strip()
    click = await db.offer_click_logs.find_one({"click_id": click_id, "partner_id": str(user["partner_id"]), "event": "click"})
    if not click:
        raise HTTPException(404, "A verified referral click for this partner was not found")
    order_ref = str(body.get("order_ref", "")).strip()[:160]
    if len(order_ref) < 3:
        raise HTTPException(422, "Order reference is required")
    amount = float(body.get("order_amount_inr", 0))
    if amount < 0 or amount > 100000000:
        raise HTTPException(422, "Order amount is invalid")
    doc = {"id": _id(), "order_ref": order_ref, "click_id": click_id, "product_id": click["product_id"], "brand_id": click["brand_id"], "partner_id": click["partner_id"], "user_id": click.get("user_id", ""), "order_amount_inr": amount, "status": "pending", "reported_by": str(user["id"]), "created_at": _now()}
    try:
        await db.affiliate_conversions.insert_one(doc)
    except DuplicateKeyError as exc:
        raise HTTPException(409, "That order reference was already reported") from exc
    return {"conversion_id": doc["id"], "status": "pending_admin_verification"}


@partner.post("/commerce/payouts/request")
async def partner_request_payout(body: dict, user: dict = Depends(_require_partner)):
    pid = str(user["partner_id"])
    paid = await db.partner_payout_requests.aggregate([{"$match": {"partner_id": pid, "status": {"$in": ["pending", "approved", "paid"]}}}, {"$group": {"_id": None, "total": {"$sum": "$amount_inr"}}}]).to_list(1)
    analytics = await partner_commerce_analytics(0, user)
    available = max(0, analytics["kpis"]["net_partner_earnings_inr"] - float((paid[0] if paid else {}).get("total", 0)))
    amount = float(body.get("amount_inr", 0))
    if amount <= 0 or amount > available:
        raise HTTPException(422, f"Payout must be positive and no more than ₹{available:.2f}")
    record = {"id": _id(), "partner_id": pid, "email": user.get("email", ""), "amount_inr": round(amount, 2), "status": "pending", "created_at": _now()}
    await db.partner_payout_requests.insert_one(record)
    return {"payout": _public_doc(record)}


@admin.get("/brands")
async def admin_brands(_admin: dict = Depends(_require_super_admin)):
    return await db.affiliate_brands.find({}, {"_id": 0}).sort("created_at", -1).to_list(2000)


@admin.post("/brands/sync-catalog")
async def admin_sync_catalog(body: dict, _admin: dict = Depends(_require_super_admin)):
    brand_id = str(body.get("brand_id", ""))
    brand = await db.affiliate_brands.find_one({"id": brand_id}) if brand_id else None
    if not brand:
        name = str(body.get("brand_name", "")).strip()
        store_url = await _normalized_https_url(str(body.get("store_url", body.get("website_url", ""))))
        if len(name) < 2:
            raise HTTPException(422, "Brand name is required")
        slug_base = "".join(char.lower() if char.isalnum() else "-" for char in name).strip("-")[:70] or "brand"
        slug = slug_base if not await db.affiliate_brands.find_one({"slug": slug_base}) else f"{slug_base}-{_id()[:6]}"
        interval = str(body.get("sync_interval", "manual"))
        if interval not in SYNC_INTERVALS:
            raise HTTPException(422, "Auto-sync interval must be manual, 6h or 24h")
        brand = {"id": _id(), "partner_id": "", "brand_name": name[:160], "slug": slug, "store_url": store_url, "vertical": str(body.get("vertical", "D2C / Lifestyle")), "commission_type": str(body.get("commission_type", "percent")), "commission_value": float(body.get("commission_value", 10)), "platform_fee_pct": float(body.get("platform_fee_pct", 20)), "coin_reward_share": max(0, min(100, float(body.get("coin_reward_share", 100)))), "is_active": True, "sync_interval": interval, "sync_status": "never_synced", "created_at": _now(), "updated_at": _now()}
        await db.affiliate_brands.insert_one(brand)
    result = await _sync_brand(brand, body.get("store_url"), body.get("products") if isinstance(body.get("products"), list) else None, body.get("product_urls") if isinstance(body.get("product_urls"), list) else None)
    return {"brand": {"id": brand["id"], "brand_name": brand["brand_name"], "slug": brand["slug"]}, **result}


@admin.put("/brands/{brand_id}")
async def admin_update_brand(brand_id: str, body: dict, _admin: dict = Depends(_require_super_admin)):
    allowed = {"brand_name", "vertical", "commission_type", "commission_value", "platform_fee_pct", "coin_reward_share", "is_active", "sync_interval", "payout_details"}
    updates = {key: value for key, value in body.items() if key in allowed}
    if updates.get("sync_interval") not in {None, *SYNC_INTERVALS.keys()}:
        raise HTTPException(422, "Invalid sync interval")
    for key in ("commission_value", "platform_fee_pct", "coin_reward_share"):
        if key in updates:
            updates[key] = max(0, min(100000 if key == "commission_value" else 100, float(updates[key])))
    updates["updated_at"] = _now()
    result = await db.affiliate_brands.update_one({"id": brand_id}, {"$set": updates})
    if not result.matched_count:
        raise HTTPException(404, "Brand not found")
    return _public_doc(await db.affiliate_brands.find_one({"id": brand_id}))


@admin.post("/brands/{brand_id}/sync")
async def admin_resync_brand(brand_id: str, _admin: dict = Depends(_require_super_admin)):
    brand = await db.affiliate_brands.find_one({"id": brand_id})
    if not brand:
        raise HTTPException(404, "Brand not found")
    return await _sync_brand(brand)


@admin.delete("/brands/{brand_id}")
async def admin_delete_brand(brand_id: str, _admin: dict = Depends(_require_super_admin)):
    await db.affiliate_brands.update_one({"id": brand_id}, {"$set": {"is_active": False, "updated_at": _now()}})
    await db.affiliate_products.update_many({"brand_id": brand_id}, {"$set": {"is_active": False, "updated_at": _now()}})
    return {"ok": True}


@admin.get("/affiliate-products")
async def admin_products(brand_id: str = "", _admin: dict = Depends(_require_super_admin)):
    query = {"brand_id": brand_id} if brand_id else {}
    return await db.affiliate_products.find(query, {"_id": 0}).sort("updated_at", -1).limit(5000).to_list(5000)


@admin.put("/affiliate-products/{product_id}")
async def admin_update_product(product_id: str, body: dict, _admin: dict = Depends(_require_super_admin)):
    allowed = {"title", "description", "price_inr", "mrp_inr", "category", "subcategory", "coupon_code", "voucher_coins_required", "is_featured", "is_active", "coin_reward_share"}
    updates = {key: value for key, value in body.items() if key in allowed}
    if "coin_reward_share" in updates:
        updates["coin_reward_share"] = max(0, min(100, float(updates["coin_reward_share"])))
    if "price_inr" in updates or "mrp_inr" in updates:
        product = await db.affiliate_products.find_one({"id": product_id})
        if not product:
            raise HTTPException(404, "Product not found")
        sale = float(updates.get("price_inr", product.get("price_inr", 0)))
        mrp = float(updates.get("mrp_inr", product.get("mrp_inr", sale)))
        updates["discount_pct"] = round(max(0, (mrp-sale)/mrp*100), 1) if mrp else 0
    updates["updated_at"] = _now()
    result = await db.affiliate_products.update_one({"id": product_id}, {"$set": updates})
    if not result.matched_count:
        raise HTTPException(404, "Product not found")
    return _public_doc(await db.affiliate_products.find_one({"id": product_id}))


@admin.delete("/affiliate-products/{product_id}")
async def admin_delete_product(product_id: str, _admin: dict = Depends(_require_super_admin)):
    await db.affiliate_products.update_one({"id": product_id}, {"$set": {"is_active": False, "updated_at": _now()}})
    return {"ok": True}


@admin.get("/affiliate-products/{product_id}/clicks")
async def admin_product_clicks(product_id: str, limit: int = 200, _admin: dict = Depends(_require_super_admin)):
    rows = await db.offer_click_logs.find({"product_id": product_id}, {"_id": 0, "user_id": 0}).sort("timestamp", -1).limit(min(500, max(1, limit))).to_list(500)
    return rows


@admin.get("/commerce/conversions")
async def admin_conversions(status: str = "pending", _admin: dict = Depends(_require_super_admin)):
    query = {} if status == "all" else {"status": status}
    return await db.affiliate_conversions.find(query, {"_id": 0}).sort("created_at", -1).limit(2000).to_list(2000)


@admin.put("/commerce/conversions/{conversion_id}")
async def admin_review_conversion(conversion_id: str, body: dict, _admin: dict = Depends(_require_super_admin)):
    conversion = await db.affiliate_conversions.find_one({"id": conversion_id, "status": "pending"})
    if not conversion:
        raise HTTPException(404, "Pending conversion was not found")
    status = str(body.get("status", ""))
    if status not in {"approved", "rejected"}:
        raise HTTPException(422, "Conversion status must be approved or rejected")
    commission = 0.0
    platform = 0.0
    if status == "approved":
        brand = await db.affiliate_brands.find_one({"id": conversion["brand_id"]}) or {}
        value = float(brand.get("commission_value", 0))
        commission = conversion["order_amount_inr"] * value / 100 if brand.get("commission_type") == "percent" else value
        platform = commission * float(brand.get("platform_fee_pct", 20)) / 100
    await db.affiliate_conversions.update_one({"id": conversion_id, "status": "pending"}, {"$set": {"status": status, "gross_commission_inr": round(commission, 2), "platform_commission_inr": round(platform, 2), "reviewed_at": _now()}})
    if status == "approved" and conversion.get("user_id"):
        from routers.coins import DEFAULT_RULES, _award
        settings = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "coin_economy": 1}) or {}
        rules = {**DEFAULT_RULES, **(settings.get("coin_economy") or {})}
        award = round(float(rules.get("referral_conversion_coins", 10)) * float(brand.get("coin_reward_share", 100)) / 100)
        if award:
            await _award(conversion["user_id"], award, f"Verified {brand.get('brand_name', 'partner')} order", "referral_conversion", f"affiliate-conversion:{conversion_id}", conversion.get("partner_id", ""))
    return {"ok": True, "status": status, "gross_commission_inr": round(commission, 2), "platform_commission_inr": round(platform, 2)}


@admin.get("/commerce/analytics")
async def admin_commerce_analytics(days: int = 0, _admin: dict = Depends(_require_super_admin)):
    since = _now() - timedelta(days=days) if days else None
    click_query = {"timestamp": {"$gte": since}} if since else {}
    clicks = await db.offer_click_logs.find(click_query, {"_id": 0}).to_list(100000)
    traffic_sources: dict[str, int] = {}
    devices: dict[str, int] = {}
    locations: dict[str, int] = {}
    for event in clicks:
        source = str(event.get("source_page") or "Direct / unknown").split("?", 1)[0][:80]
        device = str(event.get("device") or "unknown")
        location = " · ".join(part for part in (event.get("city"), event.get("state")) if part) or "Location not provided"
        if event.get("event") == "click":
            traffic_sources[source] = traffic_sources.get(source, 0) + 1
        devices[device] = devices.get(device, 0) + 1
        locations[location] = locations.get(location, 0) + 1
    conv_query = {"status": "approved", **({"created_at": {"$gte": since}} if since else {})}
    conversions = await db.affiliate_conversions.find(conv_query, {"_id": 0}).to_list(50000)
    brands = await db.affiliate_brands.find({}, {"_id": 0}).to_list(5000)
    by_id = {brand["id"]: brand for brand in brands}
    stats = []
    for brand in brands:
        brand_clicks = [row for row in clicks if row.get("brand_id") == brand["id"]]
        brand_conversions = [row for row in conversions if row.get("brand_id") == brand["id"]]
        stats.append({"brand_id": brand["id"], "brand_name": brand.get("brand_name", ""), "slug": brand.get("slug", ""), "clicks": sum(row.get("event")=="click" for row in brand_clicks), "views": sum(row.get("event")=="view" for row in brand_clicks), "coupon_copies": sum(row.get("event")=="coupon_copy" for row in brand_clicks), "conversions": len(brand_conversions), "gmv_inr": round(sum(float(row.get("order_amount_inr",0)) for row in brand_conversions),2), "platform_commission_inr": round(sum(float(row.get("platform_commission_inr",0)) for row in brand_conversions),2), "coins_redeemed": sum(abs(int(row.get("delta",0))) for row in await db.coin_ledger.find({"partner_id": str(brand.get("partner_id", "")), "delta": {"$lt": 0}}, {"delta": 1}).to_list(10000)), "settled_inr": float(brand.get("settled_commission_inr",0)), "settlement_status": brand.get("settlement_status", "unsettled")})
    pending = await db.affiliate_conversions.find({"status": "pending"}, {"_id": 0}).sort("created_at", -1).limit(1000).to_list(1000)
    payouts = await db.partner_payout_requests.find({"status": "pending"}, {"_id": 0}).sort("created_at", -1).limit(1000).to_list(1000)
    return {"brands": sorted(stats, key=lambda row: (-row["clicks"], row["brand_name"])), "pending_conversions": pending, "pending_payouts": payouts, "traffic_sources": [{"source": key, "clicks": value} for key, value in sorted(traffic_sources.items(), key=lambda item: -item[1])], "devices": [{"device": key, "traffic": value} for key, value in sorted(devices.items(), key=lambda item: -item[1])], "locations": [{"location": key, "traffic": value} for key, value in sorted(locations.items(), key=lambda item: -item[1])], "totals": {"clicks": sum(row.get("event")=="click" for row in clicks), "views": sum(row.get("event")=="view" for row in clicks), "coupon_copies": sum(row.get("event")=="coupon_copy" for row in clicks), "conversions": len(conversions), "gmv_inr": round(sum(float(row.get("order_amount_inr",0)) for row in conversions),2), "platform_commission_inr": round(sum(float(row.get("platform_commission_inr",0)) for row in conversions),2)}}


@admin.put("/commerce/brands/{brand_id}/settlement")
async def admin_settle_brand(brand_id: str, body: dict, _admin: dict = Depends(_require_super_admin)):
    amount = max(0, float(body.get("settled_inr", 0)))
    status = "settled" if body.get("settled") else "unsettled"
    result = await db.affiliate_brands.update_one({"id": brand_id}, {"$set": {"settled_commission_inr": amount, "settlement_status": status, "settled_at": _now() if status == "settled" else None, "updated_at": _now()}})
    if not result.matched_count:
        raise HTTPException(404, "Brand not found")
    return {"ok": True, "settlement_status": status, "settled_inr": amount}


@admin.put("/commerce/payouts/{payout_id}")
async def admin_review_payout(payout_id: str, body: dict, _admin: dict = Depends(_require_super_admin)):
    status = str(body.get("status", ""))
    if status not in {"approved", "paid", "rejected"}:
        raise HTTPException(422, "Payout status must be approved, paid or rejected")
    result = await db.partner_payout_requests.update_one({"id": payout_id, "status": {"$in": ["pending", "approved"]}}, {"$set": {"status": status, "reviewed_at": _now()}})
    if not result.matched_count:
        raise HTTPException(404, "Pending payout request not found")
    return {"ok": True, "status": status}
