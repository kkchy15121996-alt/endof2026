import asyncio
import importlib
import inspect
import logging
import time
from collections import deque
from contextlib import asynccontextmanager
from fastapi import FastAPI, APIRouter, Depends, Request, HTTPException, UploadFile, File, Form
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse, Response
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from pymongo.errors import DuplicateKeyError, PyMongoError
import os
from pathlib import Path
from pydantic import BaseModel, Field
from typing import List, Any
import uuid
from datetime import datetime, timezone, timedelta
from urllib.parse import urlparse, parse_qs, quote, quote_plus, unquote
import json
import csv
import io
import urllib.request
import hashlib
import hmac
import ipaddress
import socket
import re
import xml.etree.ElementTree as ET
import html
from html.parser import HTMLParser
from urllib.parse import urljoin
import httpx
import re
from print_catalog import clone_print_catalog


logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)
logger = logging.getLogger(__name__)

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')
KEEP_ALIVE_INTERVAL_SECONDS = 540
KEEP_ALIVE_LOG_LIMIT = 20
_KEEP_ALIVE_LOGS: deque[dict] = deque(maxlen=KEEP_ALIVE_LOG_LIMIT)
_SERVER_STARTED_AT = datetime.now(timezone.utc)
_SERVER_STARTED_MONOTONIC = time.monotonic()


def _public_backend_health_url() -> str:
    base_url = os.getenv("PUBLIC_BACKEND_URL", "https://endof2026.onrender.com").strip().rstrip("/")
    if base_url.endswith("/api/health"):
        return base_url
    if base_url.endswith("/api"):
        return f"{base_url}/health"
    return f"{base_url}/api/health"


def _record_keep_alive(status: str, latency_ms: float, source: str = "self-ping") -> dict:
    entry = {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "latency_ms": round(latency_ms, 2),
        "status": status,
        "source": source,
    }
    _KEEP_ALIVE_LOGS.append(entry)
    logger.info(
        "Backend keep-alive timestamp=%s latency_ms=%s status=%s source=%s",
        entry["timestamp"],
        entry["latency_ms"],
        status,
        source,
    )
    return entry


async def keep_server_awake_loop() -> None:
    while True:
        await asyncio.sleep(KEEP_ALIVE_INTERVAL_SECONDS)
        started = time.perf_counter()
        status = "ok"
        try:
            async with httpx.AsyncClient(timeout=10, follow_redirects=False) as client:
                response = await client.get(_public_backend_health_url())
            if not response.is_success:
                status = f"http_{response.status_code}"
        except httpx.HTTPError as exc:
            status = "error"
            logger.warning("Backend keep-alive request failed: %s", type(exc).__name__)
        _record_keep_alive(status, (time.perf_counter() - started) * 1000)

# MongoDB connection
from lib.db import client, db, ensure_indexes
from lib.tenant import content_scope, tenant_id_for_host
from lib.auth import require_user as _require_user


async def _run_startup_action(action):
    try:
        result = action()
        if inspect.isawaitable(result):
            await result
    except Exception as exc:
        logger.exception("Startup warning: %s", exc)


async def _run_startup_function(module_name, function_name, *args):
    try:
        module = importlib.import_module(module_name)
        function = getattr(module, function_name)
        result = function(*args)
        if inspect.isawaitable(result):
            await result
    except Exception as exc:
        logger.exception("Startup warning: %s", exc)


async def _run_background_task(awaitable):
    try:
        await awaitable
    except asyncio.CancelledError:
        raise
    except Exception as exc:
        logger.exception("Startup warning: %s", exc)


def _start_background_task(app, task_name, awaitable):
    guarded_awaitable = _run_background_task(awaitable)
    try:
        task = asyncio.create_task(guarded_awaitable, name=task_name)
    except Exception as exc:
        guarded_awaitable.close()
        if inspect.iscoroutine(awaitable):
            awaitable.close()
        logger.exception("Startup warning: %s", exc)
        return None
    app.state.startup_tasks.append(task)
    return task


async def _sarkari_sync_loop(db, runner):
    while True:
        await asyncio.sleep(120)
        try:
            await runner(db)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.exception("Startup warning: %s", exc)


async def _sarkari_result_sync_loop():
    from routers.sarkari_result import refresh_sarkari_result

    while True:
        try:
            await refresh_sarkari_result()
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.exception("Startup warning: %s", exc)
        await asyncio.sleep(60)


async def _official_alert_sync_loop():
    while True:
        try:
            await sync_official_alerts()
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.exception("Official alert sync warning: %s", exc)
        await asyncio.sleep(300)


# Startup runs before the yield, shutdown after it. Add your own setup/teardown here.
@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.startup_tasks = []
    app.state.index_task = _start_background_task(
        app, "database indexes", ensure_indexes()
    )
    await _run_startup_function("routers.notifications", "ensure_defaults")
    await _run_startup_function("routers.coins", "ensure_defaults")
    await _run_startup_function("routers.commerce", "ensure_defaults")
    await _run_startup_function("lib.auth", "seed_admin")
    await _run_startup_function("lib.orders", "seed_store_samples")
    await _run_startup_function("exam_rules", "ensure_exam_rule_catalog")
    await _run_startup_action(_auto_seed_all)
    await _run_startup_action(_migrate_legacy_reel_video_urls)
    await _run_startup_action(_seed_reels)

    async def start_notification_sync():
        from lib.notif import sync_loop

        app.state.sync_task = _start_background_task(
            app, "notification sync", sync_loop()
        )

    await _run_startup_action(start_notification_sync)
    app.state.sarkari_result_sync_task = _start_background_task(
        app, "SarkariResult sync", _sarkari_result_sync_loop()
    )
    app.state.official_alert_sync_task = _start_background_task(
        app, "official alert sync", _official_alert_sync_loop()
    )

    async def start_sarkari_sync():
        from sarkari_sync import run_sarkari_sync

        await _run_startup_action(lambda: run_sarkari_sync(db))
        app.state.sarkari_sync_task = _start_background_task(
            app, "Sarkari sync", _sarkari_sync_loop(db, run_sarkari_sync)
        )

    await _run_startup_action(start_sarkari_sync)
    app.state.guardian_sync_task = _start_background_task(
        app, "Guardian sync", _guardian_sync_loop()
    )
    async def start_affiliate_catalog_sync():
        from routers.commerce import sync_loop
        app.state.affiliate_catalog_sync_task = _start_background_task(app, "affiliate catalog auto-sync", sync_loop())
    await _run_startup_action(start_affiliate_catalog_sync)
    app.state.keep_alive_task = _start_background_task(
        app, "server keep-alive", keep_server_awake_loop()
    )
    yield
    for task in app.state.startup_tasks:
        if not task.done():
            task.cancel()
    await asyncio.gather(*app.state.startup_tasks, return_exceptions=True)
    try:
        client.close()
    except Exception as exc:
        logger.exception("Startup warning: %s", exc)


# Create the main app without a prefix
app = FastAPI(lifespan=lifespan)


async def database_error_handler(_request: Request, exc: PyMongoError) -> JSONResponse:
    logger.error("Database operation failed (%s)", type(exc).__name__)
    return JSONResponse(
        status_code=503,
        content={"detail": "Database temporarily unavailable. Please try again shortly."},
    )


app.add_exception_handler(PyMongoError, database_error_handler)


class UnhandledErrorResponseMiddleware:
    def __init__(self, downstream):
        self.downstream = downstream

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.downstream(scope, receive, send)
            return
        response_started = False

        async def track_response_start(message):
            nonlocal response_started
            if message["type"] == "http.response.start":
                response_started = True
            await send(message)

        try:
            await self.downstream(scope, receive, track_response_start)
        except Exception as exc:
            if response_started:
                raise
            logger.exception("Unhandled backend request error")
            from starlette.responses import JSONResponse

            response = JSONResponse(
                {"detail": "Internal server error", "error_type": type(exc).__name__},
                status_code=500,
            )
            await response(scope, receive, send)


def install_api_cors_middleware(application: FastAPI) -> None:
    application.add_middleware(UnhandledErrorResponseMiddleware)
    application.add_middleware(
        CORSMiddleware,
        allow_credentials=True,
        allow_origins=[
            origin.strip()
            for origin in [
                "https://kaapanation.in",
                "https://www.kaapanation.in",
                "https://www.kapanation.in",
                "https://kapaglobal.in",
                "https://www.kapaglobal.in",
                "http://localhost:3000",
                "http://localhost:3001",
                "http://localhost:4173",
                "http://127.0.0.1:3000",
                "http://127.0.0.1:3001",
                "http://127.0.0.1:4173",
                *os.environ.get("CORS_ORIGINS", "").split(","),
            ]
            if origin.strip() and origin.strip() != "*"
        ],
        allow_origin_regex=r"^https://[a-zA-Z0-9-]+\.vercel\.app$",
        allow_methods=["*"],
        allow_headers=["*"],
    )


@app.middleware("http")
async def disable_dynamic_api_get_caching(request: Request, call_next):
    response = await call_next(request)
    is_live_import = request.method == "POST" and request.url.path.endswith("/reels/import-youtube")
    if (request.method == "GET" and request.url.path.startswith("/api/")) or is_live_import:
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
        response.headers["Pragma"] = "no-cache"
        response.headers["Expires"] = "0"
    return response


@app.get("/api/health")
async def api_health():
    try:
        await db.command("ping")
    except PyMongoError as exc:
        logger.error("Database health check failed (%s)", type(exc).__name__)
        return JSONResponse(
            status_code=503,
            content={
                "status": "degraded",
                "db_connected": False,
                "db_error": type(exc).__name__,
            },
        )
    return {"status": "ok", "db_connected": True}


def _uptime_snapshot() -> dict:
    uptime_seconds = max(0, int(time.monotonic() - _SERVER_STARTED_MONOTONIC))
    days, remainder = divmod(uptime_seconds, 86400)
    hours, remainder = divmod(remainder, 3600)
    minutes, seconds = divmod(remainder, 60)
    return {
        "uptime_seconds": uptime_seconds,
        "uptime": f"{days}d {hours}h {minutes}m {seconds}s",
        "started_at": _SERVER_STARTED_AT.isoformat(),
    }


async def _require_super_admin(request: Request) -> dict:
    user = await _require_user(request)
    email = str(user.get("email", "")).strip().lower()
    verified = user.get("is_verified") is True and user.get("email_verified") is True
    if email == "kkchy15121996@gmail.com" and verified:
        return user
    raise HTTPException(status_code=403, detail="super admin access only")


@app.get("/api/admin/server-status")
async def get_admin_server_status(_admin: dict = Depends(_require_super_admin)):
    started = time.perf_counter()
    db_connected = True
    try:
        await db.command("ping")
        db_latency_ms = round((time.perf_counter() - started) * 1000, 2)
    except PyMongoError as exc:
        db_connected = False
        db_latency_ms = None
        logger.warning("Admin server status database ping failed: %s", type(exc).__name__)
    return {
        **_uptime_snapshot(),
        "status": "online" if db_connected else "degraded",
        "db_connected": db_connected,
        "db_latency_ms": db_latency_ms,
        "keep_alive_logs": list(reversed(_KEEP_ALIVE_LOGS)),
        "keep_alive_interval_seconds": KEEP_ALIVE_INTERVAL_SECONDS,
    }


@app.post("/api/admin/server-wake-sync")
async def wake_and_sync_server(_admin: dict = Depends(_require_super_admin)):
    started = time.perf_counter()
    try:
        await db.command("ping")
        settings = await db.site_settings.find_one(
            {"key": "main"},
            {"_id": 0, "updated_at": 1},
        )
    except PyMongoError as exc:
        _record_keep_alive("degraded", (time.perf_counter() - started) * 1000, "admin-sync")
        logger.warning("Admin wake-and-sync failed: %s", type(exc).__name__)
        raise HTTPException(status_code=503, detail="Backend or settings database is unavailable") from exc
    latency_ms = (time.perf_counter() - started) * 1000
    _record_keep_alive("ok", latency_ms, "admin-sync")
    return {
        **_uptime_snapshot(),
        "ok": True,
        "status": "online",
        "db_connected": True,
        "db_latency_ms": round(latency_ms, 2),
        "settings_synced": settings is not None,
        "settings_updated_at": settings.get("updated_at") if settings else None,
        "keep_alive_logs": list(reversed(_KEEP_ALIVE_LOGS)),
    }


# --- LOCAL_UPLOAD_FIX_START ---
import uuid as _uuid, shutil as _shutil
from pathlib import Path as _Path
from fastapi import UploadFile as _UploadFile, File as _File, Form as _Form, Depends as _Depends
from fastapi.responses import FileResponse as _FileResponse
from lib.auth import require_admin as _require_admin, current_user as _current_user_optional, require_any_portal_permission as _require_any_portal_permission, require_portal_permission as _require_portal_permission

_UPLOAD_DIR = _Path(__file__).resolve().parent / "uploads"

@app.post("/api/admin/media/upload")
@app.post("/api/admin/upload")
@app.post("/api/upload")
async def _local_upload_handler(file: _UploadFile = _File(...), kind: str = _Form("file"), admin: dict = _Depends(_require_admin)):
    # Enforce the platform's 0 MB server-side binary storage policy. Keep this
    # endpoint for compatibility, but never copy request bytes to disk or Mongo.
    raise HTTPException(422, "Server file uploads are disabled. Use a YouTube ID or an HTTPS image, Drive, or PDF link.")

@app.get("/api/files/{path:path}")
async def _local_file_serve(path: str):
    clean = path.split("/")[-1]
    fpath = _UPLOAD_DIR / clean
    if fpath.exists() and fpath.is_file():
        return _FileResponse(fpath)
    from fastapi import HTTPException
    raise HTTPException(404, "File not found")
# --- LOCAL_UPLOAD_FIX_END ---



# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")


# Define Models
class StatusCheck(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    client_name: str
    timestamp: datetime = Field(default_factory=datetime.utcnow)

class StatusCheckCreate(BaseModel):
    client_name: str


class PublicSiteSettingsUpdate(BaseModel):
    brand_name: str | None = None
    footer_watermark: str | None = None
    tagline: str | None = None
    logo_url: str | None = None
    support_email: str | None = None
    android_apk_url: str | None = None
    play_store_url: str | None = None
    motivational_quotes: list[str] | None = None
    allow_pause_test_default: bool | None = None
    allow_early_submit_default: bool | None = None
    ui_studio: dict | None = None
    news_desk_title: str | None = None
    news_desk_subtitle: str | None = None
    news_desk_hero_image_url: str | None = None
    news_desk_ticker_text: str | None = None
    platform_rpm_inr: float | None = Field(default=None, ge=0, le=10000)
    partner_revenue_share_pct: float | None = Field(default=None, ge=0, le=100)
    coin_economy: dict | None = None
    reel_quiz_config: dict | None = None
    section_guides: dict | None = None
    auth_stage: dict | None = None
    auth_integrations: dict | None = None
    marketplace_affiliates: dict | None = None
    offer_guardrails: dict | None = None
    affiliate_rules: dict | None = None
    affiliate_creator_settings: dict | None = None
    ui_controls: dict | None = None
    theme_presets: dict | None = None
    portal_acl: dict | None = None
    render_deploy_hook_url: str | None = None
    print_publish: dict | None = None
    tax_rules: dict | None = None
    help_settings: dict | None = None
    ecosystem_hubs: dict | None = None
    footer_ecosystem_badges: dict | None = None


PRINT_PUBLISH_DEFAULTS = {
    "categories": [
        {"name": "Books & Study Modules", "tag": "From ₹0.26/pg"},
        {"name": "Notebooks & Custom Copies", "tag": "1-Copy POD"},
        {"name": "Certificates, Marks & ID Cards", "tag": "White-Label"},
        {"name": "Tags, Badges & Coaching Merch", "tag": "Custom Print"},
        {"name": "Instant Tools", "tag": "Live Calculator"},
    ],
    "rates": {
        "A5": {"bw_per_page": 0.26, "colour_per_page": 1.8},
        "B5": {"bw_per_page": 0.3, "colour_per_page": 2.1},
        "A4": {"bw_per_page": 0.38, "colour_per_page": 2.8},
    },
    "gsm_multipliers": {"70": 1, "80": 1.04, "90": 1.08, "100": 1.14, "300": 1.35},
    "binding_cost": {"none": 0, "staple": 8, "perfect": 24, "spiral": 35},
    "lamination_cost": {"none": 0, "cover": 12, "both_sides": 22},
    "quantity_slabs": [
        {"min_qty": 1, "discount_pct": 0},
        {"min_qty": 25, "discount_pct": 5},
        {"min_qty": 100, "discount_pct": 10},
        {"min_qty": 500, "discount_pct": 15},
    ],
    "shipping_base": 60,
    "shipping_per_copy": 4,
    "shipping_rules": [{"label": "Standard India", "pin_prefix": "", "base_fee": 60, "per_copy_fee": 4}],
    "gst_pct": 5,
    "coin_discount_per_coin": 0.25,
    "max_coin_discount_pct": 20,
    "production_whatsapp_number": "",
}


class PrintQuoteIn(BaseModel):
    service_slug: str = Field(default="", max_length=120, pattern=r"^[a-z0-9-]*$")
    size: str = Field(default="A5", pattern=r"^(A5|B5|A4)$")
    pages: int = Field(default=100, ge=1, le=2000)
    quantity: int = Field(default=1, ge=1, le=5000)
    print_mode: str = Field(default="bw", pattern=r"^(bw|colour)$")
    paper_gsm: int = Field(default=70, ge=70, le=300)
    binding: str = Field(default="none", pattern=r"^(none|staple|perfect|spiral)$")
    lamination: str = Field(default="none", pattern=r"^(none|cover|both_sides)$")
    pincode: str = Field(default="", max_length=12)
    coins_to_redeem: int = Field(default=0, ge=0, le=100000)


class EcosystemLeadIn(BaseModel):
    brand: str = Field(pattern=r"^(booksdom|kapamart)$")
    lead_type: str = Field(pattern=r"^(seller|franchise)$")
    name: str = Field(min_length=2, max_length=120)
    phone: str = Field(min_length=8, max_length=24)
    email: str = Field(default="", max_length=254)
    city: str = Field(default="", max_length=100)
    organization: str = Field(default="", max_length=160)
    details: str = Field(default="", max_length=2000)


class EcosystemLeadStatusIn(BaseModel):
    lead_id: str = Field(min_length=1, max_length=80)
    status: str = Field(pattern=r"^(New|Contacted|Approved|Partnered)$")


class JourneyPageIn(BaseModel):
    path: str = Field(min_length=1, max_length=300)
    title: str = Field(default="", max_length=160)
    entered_at: datetime
    dwell_seconds: int = Field(default=0, ge=0, le=7200)
    action_clicked: str = Field(default="", max_length=100)


class JourneyBeaconIn(BaseModel):
    session_id: str = Field(min_length=16, max_length=80, pattern=r"^[A-Za-z0-9_-]+$")
    utm_source: str = Field(default="", max_length=100)
    utm_campaign: str = Field(default="", max_length=120)
    referrer_url: str = Field(default="", max_length=2000)
    device_type: str = Field(pattern=r"^(Mobile|Tablet|Desktop)$")
    page_timeline: list[JourneyPageIn] = Field(min_length=1, max_length=10)


class CrmJourneyUpdateIn(BaseModel):
    pipeline_stage: str | None = Field(default=None, pattern=r"^(New|Contacted|Quote/Demo Sent|KYC/Negotiation|Converted|Closed)$")
    team_assignment: str | None = Field(default=None, max_length=100)
    priority: str | None = Field(default=None, pattern=r"^(Hot|Warm|Normal)$")
    next_follow_up_at: datetime | None = None
    call_note: str | None = Field(default=None, max_length=2000)


class PrintOrderIn(BaseModel):
    quote: PrintQuoteIn
    customer_name: str = Field(min_length=2, max_length=120)
    phone: str = Field(min_length=8, max_length=24)
    institute_name: str = Field(default="", max_length=160)
    cloud_file_url: str = Field(min_length=8, max_length=2000)
    payment_mode: str = Field(default="bulk_invoice", pattern=r"^(razorpay|bulk_invoice)$")


class PrintPaymentVerifyIn(BaseModel):
    razorpay_payment_id: str = Field(min_length=3, max_length=100)
    razorpay_order_id: str = Field(min_length=3, max_length=100)
    razorpay_signature: str = Field(min_length=10, max_length=300)


class TenantCreateIn(BaseModel):
    slug: str = Field(min_length=3, max_length=48, pattern=r"^[a-z0-9-]+$")
    custom_domain: str = ""
    owner_name: str = Field(min_length=2, max_length=120)
    owner_phone: str = ""
    brand_name: str = Field(min_length=2, max_length=120)
    logo_url: str = ""
    primary_color: str = "#4F46E5"
    secondary_color: str = "#059669"
    footer_text: str = ""
    plan_tier: str = "Free Trial"


class TestAnalyticsSubmit(BaseModel):
    answers: dict[str, str]
    time_taken_seconds: int = Field(default=0, ge=0, le=36000)
    question_time_seconds: dict[str, int] = Field(default_factory=dict)
    answer_key_map: dict[str, dict[str, str]] = Field(default_factory=dict)
    client_attempt_id: str = Field(default="", max_length=120)


class ExamSliderIn(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    title: str
    subtitle: str = ""
    image_url: str
    badge_text: str = ""
    target_exam_id: str = ""
    order: int = 0
    is_active: bool = True


class ExamCategoryIn(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    image_url: str = ""
    icon_url: str = ""
    accent_color: str = "#0284C7"
    order: int = 0
    is_active: bool = True


class ExamFolderIn(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    category_id: str
    name: str
    logo_url: str = ""
    banner_url: str = ""
    tagline: str = ""
    order: int = 0
    is_active: bool = True


class TestSubfolderIn(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    exam_id: str
    name: str
    icon_url: str = ""
    order: int = 0


class ExamNodeIn(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    parent_id: str
    name: str
    node_type: str = "folder"
    photo_url: str = ""
    icon_url: str = ""
    banner_url: str = ""
    order: int = 0
    is_active: bool = True


class ExamSettingIn(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    exam_id: str
    exam_name: str
    exam_date: str = ""
    default_cohort_size: int = 1000


class TargetExamItem(BaseModel):
    exam_id: str
    exam_name: str
    exam_date: str = ""
    category_target: str = ""
    target_date: str = ""


class TargetExamsIn(BaseModel):
    target_exams: list[TargetExamItem]


class OfficialSourceIn(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    conducting_body: str
    portal_url: str
    official_domain: str
    is_active: bool = True


class OfficialAlertIn(BaseModel):
    title: str
    conducting_body: str
    alert_type: str
    release_date: str = ""
    apply_start_date: str = ""
    apply_last_date: str = ""
    exam_date: str = ""
    official_notice_url: str
    source_portal_url: str
    matched_category_id: str = ""
    cbt_enabled: bool = True
    allow_early_submit: bool = True
    matched_exam_id: str = ""


class ReelIn(BaseModel):
    title: str
    summary: str
    category: str
    exam_tags: list[str] = []
    media_type: str
    video_url: str
    thumbnail_url: str = ""
    source_name: str = ""
    source_url: str = ""
    teacher_name: str = ""
    teacher_brand: str = ""
    teacher_logo_url: str = ""
    teacher_channel_url: str = ""
    audio_url: str = ""
    audio_title: str = ""
    custom_cta_label: str = ""
    custom_cta_url: str = ""
    status: str = "pending"


class ReelTelemetryIn(BaseModel):
    event_type: str
    session_id: str = ""
    watch_duration_sec: float = Field(default=0, ge=0, le=86400)
    video_duration_sec: float = Field(default=0, ge=0, le=86400)
    progress_pct: float = Field(default=0, ge=0, le=100)
    saved: bool | None = None


class YouTubeReelImportIn(BaseModel):
    source: str
    category: str = "Current Affairs"
    exam_tags: list[str] = Field(default_factory=list)
    teacher_name: str = ""
    teacher_brand: str = ""
    teacher_channel_url: str = ""
    summary: str = ""


class PartnerCreateIn(BaseModel):
    email: str
    password: str
    teacher_name: str
    brand_name: str
    channel_url: str = ""
    trusted_partner: bool = False


class ReelCommentIn(BaseModel):
    text: str


class ReelReplyIn(BaseModel):
    comment_index: int
    text: str


class IngestBase(BaseModel):
    category_id: str
    exam_id: str
    subfolder_id: str
    node_id: str = ""
    title: str
    description: str = ""
    duration_mins: int = 60
    marks_per_q: float = 2.0
    negative: float = 0.66
    cutoffs: dict[str, float] = {}
    source_url: str = ""
    pyq_source: str = ""
    content_provenance: str = "original_practice"
    sectional_timer_enabled: bool = False
    section_durations: dict[str, int] = {}
    sectional_switching_allowed: bool = True
    shuffle_sections: bool = False
    shuffle_questions: bool = False
    shuffle_options: bool = False
    enable_onscreen_calculator: bool = False
    enforce_fullscreen: bool = True


class AiIngest(IngestBase):
    topic: str
    subject: str = "Mixed"
    difficulty: str = "Moderate"
    count: int = 20
    language: str = "both"


class BulkIngest(IngestBase):
    format: str = "json"
    payload: str


class ApiSyncIngest(IngestBase):
    url: str
    auth_header: str = ""


class ApiSyncPush(IngestBase):
    url: str
    auth_header: str = ""
    payload: str


UI_CONTROL_LABELS = {
    "nav_exams": "Exams",
    "nav_exam_alerts": "Exam Notifications",
    "nav_current_affairs": "Current Affairs",
    "nav_reels": "Reels",
    "nav_offers": "Best Deals",
    "nav_print_publish": "Print & Publish",
    "nav_live_demo": "Live Demo",
    "nav_mains_pyq": "Mains PYQ",
    "nav_ai_mentor": "AI Mentor",
    "nav_ai_examiner": "AI Examiner",
    "nav_study_material": "Study Material",
    "nav_partners": "Partners",
    "header_coin_wallet": "Coins",
    "header_theme_wheel": "Appearance Studio",
    "footer_partner_login": "Partner / Vendor Login",
    "footer_brand_pitch": "Partner / Brand Pitch With Us",
    "footer_affiliate": "Affiliate Program (Earn on Instagram & YouTube)",
    "footer_print_partner": "Print & Publish Partner",
    "footer_live_demo": "Live Demo",
    "footer_help_support": "Help & Support",
    "footer_booksdom": "Booksdom",
    "footer_kapamart": "KapaMart",
    "login_demo_button": "1-Click Demo Student Login →",
    "login_google_button": "Continue with Google",
}

DEFAULT_THEME_PRESETS = {
    "default_id": "kapaglobal-original",
    "presets": [
        {"id": "kapaglobal-original", "name": "KapaGlobal Original", "enabled": True, "primary": "#4F46E5", "secondary": "#059669", "accent": "#0284C7", "navbar": "#FFFFFF", "card": "#FFFFFF", "background": "#F8FAFC", "text": "#0F172A", "font": "Plus Jakarta Sans", "heading_font": "Plus Jakarta Sans", "surface_style": "editorial"},
        {"id": "apple-glass", "name": "Apple Glass", "enabled": True, "primary": "#0A84FF", "secondary": "#5AC8FA", "accent": "#30D158", "navbar": "#F8FAFC", "card": "#FFFFFF", "background": "#F3F7FC", "text": "#172033", "font": "Inter", "heading_font": "Inter", "surface_style": "glass"},
        {"id": "notion-paper", "name": "Notion Paper", "enabled": True, "primary": "#37352F", "secondary": "#787774", "accent": "#9B9A97", "navbar": "#FBF9F5", "card": "#FFFFFF", "background": "#FBF9F5", "text": "#292823", "font": "Inter", "heading_font": "Newsreader", "surface_style": "paper"},
        {"id": "linear-midnight", "name": "Linear Midnight", "enabled": True, "primary": "#8B5CF6", "secondary": "#60A5FA", "accent": "#22D3EE", "navbar": "#0B0D12", "card": "#171A21", "background": "#0B0D12", "text": "#ECEEF2", "font": "Space Grotesk", "heading_font": "Space Grotesk", "surface_style": "midnight"},
        {"id": "stripe-indigo", "name": "Stripe Indigo", "enabled": True, "primary": "#635BFF", "secondary": "#00D4FF", "accent": "#7A73FF", "navbar": "#FFFFFF", "card": "#FFFFFF", "background": "#F5F6FF", "text": "#111827", "font": "Inter", "heading_font": "Inter", "surface_style": "elevated"},
        {"id": "duolingo-mint", "name": "Duolingo Mint", "enabled": True, "primary": "#58CC02", "secondary": "#1CB0F6", "accent": "#FFC800", "navbar": "#F7FFF2", "card": "#FFFFFF", "background": "#F3FBEF", "text": "#17251A", "font": "Plus Jakarta Sans", "heading_font": "Plus Jakarta Sans", "surface_style": "mint"},
        {"id": "bloomberg-gold", "name": "Bloomberg Gold", "enabled": True, "primary": "#F59E0B", "secondary": "#D7A512", "accent": "#F5C542", "navbar": "#11100D", "card": "#1F1C16", "background": "#11100D", "text": "#F7F2E7", "font": "Inter", "heading_font": "Space Grotesk", "surface_style": "executive"},
    ],
}

PORTAL_ACL_MODULES = (
    "sync", "folders", "quiz", "analytics", "offers", "storefront",
    "blog", "seller-offers", "payouts", "batches", "affiliate-links",
    "affiliate-analytics", "affiliate-payouts",
)
PORTAL_ACL_ACTIONS = ("can_view", "can_create", "can_edit", "can_delete")


def _portal_acl_role(view: set[str], create: set[str] | None = None, edit: set[str] | None = None) -> dict:
    create = create or set()
    edit = edit or set()
    return {
        module: {
            "can_view": module in view,
            "can_create": module in create,
            "can_edit": module in edit,
            "can_delete": False,
        }
        for module in PORTAL_ACL_MODULES
    }


DEFAULT_PORTAL_ACL = {
    "partner": _portal_acl_role(
        {"sync", "folders", "quiz", "analytics", "offers", "storefront", "blog", "seller-offers", "payouts", "batches"},
        {"sync", "folders", "offers", "seller-offers", "blog", "payouts", "batches"},
        {"sync", "folders", "quiz", "offers", "storefront", "seller-offers", "blog", "batches"},
    ),
    "seller": _portal_acl_role(
        {"analytics", "storefront", "seller-offers", "payouts"},
        {"seller-offers", "payouts"},
        {"seller-offers"},
    ),
    "vendor": _portal_acl_role(
        {"analytics", "offers", "storefront", "payouts"},
        {"offers", "payouts"},
        {"offers", "storefront"},
    ),
    "affiliate": _portal_acl_role(
        {"affiliate-links", "affiliate-analytics", "affiliate-payouts"},
        {"affiliate-links", "affiliate-payouts"},
        {"affiliate-payouts"},
    ),
}

PUBLIC_SITE_SETTINGS_DEFAULTS = {
    "brand_name": "KapaGlobal",
    "footer_watermark": "KAPAGLOBAL",
    "tagline": "",
    "logo_url": "",
    "support_email": "citcbhiwadi@gmail.com",
    "android_apk_url": "/downloads/kapaglobal.apk",
    "play_store_url": "",
    "motivational_quotes": [],
    "allow_pause_test_default": True,
    "allow_early_submit_default": True,
    "ui_studio": {
        "preset": "Apple Alabaster",
        "primary_accent": "#4F46E5",
        "secondary_accent": "#059669",
        "reels_stage_bg": "#020617",
        "reels_pill_bg": "#020617",
        "reels_pill_text": "#FFFFFF",
        "card_border": "#E2E8F0",
        "layout": "Instagram 9:16 Full-Bleed",
        "animation_intensity": "Dynamic Glow",
        "default_ambient_music_url": "",
        "lighting_default": "Day",
    },
    "news_desk_title": "Kapa News Desk",
    "news_desk_subtitle": "Every story that matters — read through the UPSC lens.",
    "news_desk_hero_image_url": "",
    "news_desk_ticker_text": "",
    "platform_rpm_inr": 45.0,
    "partner_revenue_share_pct": 60.0,
    "marketplace_affiliates": {
        "amazon_enabled": False,
        "amazon_associate_tag": "",
        "amazon_default_commission_pct": 0,
        "amazon_coin_cashback": 0,
        "flipkart_enabled": False,
        "flipkart_affiliate_id": "",
        "flipkart_tracking_token": "",
        "flipkart_default_commission_pct": 0,
        "flipkart_coin_cashback": 0,
        "extra_marketplaces": [],
    },
    "offer_guardrails": {
        "min_discount_pct": 10,
        "auto_approve_verified_sellers": False,
        "auto_expire_past_dates": True,
    },
    "affiliate_rules": {"creator_share_pct": 60, "platform_share_pct": 40},
    "affiliate_creator_settings": {
        "explainer_video_url": "",
        "hero_headline": "Share good finds. Earn on verified orders.",
        "default_creator_commission_share_pct": 60,
        "minimum_payout_inr": 500,
    },
    "ecosystem_hubs": {
        "booksdom": {
            "headline": "Books, learning supplies and wholesale buying—made simple.",
            "subheadline": "Shop trusted study essentials or grow your publishing and distribution business.",
            "website_url": "https://booksdom.com/",
            "reels": [
                {"title": "Wholesale unboxing", "youtube_id": "", "caption": "See how bulk orders are prepared."},
                {"title": "School & coaching supply", "youtube_id": "", "caption": "Plan a dependable institutional supply."},
                {"title": "Seller payouts", "youtube_id": "", "caption": "A walkthrough for publishers and sellers."},
            ],
            "products": [
                {"title": "Books & Study Supplies", "category": "Books", "price": 0, "image_url": "", "url": "https://booksdom.com/products", "coin_reward": 0},
                {"title": "Wholesale Cartons", "category": "Wholesale", "price": 0, "image_url": "", "url": "https://booksdom.com/products", "coin_reward": 0},
                {"title": "New Arrivals", "category": "New Arrivals", "price": 0, "image_url": "", "url": "https://booksdom.com/products", "coin_reward": 0},
            ],
        },
        "kapamart": {
            "headline": "Everyday essentials, closer and quicker.",
            "subheadline": "Discover local grocery deals, student packs and neighborhood seller opportunities.",
            "website_url": "https://kapamart.in/",
            "reels": [
                {"title": "Fast local delivery", "youtube_id": "", "caption": "A look at the neighborhood delivery journey."},
                {"title": "Kirana partner onboarding", "youtube_id": "", "caption": "Bring a local store online."},
                {"title": "Dark-store operations", "youtube_id": "", "caption": "Explore picking and dispatch workflows."},
            ],
            "products": [
                {"title": "Grocery & Daily Essentials", "category": "Grocery", "price": 0, "image_url": "", "url": "https://kapamart.in/products", "coin_reward": 0},
                {"title": "Student Hostel Packs", "category": "Student Packs", "price": 0, "image_url": "", "url": "https://kapamart.in/products", "coin_reward": 0},
                {"title": "Local Best Sellers", "category": "Best Sellers", "price": 0, "image_url": "", "url": "https://kapamart.in/products", "coin_reward": 0},
            ],
        },
    },
    "footer_ecosystem_badges": {
        "spotlight_enabled": True,
        "spotlight_text": "Explore our sister platforms & apps · Shop books and wholesale on Booksdom · Fast local essentials on KapaMart · Learn, practice and earn KapaCoins on KapaGlobal",
        "badges": {
            "booksdom": {
                "enabled": True,
                "logo_url": "https://booksdom.com/assets/logo.png",
                "eyebrow": "SHOP WHOLESALE & EXAM BOOKS ON",
                "title": "Booksdom.com",
                "offer": "GST Inclusive • No MOQ 1–1,000",
                "destination_url": "https://booksdom.com/?ref=kapaglobal",
                "accent_color": "#f59e0b",
                "hub_label": "Seller / Franchise Hub",
            },
            "kapamart": {
                "enabled": True,
                "logo_url": "https://kapamart.in/assets/logo.png",
                "eyebrow": "FAST DELIVERY & ESSENTIALS ON",
                "title": "KapaMart.in",
                "offer": "PIN-Code Live • Vendor & Driver Apps",
                "destination_url": "https://kapamart.in/?ref=kapaglobal",
                "accent_color": "#84cc16",
                "hub_label": "Driver / Vendor / Franchise",
            },
            "kapaglobal": {
                "enabled": True,
                "logo_url": "",
                "eyebrow": "INSTALL & EARN KAPACOINS ON",
                "title": "KapaGlobal App",
                "offer": "Learn • Practice • Earn KapaCoins",
                "destination_url": "https://kapaglobal.in/",
                "accent_color": "#38bdf8",
                "hub_label": "Install / Share KapaGlobal",
            },
        },
    },
    "ui_controls": {
        **{key: True for key in UI_CONTROL_LABELS},
        **{f"{key}_label": label for key, label in UI_CONTROL_LABELS.items()},
    },
    "theme_presets": DEFAULT_THEME_PRESETS,
    "portal_acl": DEFAULT_PORTAL_ACL,
    "reel_quiz_config": {"default_question_count": 5, "default_duration_minutes": 5, "auto_generate_on_upload": True, "marks_correct": 2.0, "marks_wrong": 0.5},
    "coin_economy": {"coin_to_inr_rate": 1.0, "max_coin_discount_pct": 50, "reel_watch_coins": 2, "quiz_complete_coins": 10, "mock_test_coins": 25, "daily_streak_coins": 5, "partner_offer_min_coins": 10, "partner_offer_max_coins": 500, "referral_visit_coins": 2, "referral_conversion_coins": 10},
    "tax_rules": {
        "platform_gstin": "", "platform_state_code": "08", "commission_sac_code": "998599",
        "commission_gst_pct": 18.0, "tds_194o_with_pan_pct": 0.1, "tds_194o_no_pan_pct": 5.0,
        "tds_194h_with_pan_pct": 2.0, "tds_194h_no_pan_pct": 20.0,
        "tds_194h_annual_threshold_inr": 20000.0, "tcs_sec52_gst_pct": 0.5,
        "home_state_name": "Rajasthan", "referral_reward_coins": 100,
        "tier_boost_pct": {"Silver": 0.0, "Gold": 2.0, "Platinum": 3.5, "Diamond": 5.0},
        "tier_conversion_thresholds": {"Silver": 0, "Gold": 10, "Platinum": 50, "Diamond": 100},
    },
    "help_settings": {
        "ai_enabled": True, "ai_provider": "auto", "ai_model": "gpt-4o-mini",
        "support_whatsapp": "", "support_phone": "", "support_hours": "10:00 AM - 8:00 PM IST",
        "callback_sla_minutes": 120, "welcome_message": "Search a guide or ask the AI Support Concierge.",
    },
    "section_guides": {},
    "auth_stage": {
        "style": "minimal_gradient",
        "background_image_url": "",
        "default_tab": "login",
        "login_title": "Welcome to {brand_name}",
        "login_subtitle": "Your learning journey, all in one place",
        "card_accent_color": "#0EA5E9",
        "default_auth_tab": "phone",
        "show_side_motto_cards": True,
        "motto_badge": "INDIA'S EXAM COMMAND CENTER",
        "motto_headline": "Your next rank\nstarts here.",
        "motto_subtext": "A focused home for smarter practice, sharper revision, and your next big result.",
        "side_highlights": [
            {"title": "Exact NTA & TCS iON CBT Engine", "subtitle": "Practice in an exam-ready test flow."},
            {"title": "AI Mistake Surgery & Rank Analytics", "subtitle": "Turn every wrong answer into a clear next step."},
            {"title": "1,12,000+ Serious Aspirants", "subtitle": "A growing community working toward the same goal."},
            {"title": "60-Sec Exam Reels + 5-Q Daily Quiz", "subtitle": "Quick revision loops that fit into every day."},
        ],
    },
    "auth_integrations": {
        "mode": "live",
        "google_client_id": "",
        "google_login_enabled": False,
        "otp_provider": "Demo/Test OTP",
        "whatsapp_provider": "Meta WhatsApp Cloud",
        "sms_otp_enabled": False,
        "whatsapp_otp_enabled": False,
        "email_otp_enabled": True,
        "email_provider": "SMTP / Gmail App Password",
    },
}


def _public_auth_integrations(values: dict, auth_config: dict | None = None) -> dict:
    source = values.get("auth_integrations")
    source = source if isinstance(source, dict) else {}
    config = auth_config or {}
    mode = str(config.get("mode") or source.get("mode") or "live")
    google_client_id = str(config.get("google_client_id") or source.get("google_client_id") or "")
    return {
        "mode": "test" if mode == "testing" else "live",
        "google_client_id": google_client_id,
        "google_login_enabled": bool(config.get("google_enabled", source.get("google_login_enabled", False))) and bool(google_client_id),
        "otp_provider": str(source.get("otp_provider") or "Demo/Test OTP"),
        "whatsapp_provider": str(source.get("whatsapp_provider") or "Meta WhatsApp Cloud"),
        "sms_otp_enabled": bool(config.get("sms_otp", source.get("sms_otp_enabled", False))),
        "whatsapp_otp_enabled": bool(config.get("whatsapp_otp", source.get("whatsapp_otp_enabled", False))),
        "email_otp_enabled": bool(config.get("email_otp", source.get("email_otp_enabled", True))),
        "email_provider": str(source.get("email_provider") or "SMTP / Gmail App Password"),
    }


def _legacy_auth_integration_values(config: dict) -> dict:
    sms = config.get("sms") if isinstance(config.get("sms"), dict) else {}
    whatsapp = config.get("whatsapp") if isinstance(config.get("whatsapp"), dict) else {}
    smtp = config.get("smtp") if isinstance(config.get("smtp"), dict) else {}
    sms_provider = str(sms.get("provider") or "").lower()
    whatsapp_provider = str(whatsapp.get("provider") or "").lower()
    provider_names = {
        "msg91": "MSG91",
        "fast2sms": "Fast2SMS",
        "twilio": "Twilio",
        "meta": "Meta WhatsApp Cloud",
        "meta whatsapp cloud api": "Meta WhatsApp Cloud",
        "twilio whatsapp": "Twilio",
    }
    if config.get("mode") == "testing":
        otp_provider = "Demo/Test OTP"
    else:
        otp_provider = provider_names.get(sms_provider) or provider_names.get(whatsapp_provider) or "Demo/Test OTP"
    google_client_id = str(config.get("google_client_id") or "")
    is_sms_provider = sms_provider in {"msg91", "fast2sms", "twilio"}
    is_whatsapp_provider = whatsapp_provider in {"meta", "meta whatsapp cloud api", "twilio whatsapp"}
    return {
        "mode": "test" if config.get("mode") == "testing" else "live",
        "google_client_id": google_client_id,
        "google_client_secret": str(config.get("google_client_secret") or ""),
        "google_login_enabled": bool(config.get("google_enabled", False)) and bool(google_client_id),
        "otp_provider": otp_provider,
        "whatsapp_provider": "Twilio" if whatsapp_provider == "twilio whatsapp" else "Meta WhatsApp Cloud",
        "whatsapp_api_key": str(whatsapp.get("token") or ""),
        "whatsapp_template_id": str(whatsapp.get("template") or ""),
        "whatsapp_phone_number_id": str(whatsapp.get("phone_number_id") or ""),
        "whatsapp_sender_id": str(whatsapp.get("sender") or ""),
        "whatsapp_otp_enabled": bool(config.get("whatsapp_otp", False)) and is_whatsapp_provider,
        "sms_api_key": str(sms.get("api_key") or ""),
        "sms_sender_id": "" if sms_provider == "msg91" else str(sms.get("sender") or ""),
        "dlt_template_id": str(sms.get("sender") or "") if sms_provider == "msg91" else "",
        "sms_otp_enabled": bool(config.get("sms_otp", False)) and is_sms_provider,
        "twilio_account_sid": str(sms.get("account_sid") or whatsapp.get("account_sid") or ""),
        "email_otp_enabled": bool(config.get("email_otp", True)),
        "email_provider": str(config.get("email_provider") or "SMTP / Gmail App Password"),
        "smtp_host": str(smtp.get("host") or ""),
        "smtp_port": smtp.get("port", 587),
        "smtp_user": str(smtp.get("user") or ""),
        "smtp_pass": str(smtp.get("pass") or ""),
        "smtp_from_email": str(smtp.get("from_email") or ""),
        "smtp_from_name": str(smtp.get("from_name") or "KapaGlobal"),
        "resend_api_key": str(config.get("resend_api_key") or ""),
    }


def _admin_auth_integrations(values: dict, auth_config: dict | None = None) -> dict:
    source = values.get("auth_integrations")
    source = source if isinstance(source, dict) else _legacy_auth_integration_values(auth_config or {})
    editable_fields = {
        "mode", "google_client_id", "google_login_enabled", "otp_provider", "whatsapp_provider",
        "whatsapp_template_id", "whatsapp_phone_number_id", "whatsapp_sender_id",
        "whatsapp_otp_enabled", "sms_sender_id", "dlt_template_id", "sms_otp_enabled",
        "twilio_account_sid", "email_otp_enabled", "email_provider", "smtp_host",
        "smtp_port", "smtp_user", "smtp_from_email", "smtp_from_name",
    }
    secret_fields = (
        "google_client_secret",
        "whatsapp_api_key",
        "sms_api_key",
        "smtp_pass",
        "resend_api_key",
    )
    result = {
        key: value
        for key, value in source.items()
        if key in editable_fields
    }
    result.update({f"{key}_configured": bool(source.get(key)) for key in secret_fields})
    return {**PUBLIC_SITE_SETTINGS_DEFAULTS["auth_integrations"], **result}


def _public_site_settings_response(
    values: dict,
    download_count: int = 0,
    auth_config: dict | None = None,
) -> dict:
    out = dict(PUBLIC_SITE_SETTINGS_DEFAULTS)
    out.update({
        key: values[key]
        for key in PUBLIC_SITE_SETTINGS_DEFAULTS
        if key in values and key != "auth_integrations"
    })
    saved_auth_stage = values.get("auth_stage")
    if isinstance(saved_auth_stage, dict):
        out["auth_stage"] = {**PUBLIC_SITE_SETTINGS_DEFAULTS["auth_stage"], **saved_auth_stage}
    saved_controls = values.get("ui_controls")
    out["ui_controls"] = {
        **PUBLIC_SITE_SETTINGS_DEFAULTS["ui_controls"],
        **(saved_controls if isinstance(saved_controls, dict) else {}),
    }
    saved_presets = values.get("theme_presets")
    if isinstance(saved_presets, dict) and isinstance(saved_presets.get("presets"), list):
        out["theme_presets"] = {
            **DEFAULT_THEME_PRESETS,
            **saved_presets,
        }
    saved_acl = values.get("portal_acl")
    if isinstance(saved_acl, dict):
        out["portal_acl"] = {
            role: {
                module: {
                    **DEFAULT_PORTAL_ACL[role][module],
                    **(saved_acl.get(role, {}).get(module, {}) if isinstance(saved_acl.get(role), dict) and isinstance(saved_acl.get(role, {}).get(module), dict) else {}),
                }
                for module in PORTAL_ACL_MODULES
            }
            for role in DEFAULT_PORTAL_ACL
        }
    out["auth_integrations"] = _public_auth_integrations(values, auth_config)
    saved_tax = values.get("tax_rules")
    out["tax_rules"] = {**PUBLIC_SITE_SETTINGS_DEFAULTS["tax_rules"], **(saved_tax if isinstance(saved_tax, dict) else {})}
    saved_help = values.get("help_settings")
    out["help_settings"] = {**PUBLIC_SITE_SETTINGS_DEFAULTS["help_settings"], **(saved_help if isinstance(saved_help, dict) else {})}
    saved_ecosystem = values.get("ecosystem_hubs")
    if isinstance(saved_ecosystem, dict):
        out["ecosystem_hubs"] = {
            brand: {
                **PUBLIC_SITE_SETTINGS_DEFAULTS["ecosystem_hubs"][brand],
                **(saved_ecosystem.get(brand) if isinstance(saved_ecosystem.get(brand), dict) else {}),
            }
            for brand in ("booksdom", "kapamart")
        }
    saved_footer_badges = values.get("footer_ecosystem_badges")
    default_footer_badges = PUBLIC_SITE_SETTINGS_DEFAULTS["footer_ecosystem_badges"]
    if isinstance(saved_footer_badges, dict):
        saved_badges = saved_footer_badges.get("badges")
        out["footer_ecosystem_badges"] = {
            "spotlight_enabled": saved_footer_badges.get("spotlight_enabled", default_footer_badges["spotlight_enabled"]),
            "spotlight_text": saved_footer_badges.get("spotlight_text", default_footer_badges["spotlight_text"]),
            "badges": {
                badge_id: {
                    **default_footer_badges["badges"][badge_id],
                    **(saved_badges.get(badge_id) if isinstance(saved_badges, dict) and isinstance(saved_badges.get(badge_id), dict) else {}),
                }
                for badge_id in ("booksdom", "kapamart", "kapaglobal")
            },
        }
    out["apk_download_count"] = download_count
    return out


def _valid_https_url(value: object) -> bool:
    if not isinstance(value, str):
        return False
    try:
        parsed = urlparse(value.strip())
        return parsed.scheme.lower() == "https" and bool(parsed.netloc)
    except (TypeError, ValueError):
        return False


def _validate_footer_ecosystem_badges(value: object) -> dict:
    if not isinstance(value, dict) or not isinstance(value.get("badges"), dict):
        raise HTTPException(422, "footer_ecosystem_badges must include a badges object")
    spotlight_enabled = value.get("spotlight_enabled", True)
    spotlight_text = value.get("spotlight_text", "")
    if not isinstance(spotlight_enabled, bool):
        raise HTTPException(422, "footer_ecosystem_badges.spotlight_enabled must be a boolean")
    if not isinstance(spotlight_text, str) or len(spotlight_text) > 500:
        raise HTTPException(422, "footer_ecosystem_badges.spotlight_text must be at most 500 characters")

    badge_defaults = PUBLIC_SITE_SETTINGS_DEFAULTS["footer_ecosystem_badges"]["badges"]
    allowed_domains = {
        "booksdom": {"booksdom.com", "www.booksdom.com"},
        "kapamart": {"kapamart.in", "www.kapamart.in"},
        "kapaglobal": {"kapaglobal.in", "www.kapaglobal.in"},
    }
    badges = {}
    for badge_id in ("booksdom", "kapamart", "kapaglobal"):
        config = value["badges"].get(badge_id)
        if not isinstance(config, dict):
            raise HTTPException(422, f"footer_ecosystem_badges.badges.{badge_id} must be an object")
        defaults = badge_defaults[badge_id]
        enabled = config.get("enabled", defaults["enabled"])
        if not isinstance(enabled, bool):
            raise HTTPException(422, f"footer_ecosystem_badges.badges.{badge_id}.enabled must be a boolean")
        normalized = {"enabled": enabled}
        for field, limit in (("logo_url", 2000), ("eyebrow", 100), ("title", 80), ("offer", 160), ("destination_url", 2000), ("hub_label", 80)):
            raw = config.get(field, defaults[field])
            if not isinstance(raw, str) or len(raw) > limit:
                raise HTTPException(422, f"Invalid footer_ecosystem_badges.badges.{badge_id}.{field}")
            normalized[field] = raw.strip()
        if normalized["logo_url"] and not _valid_https_url(normalized["logo_url"]):
            raise HTTPException(422, f"{badge_id} logo URL must be HTTPS")
        try:
            destination = urlparse(normalized["destination_url"])
            destination_host = (destination.hostname or "").lower().rstrip(".")
            valid_destination = (
                destination.scheme.lower() == "https"
                and destination_host in allowed_domains[badge_id]
                and not destination.username
                and not destination.password
                and destination.port in (None, 443)
            )
        except (TypeError, ValueError):
            valid_destination = False
        if not valid_destination:
            raise HTTPException(422, f"{badge_id} destination must use its official HTTPS domain")
        accent_color = config.get("accent_color", defaults["accent_color"])
        if not isinstance(accent_color, str) or not re.fullmatch(r"#[0-9a-fA-F]{6}", accent_color):
            raise HTTPException(422, f"{badge_id} accent_color must be a six-digit hex color")
        normalized["accent_color"] = accent_color.lower()
        badges[badge_id] = normalized
    return {
        "spotlight_enabled": spotlight_enabled,
        "spotlight_text": spotlight_text.strip(),
        "badges": badges,
    }


def _validate_ecosystem_hubs(value: object) -> dict:
    if not isinstance(value, dict) or set(value) != {"booksdom", "kapamart"}:
        raise HTTPException(422, "ecosystem_hubs must define booksdom and kapamart")
    normalized: dict[str, dict] = {}
    for brand, domain in (("booksdom", "booksdom.com"), ("kapamart", "kapamart.in")):
        config = value[brand]
        if not isinstance(config, dict):
            raise HTTPException(422, f"ecosystem_hubs.{brand} must be an object")

        def text(field: str, limit: int, default: str = "") -> str:
            raw = config.get(field, default)
            if not isinstance(raw, str) or len(raw) > limit:
                raise HTTPException(422, f"Invalid ecosystem_hubs.{brand}.{field}")
            return raw.strip()

        website_url = text("website_url", 1000)
        try:
            parsed_website = urlparse(website_url)
            hostname = (parsed_website.hostname or "").lower().rstrip(".")
            valid_website = (
                parsed_website.scheme.lower() == "https"
                and hostname in {domain, f"www.{domain}"}
                and not parsed_website.username
                and not parsed_website.password
                and parsed_website.port in (None, 443)
            )
        except (TypeError, ValueError):
            valid_website = False
        if not valid_website:
            raise HTTPException(422, f"ecosystem_hubs.{brand}.website_url must use https://{domain}")

        reels_in = config.get("reels", [])
        if not isinstance(reels_in, list) or len(reels_in) > 12:
            raise HTTPException(422, f"ecosystem_hubs.{brand}.reels must contain at most 12 items")
        reels = []
        for item in reels_in:
            if not isinstance(item, dict):
                raise HTTPException(422, "Each ecosystem reel must be an object")
            title = item.get("title", "")
            youtube_id = item.get("youtube_id", "")
            caption = item.get("caption", "")
            if not isinstance(title, str) or not title.strip() or len(title) > 120:
                raise HTTPException(422, "Each ecosystem reel needs a title of at most 120 characters")
            if not isinstance(youtube_id, str) or (youtube_id and not re.fullmatch(r"[A-Za-z0-9_-]{11}", youtube_id)):
                raise HTTPException(422, "YouTube reel IDs must be 11-character video IDs")
            if not isinstance(caption, str) or len(caption) > 500:
                raise HTTPException(422, "Ecosystem reel captions must be at most 500 characters")
            reels.append({"title": title.strip(), "youtube_id": youtube_id, "caption": caption.strip()})

        products_in = config.get("products", [])
        if not isinstance(products_in, list) or len(products_in) > 40:
            raise HTTPException(422, f"ecosystem_hubs.{brand}.products must contain at most 40 items")
        products = []
        for item in products_in:
            if not isinstance(item, dict):
                raise HTTPException(422, "Each ecosystem product must be an object")
            title = item.get("title", "")
            category = item.get("category", "")
            image_url = item.get("image_url", "")
            product_url = item.get("url", website_url)
            price = item.get("price", 0)
            reward = item.get("coin_reward", 0)
            if not isinstance(title, str) or not title.strip() or len(title) > 120:
                raise HTTPException(422, "Each ecosystem product needs a title of at most 120 characters")
            if not isinstance(category, str) or len(category) > 100:
                raise HTTPException(422, "Ecosystem product category is too long")
            for field, url_value in (("image_url", image_url), ("url", product_url)):
                if not isinstance(url_value, str) or len(url_value) > 3000 or (url_value and not _valid_https_url(url_value)):
                    raise HTTPException(422, f"Ecosystem product {field} must be an HTTPS URL")
            if isinstance(price, bool) or not isinstance(price, (int, float)) or not 0 <= price <= 5_000_000:
                raise HTTPException(422, "Ecosystem product price must be between 0 and 5,000,000")
            if isinstance(reward, bool) or not isinstance(reward, int) or not 0 <= reward <= 100_000:
                raise HTTPException(422, "Ecosystem product coin reward is invalid")
            products.append({
                "title": title.strip(),
                "category": category.strip(),
                "price": round(float(price), 2),
                "image_url": image_url.strip(),
                "url": product_url.strip(),
                "coin_reward": reward,
            })
        normalized[brand] = {
            "headline": text("headline", 180),
            "subheadline": text("subheadline", 500),
            "website_url": website_url,
            "reels": reels,
            "products": products,
        }
    return normalized


def _validated_render_deploy_hook(value: object) -> str | None:
    if not isinstance(value, str):
        raise ValueError("Render deploy hook must be text")
    hook = value.strip()
    if not hook:
        return None
    try:
        parsed = urlparse(hook)
        query = parse_qs(parsed.query, keep_blank_values=True)
        valid_path = re.fullmatch(r"/deploy/srv-[A-Za-z0-9-]+", parsed.path or "") is not None
        valid_key = len(query.get("key", [])) == 1 and bool(query["key"][0])
        if (
            parsed.scheme.lower() != "https"
            or parsed.hostname != "api.render.com"
            or parsed.port not in {None, 443}
            or parsed.username is not None
            or parsed.password is not None
            or parsed.fragment
            or set(query) != {"key"}
            or not valid_path
            or not valid_key
        ):
            raise ValueError("Enter a valid HTTPS Render deploy hook URL")
    except (TypeError, ValueError) as exc:
        raise ValueError("Enter a valid HTTPS Render deploy hook URL") from exc
    return hook


def _validated_theme_presets(value: object) -> dict:
    if not isinstance(value, dict) or set(value) - {"default_id", "presets"}:
        raise HTTPException(status_code=422, detail="theme_presets must contain default_id and presets only")
    presets = value.get("presets")
    if not isinstance(presets, list) or len(presets) != len(DEFAULT_THEME_PRESETS["presets"]):
        raise HTTPException(status_code=422, detail="theme_presets must contain all seven presets")
    defaults = {preset["id"]: preset for preset in DEFAULT_THEME_PRESETS["presets"]}
    normalized = []
    preset_fields = set(next(iter(defaults.values())))
    for preset in presets:
        if not isinstance(preset, dict) or set(preset) - preset_fields:
            raise HTTPException(status_code=422, detail="A theme preset contains unsupported fields")
        preset_id = preset.get("id")
        if preset_id not in defaults or preset_id in {item["id"] for item in normalized}:
            raise HTTPException(status_code=422, detail="Theme preset IDs must match the seven built-in presets")
        merged = {**defaults[preset_id], **preset}
        if not isinstance(merged["name"], str) or not merged["name"].strip() or len(merged["name"]) > 80:
            raise HTTPException(status_code=422, detail="Theme preset names must contain 1 to 80 characters")
        if not isinstance(merged["enabled"], bool):
            raise HTTPException(status_code=422, detail="Theme preset enabled values must be boolean")
        for key in ("primary", "secondary", "accent", "navbar", "card", "background", "text"):
            if not isinstance(merged[key], str) or re.fullmatch(r"#[0-9A-Fa-f]{6}", merged[key]) is None:
                raise HTTPException(status_code=422, detail=f"Invalid theme color: {key}")
        for key in ("font", "heading_font"):
            if merged[key] not in {"Plus Jakarta Sans", "Inter", "Newsreader", "Space Grotesk", "DM Sans", "Lora", "Outfit", "Sora"}:
                raise HTTPException(status_code=422, detail=f"Unsupported theme font: {key}")
        if merged["surface_style"] not in {"editorial", "glass", "paper", "midnight", "elevated", "mint", "executive"}:
            raise HTTPException(status_code=422, detail="Unsupported theme surface style")
        normalized.append(merged)
    if {preset["id"] for preset in normalized} != set(defaults):
        raise HTTPException(status_code=422, detail="All seven built-in theme presets are required")
    default_id = value.get("default_id")
    if default_id not in defaults or not next(preset for preset in normalized if preset["id"] == default_id)["enabled"]:
        raise HTTPException(status_code=422, detail="The default theme must be an enabled preset")
    return {"default_id": default_id, "presets": normalized}


def _validated_portal_acl(value: object, current: object) -> dict:
    if not isinstance(value, dict) or set(value) - set(DEFAULT_PORTAL_ACL):
        raise HTTPException(status_code=422, detail="portal_acl contains unsupported roles")
    current_acl = current if isinstance(current, dict) else {}
    merged = {
        role: {
            module: {
                **DEFAULT_PORTAL_ACL[role][module],
                **(current_acl.get(role, {}).get(module, {}) if isinstance(current_acl.get(role), dict) and isinstance(current_acl.get(role, {}).get(module), dict) else {}),
            }
            for module in PORTAL_ACL_MODULES
        }
        for role in DEFAULT_PORTAL_ACL
    }
    for role, modules in value.items():
        if not isinstance(modules, dict) or set(modules) - set(PORTAL_ACL_MODULES):
            raise HTTPException(status_code=422, detail=f"portal_acl.{role} contains unsupported modules")
        for module, permissions in modules.items():
            if not isinstance(permissions, dict) or set(permissions) - set(PORTAL_ACL_ACTIONS):
                raise HTTPException(status_code=422, detail=f"portal_acl.{role}.{module} contains unsupported actions")
            if any(not isinstance(enabled, bool) for enabled in permissions.values()):
                raise HTTPException(status_code=422, detail="Portal permission values must be boolean")
            merged[role][module].update(permissions)
    return merged


async def _apk_download_count() -> int:
    doc = await db.apk_downloads.find_one({"key": "main"}, {"count": 1}) or {}
    return int(doc.get("count", 0))


async def _increment_apk_downloads() -> int:
    result = await db.apk_downloads.find_one_and_update(
        {"key": "main"},
        {"$inc": {"count": 1}},
        upsert=True,
        return_document=True,
    )
    return int(result.get("count", 0)) if result else 1


async def _require_site_settings_admin(request: Request) -> dict:
    user = await _require_user(request)
    email = str(user.get("email", "")).strip().lower()
    verified = user.get("is_verified") is True and user.get("email_verified") is True
    if email == "kkchy15121996@gmail.com" and verified:
        return user
    return await _require_admin(request)


def _partner_request_permission(request: Request) -> tuple[str, str] | None:
    path = request.url.path
    method = request.method.upper()
    if path in {"/api/partner/reels", "/api/partner/reels/import-youtube"} and method == "POST":
        return "sync", "can_create"
    if path == "/api/partner/my-reels" and method == "GET":
        return "sync", "can_view"
    if path.startswith("/api/partner/reels/") and path.endswith("/quiz") and method == "PUT":
        return "quiz", "can_edit"
    if path == "/api/partner/profile":
        return ("sync", "can_edit") if method in {"PUT", "POST"} else ("sync", "can_view")
    if path == "/api/partner/channel/sync" and method == "POST":
        return "sync", "can_edit"
    if path == "/api/partner/articles":
        return ("blog", "can_create") if method == "POST" else ("blog", "can_view")
    if path.startswith("/api/partner/folders"):
        return {"GET": ("folders", "can_view"), "POST": ("folders", "can_create"), "PUT": ("folders", "can_edit"), "DELETE": ("folders", "can_delete")}.get(method)
    if path == "/api/partner/analytics" and method == "GET":
        return "analytics", "can_view"
    if path == "/api/partner/deals" and method == "GET":
        return "seller-offers", "can_view"
    if path.startswith("/api/partner/deals/") and method == "POST":
        return "seller-offers", "can_create"
    if path == "/api/partner/offer-sync/key" and method == "POST":
        return "seller-offers", "can_edit"
    if path == "/api/partner/webhook/conversion" and method == "POST":
        return "seller-offers", "can_edit"
    if path == "/api/partner/tenants" and method == "POST":
        return "storefront", "can_create"
    if path.startswith("/api/reels/") and path.endswith("/reply") and method == "POST":
        return "sync", "can_edit"
    return None


async def _require_partner(request: Request) -> dict:
    user = await _require_user(request)
    if not user.get("partner_id"):
        raise HTTPException(status_code=403, detail="partner access only")
    permission = _partner_request_permission(request)
    if permission:
        await _require_portal_permission(user, *permission)
    return user


def _official_host_allowed(host: str, explicit_domain: str = "") -> bool:
    host = (host or "").lower().strip(".")
    explicit_domain = (explicit_domain or "").lower().strip(".")
    if explicit_domain and (host == explicit_domain or host.endswith("." + explicit_domain)):
        return True
    return (
        host == "ibps.in"
        or host.endswith(".ibps.in")
        or host.endswith(".gov.in")
        or host.endswith(".nic.in")
        or host.endswith(".ac.in")
    )


def _valid_official_url(value: str, explicit_domain: str = "") -> bool:
    try:
        parsed = urlparse((value or "").strip())
        return parsed.scheme.lower() == "https" and bool(parsed.netloc) and _official_host_allowed(parsed.hostname or "", explicit_domain)
    except (TypeError, ValueError):
        return False


def _clean_html_text(value: str) -> str:
    value = html.unescape(re.sub(r"<[^>]+>", " ", value or ""))
    return re.sub(r"\s+", " ", value).strip()


def _classify_alert(title: str) -> str:
    low = title.lower()
    if "answer key" in low or "answer-key" in low: return "Answer Key"
    if "admit card" in low or "hall ticket" in low: return "Admit Card"
    if "result" in low or "scorecard" in low: return "Result"
    if "exam date" in low or "exam schedule" in low or "date sheet" in low: return "Exam Date"
    return "Notification"


def _body_from_title(title: str) -> str:
    low = title.lower()
    if "ssc" in low: return "SSC"
    if "nta" in low or "jee main" in low or "neet" in low or "cuet" in low: return "NTA"
    if "upsc" in low: return "UPSC"
    if "rrb" in low or "railway" in low: return "RRB"
    if "ibps" in low or "sbi" in low or "bank" in low: return "IBPS"
    if "cbse" in low: return "CBSE"
    return ""


def _iso_date(value: str) -> str:
    match = re.search(r"(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})", value)
    if match:
        day, month, year = match.groups()
        year = "20" + year if len(year) == 2 else year
        try:
            return datetime(int(year), int(month), int(day)).date().isoformat()
        except ValueError:
            return ""
    months = {"jan":1,"feb":2,"mar":3,"apr":4,"may":5,"jun":6,"jul":7,"aug":8,"sep":9,"oct":10,"nov":11,"dec":12}
    match = re.search(r"(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(\d{4})", value, re.I)
    if match:
        day, month, year = match.groups()
        try:
            return datetime(int(year), months[month[:3].lower()], int(day)).date().isoformat()
        except ValueError:
            return ""
    return ""


async def _seed_official_sources():
    sources = [
        {"id":"src-ssc","conducting_body":"SSC","portal_url":"https://ssc.gov.in","official_domain":"ssc.gov.in","is_active":True},
        {"id":"src-nta","conducting_body":"NTA","portal_url":"https://www.nta.ac.in","official_domain":"nta.ac.in","is_active":True},
        {"id":"src-upsc","conducting_body":"UPSC","portal_url":"https://upsc.gov.in","official_domain":"upsc.gov.in","is_active":True},
        {"id":"src-ibps","conducting_body":"IBPS","portal_url":"https://www.ibps.in","official_domain":"ibps.in","is_active":True},
        {"id":"src-rrb","conducting_body":"RRB","portal_url":"https://www.rrbcdg.gov.in","official_domain":"rrbcdg.gov.in","is_active":True},
        {"id":"src-cbse","conducting_body":"CBSE","portal_url":"https://www.cbse.gov.in","official_domain":"cbse.gov.in","is_active":True},
        {"id":"src-pib","conducting_body":"PIB","portal_url":"https://pib.gov.in","official_domain":"pib.gov.in","is_active":True},
    ]
    for source in sources:
        await db.official_sources.update_one({"id": source["id"]}, {"$setOnInsert": source}, upsert=True)


async def sync_official_alerts() -> dict:
    await _seed_official_sources()
    sources = await db.official_sources.find({"is_active": True}, {"_id":0}).to_list(100)
    created = 0
    checked = 0
    async with httpx.AsyncClient(follow_redirects=True, timeout=12.0, headers={"User-Agent":"KapaGlobal Official Alert Sync/1.0"}) as client:
        for source in sources:
            portal = str(source.get("portal_url", ""))
            if not _valid_official_url(portal, str(source.get("official_domain",""))):
                continue
            checked += 1
            try:
                response = await client.get(portal)
                response.raise_for_status()
                html_text = response.text
            except Exception as exc:
                logger.warning("Official portal fetch failed %s: %s", portal, exc)
                continue
            links = re.findall(r'<a[^>]+href=["\']([^"\']+)["\'][^>]*>(.*?)</a>', html_text, re.I | re.S)
            for href, label_html in links:
                title = _clean_html_text(label_html)
                if len(title) < 8:
                    continue
                notice_url = urljoin(portal, html.unescape(href))
                if not _valid_official_url(notice_url, str(source.get("official_domain",""))):
                    continue
                body = _body_from_title(title)
                conducting_body = str(source.get("conducting_body","")).upper()
                if conducting_body == "PIB":
                    body = body or "PIB"
                if body and body != conducting_body and conducting_body != "PIB":
                    continue
                if not body and conducting_body != "PIB":
                    continue
                alert_type = _classify_alert(title)
                dates = [_iso_date(token) for token in re.findall(r"\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{1,2}\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4}", title, re.I)]
                dates = [d for d in dates if d]
                exam_date = dates[0] if alert_type == "Exam Date" and dates else ""
                apply_start = dates[0] if alert_type == "Notification" and len(dates) > 1 else ""
                apply_last = dates[-1] if alert_type == "Notification" and dates else ""
                hash_value = hashlib.sha256(f"{title}|{notice_url}".encode()).hexdigest()
                if await db.exam_alerts.find_one({"content_hash": hash_value}, {"_id":1}):
                    continue
                matched_exam_id = ""
                matched_category_id = ""
                folders = await db.exam_folders.find({"is_active": True}, {"id":1,"name":1,"category_id":1,"_id":0}).to_list(300)
                for folder in folders:
                    if folder["name"].lower() in title.lower():
                        matched_exam_id = folder["id"]
                        matched_category_id = folder.get("category_id","")
                        break
                alert = {
                    "id": str(uuid.uuid4()), "title": title, "conducting_body": conducting_body,
                    "matched_category_id": matched_category_id, "matched_exam_id": matched_exam_id,
                    "alert_type": alert_type, "release_date": datetime.now(timezone.utc).date().isoformat(),
                    "apply_start_date": apply_start, "apply_last_date": apply_last, "exam_date": exam_date,
                    "official_notice_url": notice_url, "source_portal_url": portal,
                    "content_hash": hash_value, "is_verified": True, "cbt_enabled": True, "allow_early_submit": True,
                    "synced_at": datetime.now(timezone.utc),
                }
                await db.exam_alerts.insert_one(alert)
                created += 1
                if exam_date and matched_exam_id:
                    await db.exam_settings.update_one(
                        {"exam_id": matched_exam_id},
                        {"$set": {"exam_id": matched_exam_id, "exam_name": next((f["name"] for f in folders if f["id"] == matched_exam_id), matched_exam_id), "exam_date": exam_date, "official_notice_url": notice_url}},
                        upsert=True,
                    )
    return {"checked_sources": checked, "created": created, "synced_at": datetime.now(timezone.utc).isoformat()}


async def _require_exam_admin(request: Request) -> dict:
    user = await _require_user(request)
    email = str(user.get("email", "")).strip().lower()
    verified = user.get("is_verified") is True and user.get("email_verified") is True
    if email == "kkchy15121996@gmail.com" and verified:
        return user
    return await _require_admin(request)


EXAM_COLLECTIONS = {
    "sliders": ("exam_sliders", ExamSliderIn),
    "categories": ("exam_categories", ExamCategoryIn),
    "folders": ("exam_folders", ExamFolderIn),
    "subfolders": ("test_subfolders", TestSubfolderIn),
    "nodes": ("exam_nodes", ExamNodeIn),
    "settings": ("exam_settings", ExamSettingIn),
}


def _exam_doc(model: BaseModel) -> dict:
    return model.model_dump()


async def _seed_exam_catalog():
    # Seed missing defaults only; setOnInsert preserves every admin-edited category/folder/logo.
    has_categories = await db.exam_categories.count_documents({}) > 0
    categories = [
        {"id": "cat-ssc", "name": "SSC Exams", "image_url": "https://images.unsplash.com/photo-1529107386315-e1a2ed48a620?w=800", "icon_url": "", "accent_color": "#0284C7", "order": 1, "is_active": True},
        {"id": "cat-banking", "name": "Banking Exams", "image_url": "https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?w=800", "icon_url": "", "accent_color": "#059669", "order": 2, "is_active": True},
        {"id": "cat-teaching", "name": "Teaching Exams", "image_url": "https://images.unsplash.com/photo-1509062522246-3755977927d7?w=800", "icon_url": "", "accent_color": "#0891B2", "order": 3, "is_active": True},
        {"id": "cat-upsc", "name": "Civil Services Exam", "image_url": "https://images.unsplash.com/photo-1524995997946-a1c2e315a42f?w=800", "icon_url": "", "accent_color": "#7C3AED", "order": 4, "is_active": True},
        {"id": "cat-railway", "name": "Railways Exams", "image_url": "https://images.unsplash.com/photo-1474487548417-781cb71495f3?w=800", "icon_url": "", "accent_color": "#EA580C", "order": 5, "is_active": True},
        {"id": "cat-engineering", "name": "Engineering Recruitment Exams", "image_url": "https://images.unsplash.com/photo-1581094794329-c8112a89af12?w=800", "icon_url": "", "accent_color": "#475569", "order": 6, "is_active": True},
        {"id": "cat-defence", "name": "Defence Exams", "image_url": "https://images.unsplash.com/photo-1579912437766-7896df6d3cd3?w=800", "icon_url": "", "accent_color": "#DC2626", "order": 7, "is_active": True},
    ]
    logo = lambda name, color: f"https://api.dicebear.com/9.x/initials/svg?seed={quote(name)}&backgroundColor={color}&radius=50"
    folders = [
        {"id": "exam-ssc-cgl", "category_id": "cat-ssc", "name": "SSC CGL", "logo_url": "https://upload.wikimedia.org/wikipedia/en/thumb/2/2c/Staff_Selection_Commission_Logo.svg/180px-Staff_Selection_Commission_Logo.svg.png", "banner_url": "https://images.unsplash.com/photo-1529107386315-e1a2ed48a620?w=1200", "tagline": "Combined Graduate Level", "order": 1, "is_active": True},
        {"id": "exam-ssc-gd", "category_id": "cat-ssc", "name": "SSC GD CONSTABLE", "logo_url": logo("SSC GD", "0284c7"), "banner_url": "", "tagline": "General Duty Constable", "order": 2, "is_active": True},
        {"id": "exam-ssc-chsl", "category_id": "cat-ssc", "name": "SSC CHSL", "logo_url": logo("SSC CHSL", "0284c7"), "banner_url": "", "tagline": "Combined Higher Secondary Level", "order": 3, "is_active": True},
        {"id": "exam-ssc-mts", "category_id": "cat-ssc", "name": "SSC MTS", "logo_url": logo("SSC MTS", "0284c7"), "banner_url": "", "tagline": "Multi-Tasking Staff", "order": 4, "is_active": True},
        {"id": "exam-ssc-cpo", "category_id": "cat-ssc", "name": "SSC CPO", "logo_url": logo("SSC CPO", "0284c7"), "banner_url": "", "tagline": "Central Police Organisation", "order": 5, "is_active": True},
        {"id": "exam-ssc-je", "category_id": "cat-ssc", "name": "SSC JE", "logo_url": logo("SSC JE", "0284c7"), "banner_url": "", "tagline": "Junior Engineer", "order": 6, "is_active": True},
        {"id": "exam-ssc-stenographer", "category_id": "cat-ssc", "name": "SSC STENOGRAPHER", "logo_url": logo("SSC STENO", "0284c7"), "banner_url": "", "tagline": "Stenographer Grade C & D", "order": 7, "is_active": True},
        {"id": "exam-ssc-selection-post", "category_id": "cat-ssc", "name": "SSC SELECTION POST", "logo_url": logo("SSC SP", "0284c7"), "banner_url": "", "tagline": "Selection Post Examination", "order": 8, "is_active": True},
        {"id": "exam-ib-acio", "category_id": "cat-ssc", "name": "IB ACIO", "logo_url": logo("IB ACIO", "0284c7"), "banner_url": "", "tagline": "Assistant Central Intelligence Officer", "order": 9, "is_active": True},
        {"id": "exam-ib-security", "category_id": "cat-ssc", "name": "IB SECURITY ASSISTANT", "logo_url": logo("IB SA", "0284c7"), "banner_url": "", "tagline": "Security Assistant", "order": 10, "is_active": True},
        {"id": "exam-ib-mts", "category_id": "cat-ssc", "name": "IB MTS", "logo_url": logo("IB MTS", "0284c7"), "banner_url": "", "tagline": "Multi-Tasking Staff", "order": 11, "is_active": True},
        {"id": "exam-delhi-police", "category_id": "cat-defence", "name": "DELHI POLICE CONSTABLE", "logo_url": "", "banner_url": "", "tagline": "Delhi Police Constable", "order": 1, "is_active": True},
        {"id": "exam-ibps-po", "category_id": "cat-banking", "name": "IBPS PO", "logo_url": "", "banner_url": "", "tagline": "Probationary Officer", "order": 1, "is_active": True},
        {"id": "exam-sbi-clerk", "category_id": "cat-banking", "name": "SBI Clerk", "logo_url": logo("SBI Clerk", "059669"), "banner_url": "", "tagline": "Junior Associate", "order": 2, "is_active": True},
        {"id": "exam-rrb-ntpc", "category_id": "cat-railway", "name": "RRB NTPC", "logo_url": "", "banner_url": "", "tagline": "Non-Technical Popular Categories", "order": 1, "is_active": True},
        {"id": "exam-upsc-cse", "category_id": "cat-upsc", "name": "UPSC CSE", "logo_url": logo("UPSC", "7c3aed"), "banner_url": "", "tagline": "Civil Services Examination", "order": 1, "is_active": True},
        {"id": "exam-cds", "category_id": "cat-upsc", "name": "CDS", "logo_url": logo("CDS", "7c3aed"), "banner_url": "", "tagline": "Combined Defence Services", "order": 2, "is_active": True},
        {"id": "exam-nda", "category_id": "cat-upsc", "name": "NDA", "logo_url": logo("NDA", "7c3aed"), "banner_url": "", "tagline": "National Defence Academy", "order": 3, "is_active": True},
        {"id": "exam-ctet", "category_id": "cat-teaching", "name": "CTET", "logo_url": logo("CTET", "0891b2"), "banner_url": "", "tagline": "Central Teacher Eligibility Test", "order": 1, "is_active": True},
        {"id": "exam-ugc-net", "category_id": "cat-teaching", "name": "UGC NET", "logo_url": logo("UGC NET", "0891b2"), "banner_url": "", "tagline": "National Eligibility Test", "order": 2, "is_active": True},
        {"id": "exam-rrb-je", "category_id": "cat-engineering", "name": "RRB JE", "logo_url": logo("RRB JE", "475569"), "banner_url": "", "tagline": "Junior Engineer", "order": 1, "is_active": True},
        {"id": "exam-ssc-je-ce", "category_id": "cat-engineering", "name": "SSC JE CE", "logo_url": logo("SSC JE CE", "475569"), "banner_url": "", "tagline": "Civil Engineering", "order": 2, "is_active": True},
        {"id": "exam-ssc-je-me", "category_id": "cat-engineering", "name": "SSC JE ME", "logo_url": logo("SSC JE ME", "475569"), "banner_url": "", "tagline": "Mechanical Engineering", "order": 3, "is_active": True},
    ]
    subfolders = []
    for exam in folders:
        for order, name in enumerate(["Full Length Mock Tests", "Sectional Tests", "Chapter Tests", "Previous Year Papers"], 1):
            subfolders.append({"id": f"{exam['id']}-sf-{order}", "exam_id": exam["id"], "name": name, "icon_url": "", "order": order})
    sliders = [
        {"id": "slider-ssc", "title": "SSC CGL 2026", "subtitle": "Full-length mocks with live rank", "image_url": "https://images.unsplash.com/photo-1529107386315-e1a2ed48a620?w=1400", "badge_text": "NEW", "target_exam_id": "exam-ssc-cgl", "order": 1, "is_active": True},
        {"id": "slider-banking", "title": "Banking Exams", "subtitle": "IBPS PO & SBI PO practice", "image_url": "https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?w=1400", "badge_text": "FREE", "target_exam_id": "exam-ibps-po", "order": 2, "is_active": True},
        {"id": "slider-railway", "title": "RRB NTPC", "subtitle": "Previous year papers and mocks", "image_url": "https://images.unsplash.com/photo-1474487548417-781cb71495f3?w=1400", "badge_text": "HOT", "target_exam_id": "exam-rrb-ntpc", "order": 3, "is_active": True},
    ]
    await db.exam_categories.update_one({"id": "cat-upsc", "name": "UPSC & State PSC"}, {"$set": {"name": "Civil Services Exam", "is_active": True}})
    await db.exam_categories.update_one({"id": "cat-defence", "name": "Police & Defence"}, {"$set": {"name": "Defence Exams", "is_active": True}})
    for item in categories:
        await db.exam_categories.update_one({"id": item["id"]}, {"$setOnInsert": item}, upsert=True)
    for item in folders:
        await db.exam_folders.update_one({"id": item["id"]}, {"$setOnInsert": item}, upsert=True)
    for item in subfolders:
        await db.test_subfolders.update_one({"id": item["id"]}, {"$setOnInsert": item}, upsert=True)
    for item in sliders:
        await db.exam_sliders.update_one({"id": item["id"]}, {"$setOnInsert": item}, upsert=True)
    nodes = [
        {"id": "node-ssc-cgl-subjects", "parent_id": "exam-ssc-cgl", "name": "Subject-Wise", "node_type": "subject-group", "photo_url": "https://images.unsplash.com/photo-1456513080510-7bf3a84b82f8?w=400", "icon_url": "", "banner_url": "", "order": 5, "is_active": True},
        {"id": "node-ssc-cgl-quant", "parent_id": "node-ssc-cgl-subjects", "name": "Quantitative Aptitude", "node_type": "subject", "photo_url": "https://images.unsplash.com/photo-1509228468518-180dd4864904?w=400", "icon_url": "", "banner_url": "", "order": 1, "is_active": True},
        {"id": "node-ssc-cgl-reasoning", "parent_id": "node-ssc-cgl-subjects", "name": "Reasoning", "node_type": "subject", "photo_url": "https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?w=400", "icon_url": "", "banner_url": "", "order": 2, "is_active": True},
        {"id": "node-ssc-cgl-english", "parent_id": "node-ssc-cgl-subjects", "name": "English Comprehension", "node_type": "subject", "photo_url": "https://images.unsplash.com/photo-1455390582262-044cdead277a?w=400", "icon_url": "", "banner_url": "", "order": 3, "is_active": True},
        {"id": "node-ssc-cgl-gk", "parent_id": "node-ssc-cgl-subjects", "name": "General Awareness", "node_type": "subject", "photo_url": "https://images.unsplash.com/photo-1457369804613-52c4a6c7b4a9?w=400", "icon_url": "", "banner_url": "", "order": 4, "is_active": True},
        {"id": "node-rrb-ntpc-subjects", "parent_id": "exam-rrb-ntpc", "name": "Subject-Wise", "node_type": "subject-group", "photo_url": "https://images.unsplash.com/photo-1474487548417-781cb71495f3?w=400", "icon_url": "", "banner_url": "", "order": 5, "is_active": True},
        {"id": "node-rrb-ntpc-math", "parent_id": "node-rrb-ntpc-subjects", "name": "Mathematics", "node_type": "subject", "photo_url": "https://images.unsplash.com/photo-1509228468518-180dd4864904?w=400", "icon_url": "", "banner_url": "", "order": 1, "is_active": True},
        {"id": "node-rrb-ntpc-reasoning", "parent_id": "node-rrb-ntpc-subjects", "name": "Reasoning", "node_type": "subject", "photo_url": "https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?w=400", "icon_url": "", "banner_url": "", "order": 2, "is_active": True},
    ]
    for item in nodes:
        await db.exam_nodes.update_one({"id": item["id"]}, {"$setOnInsert": item}, upsert=True)

    sample_questions = [
        {"id": "sample-ssc-q1", "kind": "ai", "subject": "General Intelligence", "topic": "Analogy", "topic_tag": "Analogy",
         "question_text": "Select the pair that best completes the analogy: Book : Reading :: Knife : ?", "question_en": "Select the pair that best completes the analogy: Book : Reading :: Knife : ?",
         "question_hi": "वाक्य पूरा करें: Book : Reading :: Knife : ?", "options": [{"key":"A","text":"Cutting"},{"key":"B","text":"Wood"},{"key":"C","text":"Metal"},{"key":"D","text":"Kitchen"}],
         "options_en": [{"key":"A","text":"Cutting"},{"key":"B","text":"Wood"},{"key":"C","text":"Metal"},{"key":"D","text":"Kitchen"}],
         "options_hi": [{"key":"A","text":"काटना"},{"key":"B","text":"लकड़ी"},{"key":"C","text":"धातु"},{"key":"D","text":"रसोई"}],
         "answer_key":"A","explanation":"A knife is used for cutting, as a book is used for reading.","difficulty":"easy","chapter":"Analogy","created_at":datetime.now(timezone.utc)},
        {"id": "sample-ssc-q2", "kind": "ai", "subject": "General Awareness", "topic": "Constitution", "topic_tag": "Constitution",
         "question_text": "Which Article of the Constitution deals with equality before law?", "question_en": "Which Article of the Constitution deals with equality before law?",
         "question_hi": "संविधान का कौन-सा अनुच्छेद कानून के समक्ष समानता से संबंधित है?", "options": [{"key":"A","text":"Article 14"},{"key":"B","text":"Article 19"},{"key":"C","text":"Article 21"},{"key":"D","text":"Article 32"}],
         "options_en": [{"key":"A","text":"Article 14"},{"key":"B","text":"Article 19"},{"key":"C","text":"Article 21"},{"key":"D","text":"Article 32"}],
         "options_hi": [{"key":"A","text":"अनुच्छेद 14"},{"key":"B","text":"अनुच्छेद 19"},{"key":"C","text":"अनुच्छेद 21"},{"key":"D","text":"अनुच्छेद 32"}],
         "answer_key":"A","explanation":"Article 14 guarantees equality before law and equal protection of laws.","difficulty":"moderate","chapter":"Constitution","created_at":datetime.now(timezone.utc)},
    ]
    for question in sample_questions:
        await db.questions.update_one({"id": question["id"]}, {"$setOnInsert": question}, upsert=True)
    sample_test = {
        "id": "sample-ssc-cgl-full", "title": "SSC CGL Full Length Sample", "description": "Bilingual sample mock with live analytics",
        "subject": "Mixed", "subjects": ["General Intelligence", "General Awareness"], "kind": "full",
        "exam_category": "SSC CGL", "difficulty": "medium", "duration_mins": 60,
        "marks_per_q": 2.0, "negative": 0.5, "question_ids": ["sample-ssc-q1", "sample-ssc-q2"],
        "category_id": "cat-ssc", "exam_id": "exam-ssc-cgl", "subfolder_id": "exam-ssc-cgl-sf-1",
        "sections": ["PART-A", "PART-B", "PART-C", "PART-D"], "cutoffs": {"UR": 2.0, "OBC": 1.5, "EWS": 1.8, "SC": 1.0, "ST": 0.8},
        "content_provenance": "original_practice", "created_at": datetime.now(timezone.utc),
    }
    await db.tests.update_one({"id": sample_test["id"]}, {"$setOnInsert": sample_test}, upsert=True)

    sample2_questions = [
        {"id": "sample-banking-q1", "kind": "ai", "subject": "Quantitative Aptitude", "topic": "Percentage", "topic_tag": "Percentage",
         "question_text": "A shopkeeper gives 20% discount on a ₹500 item. What is the selling price?", "question_en": "A shopkeeper gives 20% discount on a ₹500 item. What is the selling price?",
         "question_hi": "एक दुकानदार ₹500 की वस्तु पर 20% छूट देता है। विक्रय मूल्य क्या है?", "options": [{"key":"A","text":"₹400"},{"key":"B","text":"₹420"},{"key":"C","text":"₹450"},{"key":"D","text":"₹480"}],
         "options_en": [{"key":"A","text":"₹400"},{"key":"B","text":"₹420"},{"key":"C","text":"₹450"},{"key":"D","text":"₹480"}],
         "options_hi": [{"key":"A","text":"₹400"},{"key":"B","text":"₹420"},{"key":"C","text":"₹450"},{"key":"D","text":"₹480"}],
         "answer_key":"A","explanation":"20% of 500 is 100, so the selling price is 400.","difficulty":"easy","chapter":"Percentage","created_at":datetime.now(timezone.utc)},
        {"id": "sample-banking-q2", "kind": "ai", "subject": "Reasoning", "topic": "Series", "topic_tag": "Series",
         "question_text": "Find the next term: 2, 6, 12, 20, ?", "question_en": "Find the next term: 2, 6, 12, 20, ?",
         "question_hi": "अगला पद ज्ञात करें: 2, 6, 12, 20, ?", "options": [{"key":"A","text":"28"},{"key":"B","text":"30"},{"key":"C","text":"32"},{"key":"D","text":"36"}],
         "options_en": [{"key":"A","text":"28"},{"key":"B","text":"30"},{"key":"C","text":"32"},{"key":"D","text":"36"}],
         "options_hi": [{"key":"A","text":"28"},{"key":"B","text":"30"},{"key":"C","text":"32"},{"key":"D","text":"36"}],
         "answer_key":"B","explanation":"The differences are 4, 6, 8, so the next difference is 10 and 20 + 10 = 30.","difficulty":"moderate","chapter":"Series","created_at":datetime.now(timezone.utc)},
    ]
    for question in sample2_questions:
        await db.questions.update_one({"id": question["id"]}, {"$setOnInsert": question}, upsert=True)
    sample2_test = {
        "id": "sample-ibps-po-full", "title": "IBPS PO Full Length Sample", "description": "Bilingual banking sample mock",
        "subject": "Mixed", "subjects": ["Quantitative Aptitude", "Reasoning"], "kind": "full",
        "exam_category": "IBPS PO", "difficulty": "medium", "duration_mins": 60,
        "marks_per_q": 1.0, "negative": 0.25, "question_ids": ["sample-banking-q1", "sample-banking-q2"],
        "category_id": "cat-banking", "exam_id": "exam-ibps-po", "subfolder_id": "exam-ibps-po-sf-1",
        "sections": ["PART-A", "PART-B", "PART-C", "PART-D"], "cutoffs": {"UR": 1.0, "OBC": 0.8, "EWS": 0.9, "SC": 0.6, "ST": 0.5},
        "content_provenance": "original_practice", "created_at": datetime.now(timezone.utc),
    }
    await db.tests.update_one({"id": sample2_test["id"]}, {"$setOnInsert": sample2_test}, upsert=True)


async def _seed_pyq_pattern_sets():
    configs = [
        ("exam-ssc-cgl", "SSC CGL", "cat-ssc", "https://ssc.gov.in/", ["Analogy", "Synonym", "Percentage", "Ratio", "Constitution", "History", "Geography", "Science", "Environment", "Current Affairs"]),
        ("exam-ssc-chsl", "SSC CHSL", "cat-ssc", "https://ssc.gov.in/", ["English Grammar", "Vocabulary", "Arithmetic", "Reasoning", "General Awareness", "Computer Basics", "History", "Geography", "Polity", "Economy"]),
        ("exam-ssc-gd", "SSC GD CONSTABLE", "cat-ssc", "https://ssc.gov.in/", ["Reasoning", "General Knowledge", "Elementary Mathematics", "Hindi", "English", "Geography", "History", "Polity", "Science", "Current Affairs"]),
        ("exam-rrb-ntpc", "RRB NTPC", "cat-railway", "https://rrbcdg.gov.in/", ["Arithmetic", "Algebra", "Geometry", "Reasoning", "General Awareness", "Current Affairs", "Science", "History", "Geography", "Polity"]),
        ("exam-ibps-po", "IBPS PO", "cat-banking", "https://www.ibps.in/", ["Data Interpretation", "Number Series", "Simplification", "Puzzles", "Syllogism", "Reading Comprehension", "Grammar", "Banking Awareness", "Economy", "Current Affairs"]),
        ("exam-upsc-cse", "UPSC CSE", "cat-upsc", "https://upsc.gov.in/", ["Polity", "History", "Geography", "Economy", "Environment", "Science & Technology", "Current Affairs", "Governance", "International Relations", "Ethics"]),
    ]
    keys = ["A", "B", "C", "D"]
    for exam_id, exam_name, category_id, source_url, topics in configs:
        test_id = f"pyq-pattern-{exam_id}"
        if await db.tests.find_one({"id": test_id}):
            continue
        question_ids = []
        for index in range(25):
            topic = topics[index % len(topics)]
            difficulty = ["Easy", "Moderate", "Hard"][index % 3]
            answer = keys[index % 4]
            options_en = [{"key": key, "text": f"{topic} option {key}"} for key in keys]
            options_hi = [{"key": key, "text": f"{topic} विकल्प {key}"} for key in keys]
            qid = f"{test_id}-q{index + 1}"
            passage_en = f"Read the following PYQ-pattern passage on {topic}. This is original practice content created from an official-exam blueprint and is not a reproduced official question." if index % 5 == 0 else ""
            passage_hi = f"{topic} पर निम्न PYQ-pattern passage पढ़ें। यह आधिकारिक परीक्षा blueprint पर आधारित मूल अभ्यास सामग्री है, किसी आधिकारिक प्रश्न की प्रतिलिपि नहीं है।" if index % 5 == 0 else ""
            question = {
                "id": qid, "kind": "ai", "subject": topic, "topic": topic, "topic_tag": topic,
                "question_text": f"PYQ-pattern {topic} question {index + 1}: Which option best reflects the core concept?",
                "question_en": f"PYQ-pattern {topic} question {index + 1}: Which option best reflects the core concept?",
                "question_hi": f"PYQ-pattern {topic} प्रश्न {index + 1}: कौन-सा विकल्प मूल अवधारणा को सबसे अच्छा दर्शाता है?",
                "options": options_en, "options_en": options_en, "options_hi": options_hi,
                "answer_key": answer,
                "explanation": f"{answer} is the intended concept for {topic}. The other options are distractors that test elimination and concept clarity.",
                "heavy_explanation": f"Study {topic} from the official syllabus, apply the core rule, and eliminate distractors by checking definitions and exceptions.",
                "difficulty": difficulty.lower(), "chapter": topic, "passage_en": passage_en, "passage_hi": passage_hi,
                "passage_group": f"{test_id}-passage-{index // 5}" if index % 5 == 0 else "",
                "source": "Original practice — official PYQ blueprint", "pyq_source": "Original practice — official PYQ blueprint; not reproduced official question",
                "source_url": source_url, "created_at": datetime.now(timezone.utc),
            }
            await db.questions.update_one({"id": qid}, {"$setOnInsert": question}, upsert=True)
            question_ids.append(qid)
        test = {
            "id": test_id, "title": f"{exam_name} PYP-Pattern Mock 1",
            "description": "25-question bilingual original practice set built from official exam blueprints. Not a reproduced official PYQ.",
            "subject": "Mixed", "subjects": topics[:6], "kind": "pyq", "exam_category": exam_name,
            "difficulty": "medium", "duration_mins": 40, "marks_per_q": 2.0, "negative": 0.5,
            "question_ids": question_ids, "category_id": category_id, "exam_id": exam_id,
            "subfolder_id": f"{exam_id}-sf-4", "sections": ["PART-A", "PART-B", "PART-C", "PART-D"],
            "cutoffs": {"UR": 18.0, "OBC": 16.0, "EWS": 17.0, "SC": 14.0, "ST": 12.0},
            "source_url": source_url, "pyq_source": "Original practice — official PYQ blueprint; not reproduced official question",
            "content_provenance": "original_practice", "created_at": datetime.now(timezone.utc),
        }
        await db.tests.update_one({"id": test_id}, {"$setOnInsert": test}, upsert=True)


@app.get("/api/exams/catalog")
async def public_exam_catalog():
    from fastapi.responses import JSONResponse
    await _seed_exam_catalog()
    await _seed_pyq_pattern_sets()
    sliders = await db.exam_sliders.find({"is_active": True}, {"_id": 0}).sort("order", 1).to_list(50)
    categories = await db.exam_categories.find({"is_active": True}, {"_id": 0}).sort("order", 1).to_list(100)
    folders = await db.exam_folders.find({"is_active": True}, {"_id": 0}).sort("order", 1).to_list(200)
    subfolders = await db.test_subfolders.find({}, {"_id": 0}).sort("order", 1).to_list(500)
    nodes = await db.exam_nodes.find({"is_active": True}, {"_id": 0}).sort("order", 1).to_list(1000)
    settings = await db.exam_settings.find({}, {"_id": 0}).to_list(500)
    tests = await db.tests.find({"exam_id": {"$exists": True}}, {"_id": 0}).sort("created_at", -1).to_list(500)
    for test in tests:
        test["question_count"] = len(test.get("question_ids", []))
    return JSONResponse(jsonable_encoder({"sliders": sliders, "categories": categories, "folders": folders, "subfolders": subfolders, "nodes": nodes, "settings": settings, "tests": tests}), headers={"Cache-Control": "no-store"})


@app.get("/api/admin/exams/{kind}")
async def admin_exam_list(kind: str, admin: dict = Depends(_require_exam_admin)):
    if kind not in EXAM_COLLECTIONS:
        raise HTTPException(404, "unknown exam catalog collection")
    collection, _ = EXAM_COLLECTIONS[kind]
    return await db[collection].find({}, {"_id": 0}).sort("order", 1).to_list(500)


@app.post("/api/admin/exams/{kind}")
async def admin_exam_create(kind: str, body: dict, admin: dict = Depends(_require_exam_admin)):
    if kind not in EXAM_COLLECTIONS:
        raise HTTPException(404, "unknown exam catalog collection")
    collection, model = EXAM_COLLECTIONS[kind]
    doc = model(**body).model_dump()
    await db[collection].insert_one(doc)
    return doc


@app.put("/api/admin/exams/{kind}/{item_id}")
async def admin_exam_update(kind: str, item_id: str, body: dict, admin: dict = Depends(_require_exam_admin)):
    if kind not in EXAM_COLLECTIONS:
        raise HTTPException(404, "unknown exam catalog collection")
    collection, model = EXAM_COLLECTIONS[kind]
    doc = model(id=item_id, **body).model_dump()
    await db[collection].update_one({"id": item_id}, {"$set": doc}, upsert=True)
    return doc


@app.delete("/api/admin/exams/{kind}/{item_id}")
async def admin_exam_delete(kind: str, item_id: str, admin: dict = Depends(_require_exam_admin)):
    if kind not in EXAM_COLLECTIONS:
        raise HTTPException(404, "unknown exam catalog collection")
    collection, _ = EXAM_COLLECTIONS[kind]
    result = await db[collection].delete_one({"id": item_id})
    if not result.deleted_count:
        raise HTTPException(404, "item not found")
    return {"ok": True}


async def _llm_bilingual_mcqs(topic: str, count: int, subject: str, difficulty: str) -> list[dict]:
    count = max(25, min(100, int(count)))
    prompt = (
        f"Generate {count} authentic exam-standard bilingual MCQs on {topic}. "
        f"Subject: {subject}. Difficulty: {difficulty}. "
        "Create official-exam-pattern questions. Never copy or claim any named official past-paper question. "
        "Return JSON array. Each item: question_en, question_hi, options_en [{key,text}], "
        "options_hi [{key,text}], answer_key, explanation, chapter, difficulty, passage_en, passage_hi, passage_group."
    )
    gemini_key = os.getenv("GEMINI_API_KEY", "").strip()
    openai_key = os.getenv("OPENAI_API_KEY", "").strip()
    if gemini_key:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key={gemini_key}"
        body = json.dumps({"contents": [{"parts": [{"text": prompt}]}], "generationConfig": {"responseMimeType": "application/json"}}).encode()
        req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"}, method="POST")
        data = json.loads(urllib.request.urlopen(req, timeout=90).read().decode())
        text = data["candidates"][0]["content"]["parts"][0]["text"]
        return json.loads(text)
    if openai_key:
        url = "https://api.openai.com/v1/chat/completions"
        body = json.dumps({"model": "gpt-4o-mini", "messages": [{"role": "user", "content": prompt}], "response_format": {"type": "json_object"}}).encode()
        req = urllib.request.Request(url, data=body, headers={"Authorization": f"Bearer {openai_key}", "Content-Type": "application/json"}, method="POST")
        data = json.loads(urllib.request.urlopen(req, timeout=90).read().decode())
        text = data["choices"][0]["message"]["content"]
        parsed = json.loads(text)
        return parsed if isinstance(parsed, list) else parsed.get("questions", [])
    from lib.ai import generate_test_questions
    raw = await generate_test_questions(topic, "SSC/CBT", subject, difficulty.lower(), count)
    return [{
        "question_en": item.get("question_text", ""), "question_hi": item.get("question_text", ""),
        "options_en": item.get("options", []), "options_hi": item.get("options", []),
        "answer_key": item.get("answer_key", "A"), "explanation": item.get("explanation", ""),
        "chapter": item.get("topic", ""), "difficulty": item.get("difficulty", difficulty),
        "passage_en": "", "passage_hi": "", "passage_group": "",
    } for item in raw]


async def _save_ingested_test(body: IngestBase, items: list[dict], admin_id: str) -> dict:
    from models.content import Question, TestSeries
    from lib.ai import translate_batch
    items = [dict(item) for item in items]
    question_texts = [str(item.get("question_en") or item.get("question_text") or "") for item in items]
    missing_hi = [i for i, item in enumerate(items) if not item.get("question_hi")]
    if missing_hi:
        translated = await translate_batch([question_texts[i] for i in missing_hi], "hi")
        for i, text in zip(missing_hi, translated):
            items[i]["question_hi"] = text
    option_texts = []
    option_positions = []
    for i, item in enumerate(items):
        opts = item.get("options_en") or item.get("options") or []
        if not item.get("options_hi"):
            for j, option in enumerate(opts):
                option_texts.append(str(option.get("text", "")))
                option_positions.append((i, j))
    if option_texts:
        translated_options = await translate_batch(option_texts, "hi")
        for (i, j), text in zip(option_positions, translated_options):
            opts = items[i].get("options_en") or items[i].get("options") or []
            if not items[i].get("options_hi"):
                items[i]["options_hi"] = [dict(option) for option in opts]
            items[i]["options_hi"][j]["text"] = text
    qdocs = []
    for item in items:
        for key in ("options_en", "options_hi", "options"):
            value = item.get(key)
            if isinstance(value, str):
                try:
                    item[key] = json.loads(value)
                except json.JSONDecodeError:
                    item[key] = []
        opts_en = item.get("options_en") or item.get("options") or []
        opts_hi = item.get("options_hi") or opts_en
        answer = str(item.get("answer_key", "A")).strip().upper()
        if len(opts_en) != 4 or answer not in {"A", "B", "C", "D"}:
            continue
        question = Question(
            kind="ai", subject=item.get("subject", "Mixed"),
            topic=item.get("chapter") or item.get("topic") or "",
            topic_tag=item.get("chapter") or item.get("topic") or "",
            question_text=item.get("question_en") or item.get("question_text", ""),
            question_en=item.get("question_en") or item.get("question_text", ""),
            question_hi=item.get("question_hi") or item.get("question_en") or item.get("question_text", ""),
            options=opts_en, options_en=opts_en, options_hi=opts_hi,
            answer_key=answer, explanation=item.get("explanation", ""),
            heavy_explanation=item.get("explanation", ""),
            difficulty=str(item.get("difficulty", "Moderate")).lower(),
            passage_en=item.get("passage_en", ""), passage_hi=item.get("passage_hi", ""),
            passage_group=item.get("passage_group", ""), chapter=item.get("chapter", ""),
            created_by=admin_id,
        )
        qdocs.append(question)
    if not qdocs:
        raise HTTPException(422, "no valid MCQs to ingest")
    await db.questions.insert_many([q.model_dump() for q in qdocs])
    test = TestSeries(
        title=body.title, description=body.description or f"{len(qdocs)} bilingual MCQs",
        subject="Mixed", subjects=["Mixed"], kind="full", exam_category="SSC CGL",
        difficulty="medium", duration_mins=body.duration_mins,
        marks_per_q=body.marks_per_q, negative=body.negative,
        question_ids=[q.id for q in qdocs], category_id=body.category_id,
        exam_id=body.exam_id, subfolder_id=body.subfolder_id,
        node_id=body.node_id,
        cutoffs=body.cutoffs, sections=["PART-A", "PART-B", "PART-C", "PART-D"],
        source_url=body.source_url,
        pyq_source=body.pyq_source,
        content_provenance=body.content_provenance,
        sectional_timer_enabled=body.sectional_timer_enabled,
        section_durations=body.section_durations,
        sectional_switching_allowed=body.sectional_switching_allowed,
        shuffle_sections=body.shuffle_sections,
        shuffle_questions=body.shuffle_questions,
        shuffle_options=body.shuffle_options,
        enable_onscreen_calculator=body.enable_onscreen_calculator,
        enforce_fullscreen=body.enforce_fullscreen,
        cbt_enabled=True,
        allow_early_submit=True,
    )
    await db.tests.insert_one(test.model_dump())
    return test.model_dump()


@app.post("/api/admin/tests/ingest/ai")
async def ingest_ai(body: AiIngest, admin: dict = Depends(_require_exam_admin)):
    items = await _llm_bilingual_mcqs(body.topic, body.count, body.subject, body.difficulty)
    return await _save_ingested_test(body, items, admin["id"])


@app.post("/api/admin/tests/ingest/smart-ai")
async def ingest_smart_ai(body: AiIngest, admin: dict = Depends(_require_exam_admin)):
    return await ingest_ai(body, admin)


@app.post("/api/admin/tests/ingest/pdf")
async def ingest_pdf(
    file: UploadFile = File(...),
    category_id: str = Form(...), exam_id: str = Form(...), subfolder_id: str = Form(...), node_id: str = Form(""),
    title: str = Form(...), duration_mins: int = Form(60), marks_per_q: float = Form(2.0),
    negative: float = Form(0.66), source_url: str = Form(""), pyq_source: str = Form(""),
    answer_key_text: str = Form(""), admin: dict = Depends(_require_exam_admin),
):
    import tempfile
    from pypdf import PdfReader
    from lib.ai import extract_questions_from_file
    suffix = ".pdf"
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as temp:
        temp.write(await file.read())
        path = temp.name
    try:
        reader = PdfReader(path)
        text = "\n".join((page.extract_text() or "") for page in reader.pages)
        if len(text.strip()) >= 200:
            from lib.ai import extract_questions_from_text
            items = await extract_questions_from_text(text[:24000])
        else:
            items = await extract_questions_from_file(path, "application/pdf")
    finally:
        os.unlink(path)
    if answer_key_text.strip():
        answer_map = {}
        for key, value in re.findall(r"(?:Q\s*)?(\d+)\s*[.:=-]\s*([ABCD])", answer_key_text, re.I):
            answer_map[key] = value.upper()
        for item in items:
            number = str(item.get("q_no") or item.get("number") or "")
            if number in answer_map:
                item["answer_key"] = answer_map[number]
    body = IngestBase(category_id=category_id, exam_id=exam_id, subfolder_id=subfolder_id, node_id=node_id, title=title,
                      duration_mins=duration_mins, marks_per_q=marks_per_q, negative=negative,
                      source_url=source_url, pyq_source=pyq_source or "Official public PDF import",
                      content_provenance="authorized_import")
    return await _save_ingested_test(body, items, admin["id"])


@app.post("/api/admin/tests/ingest/bulk")
async def ingest_bulk(body: BulkIngest, admin: dict = Depends(_require_exam_admin)):
    if body.format.lower() == "csv":
        reader = csv.DictReader(io.StringIO(body.payload))
        items = list(reader)
    else:
        parsed = json.loads(body.payload)
        items = parsed if isinstance(parsed, list) else parsed.get("questions", [])
    for item in items:
        for key in ("options_en", "options_hi", "options"):
            value = item.get(key)
            if isinstance(value, str):
                try:
                    item[key] = json.loads(value)
                except json.JSONDecodeError:
                    item[key] = []
    return await _save_ingested_test(body, items, admin["id"])


@app.post("/api/admin/tests/ingest/api-sync")
async def ingest_api_sync(body: ApiSyncIngest, admin: dict = Depends(_require_exam_admin)):
    headers = {"Accept": "application/json"}
    if body.auth_header:
        key, _, value = body.auth_header.partition(":")
        headers[key.strip()] = value.strip()
    req = urllib.request.Request(body.url, headers=headers)
    parsed = json.loads(urllib.request.urlopen(req, timeout=60).read().decode())
    items = parsed if isinstance(parsed, list) else parsed.get("questions", parsed.get("data", []))
    return await _save_ingested_test(body, items, admin["id"])


@app.post("/api/admin/tests/ingest/api-sync/push")
async def ingest_api_sync_push(body: ApiSyncPush, admin: dict = Depends(_require_exam_admin)):
    payload = json.loads(body.payload)
    headers = {"Content-Type": "application/json"}
    if body.auth_header:
        key, _, value = body.auth_header.partition(":")
        headers[key.strip()] = value.strip()
    req = urllib.request.Request(body.url, data=json.dumps(payload).encode(), headers=headers, method="POST")
    urllib.request.urlopen(req, timeout=60).read()
    items = payload if isinstance(payload, list) else payload.get("questions", payload.get("data", []))
    return await _save_ingested_test(body, items, admin["id"])


def _smart_cutoffs(max_score: float) -> dict[str, float]:
    return {
        "UR": round(max_score * 0.52, 2),
        "OBC": round(max_score * 0.48, 2),
        "EWS": round(max_score * 0.50, 2),
        "SC": round(max_score * 0.42, 2),
        "ST": round(max_score * 0.38, 2),
    }


def _status_for_review(item: dict) -> str:
    selected = item.get("selected")
    if not selected:
        return "skipped"
    return "correct" if item.get("correct") else "wrong"


async def _build_test_attempt_analytics(attempt: dict, user_id: str) -> dict[str, Any]:
    test = await db.tests.find_one({"id": attempt["test_id"]}) or {}
    questions = await db.questions.find({"id": {"$in": test.get("question_ids", [])}}).to_list(300)
    qmap = {q["id"]: q for q in questions}
    review = attempt.get("review", [])
    review_by_id = {r.get("question", {}).get("id"): r for r in review}
    question_times = attempt.get("question_time_seconds", {}) or {}
    total_questions = len(test.get("question_ids", [])) or len(review)
    max_score = float(attempt.get("max_score", 0))
    score = float(attempt.get("score", 0))
    correct = int(attempt.get("correct", 0))
    wrong = int(attempt.get("wrong", 0))
    attempted = correct + wrong
    unattempted = int(attempt.get("unattempted", total_questions - attempted))
    total_time = int(attempt.get("time_taken_seconds", 0))
    max_time = int(test.get("duration_mins", 0)) * 60
    average_q_time = total_time / max(1, attempted)
    cohort_attempts = await db.test_attempts.find({"test_id": attempt["test_id"]}).to_list(5000)
    cohort_topper = max(cohort_attempts, key=lambda a: float(a.get("score", 0)), default={})
    cohort_review_by_attempt = []
    for cohort_attempt in cohort_attempts:
        cohort_review_by_attempt.append({
            item.get("question", {}).get("id"): item
            for item in cohort_attempt.get("review", [])
        })

    sections: dict[str, dict[str, Any]] = {}
    chapter_stats: dict[str, dict[str, Any]] = {}
    bubbles: list[dict[str, Any]] = []
    time_traps: list[dict[str, Any]] = []
    silly_mistakes: list[dict[str, Any]] = []
    quadrant: list[dict[str, Any]] = []
    difficulty_stats: dict[str, dict[str, int]] = {}
    pace: list[dict[str, Any]] = []
    question_analysis: list[dict[str, Any]] = []
    cumulative_score = 0.0
    chapter_mastery: dict[str, dict[str, Any]] = {}
    stamina: list[dict[str, Any]] = []
    rolling_correct = 0
    for index, qid in enumerate(test.get("question_ids", []), 1):
        q = qmap.get(qid)
        item = review_by_id.get(qid) or {}
        if not q:
            continue
        status = _status_for_review(item)
        spent = int(question_times.get(qid, 0))
        cohort_correct = cohort_wrong = cohort_skipped = 0
        cohort_times: list[int] = []
        for cohort_attempt, cohort_items in zip(cohort_attempts, cohort_review_by_attempt):
            cohort_item = cohort_items.get(qid)
            if cohort_item is not None:
                cohort_status = _status_for_review(cohort_item)
                cohort_correct += cohort_status == "correct"
                cohort_wrong += cohort_status == "wrong"
                cohort_skipped += cohort_status == "skipped"
            cohort_time = int((cohort_attempt.get("question_time_seconds") or {}).get(qid, 0))
            if cohort_time > 0:
                cohort_times.append(cohort_time)
        cohort_size = max(1, sum(1 for items in cohort_review_by_attempt if qid in items))
        avg_question_time = round(sum(cohort_times) / len(cohort_times)) if cohort_times else max(1, round(average_q_time))
        topper_question_time = int((cohort_topper.get("question_time_seconds") or {}).get(qid) or (min(cohort_times) if cohort_times else max(1, round(avg_question_time * 0.65))))
        difficulty = str(q.get("difficulty") or "moderate").lower()
        dstat = difficulty_stats.setdefault(difficulty, {"attempted": 0, "correct": 0})
        if status != "skipped":
            dstat["attempted"] += 1
        if status == "correct":
            dstat["correct"] += 1
            rolling_correct += 1
        pace.append({"q_no": index, "you_seconds": spent, "topper_seconds": topper_question_time, "avg_seconds": avg_question_time})
        stamina.append({"q_no": index, "rolling_accuracy": round(rolling_correct * 100 / max(1, index), 1)})
        subject = str(q.get("subject") or "Other")
        section = sections.setdefault(subject, {
            "name": subject, "score": 0.0, "max_score": 0.0, "attempted": 0,
            "total": 0, "correct": 0, "wrong": 0, "time_seconds": 0,
            "allocated_seconds": 0,
        })
        section["total"] += 1
        section["max_score"] += float(test.get("marks_correct", test.get("marks_per_q", 2.0)))
        section["time_seconds"] += spent
        section["allocated_seconds"] += max_time / max(1, total_questions)
        if status != "skipped":
            section["attempted"] += 1
        if status == "correct":
            section["correct"] += 1
            section["score"] += float(test.get("marks_correct", test.get("marks_per_q", 2.0)))
            cumulative_score += float(test.get("marks_correct", test.get("marks_per_q", 2.0)))
        elif status == "wrong":
            section["wrong"] += 1
            section["score"] -= float(test.get("marks_wrong", test.get("negative", 0.66)))
            cumulative_score -= float(test.get("marks_wrong", test.get("negative", 0.66)))
        chapter = str(q.get("chapter") or q.get("topic") or q.get("topic_tag") or "Uncategorized")
        stat = chapter_stats.setdefault(chapter, {
            "name": chapter, "correct": 0, "attempted": 0, "total": 0,
            "question_bubbles": [],
        })
        stat["total"] += 1
        stat.setdefault("wrong", 0)
        stat.setdefault("skipped", 0)
        if status != "skipped":
            stat["attempted"] += 1
        if status == "correct":
            stat["correct"] += 1
        elif status == "wrong":
            stat["wrong"] += 1
        else:
            stat["skipped"] += 1
        stat["question_bubbles"].append({
            "q_no": index, "question_id": qid, "status": status, "time_spent": spent,
        })
        bubbles.append({"q_no": index, "question_id": qid, "status": status, "time_spent": spent})
        if spent > average_q_time * 2 or (status == "wrong" and spent > average_q_time * 1.5):
            time_traps.append({"q_no": index, "question_id": qid, "time_spent": spent, "reason": "Long time with wrong/slow response"})
        if status == "wrong" and str(q.get("difficulty", "")).lower() == "easy" and spent < max(12, average_q_time * 0.5):
            silly_mistakes.append({"q_no": index, "question_id": qid, "time_spent": spent, "reason": "Easy question answered wrong quickly"})
        speed = "fast" if spent and spent < average_q_time else "slow"
        accuracy = "accurate" if status == "correct" else "error"
        quadrant.append({"q_no": index, "question_id": qid, "speed": speed, "accuracy": accuracy, "time_spent": spent})
        pace_tag = "Skipped" if status == "skipped" else (
            "Silly Mistake" if status == "wrong" and difficulty == "easy" and spent < max(12, average_q_time * 0.5) else
            "Time Trap" if spent > avg_question_time * 1.5 or (status == "wrong" and spent > avg_question_time) else
            "Fast & Correct" if status == "correct" and spent <= topper_question_time else
            "Overtime" if spent > avg_question_time else
            "Fast & Correct" if status == "correct" else "Time Trap"
        )
        question = item.get("question") or q
        solution_en = str(question.get("solution_en") or question.get("explanation_en") or question.get("heavy_explanation") or question.get("explanation") or "")
        solution_hi = str(question.get("solution_hi") or question.get("explanation_hi") or question.get("heavy_explanation_hi") or solution_en)
        concept = str(question.get("key_concept") or question.get("concept") or question.get("topic") or question.get("chapter") or "Core concept")
        shortcut = str(question.get("shortcut_formula") or question.get("shortcut") or "")
        if shortcut:
            solution_en = f"Key concept: {concept}\\nShortcut: {shortcut}\\n\\n{solution_en}".strip()
            solution_hi = f"मुख्य अवधारणा: {concept}\\nशॉर्टकट: {shortcut}\\n\\n{solution_hi}".strip()
        question_analysis.append({
            "q_no": index, "question_id": qid, "status": status,
            "user_time_seconds": spent, "topper_time_seconds": topper_question_time,
            "avg_time_seconds": avg_question_time,
            "cohort_correct_pct": round(cohort_correct * 100 / cohort_size, 1),
            "cohort_wrong_pct": round(cohort_wrong * 100 / cohort_size, 1),
            "cohort_skipped_pct": round(cohort_skipped * 100 / cohort_size, 1),
            "running_cumulative_score": round(cumulative_score, 2), "pace_tag": pace_tag,
            "solution_en": solution_en, "solution_hi": solution_hi,
            "key_concept": concept, "shortcut_formula": shortcut,
        })

    sectional_summary = []
    for section in sections.values():
        section["score"] = round(section["score"], 2)
        section["max_score"] = round(section["max_score"], 2)
        section["accuracy"] = round(section["correct"] * 100 / max(1, section["attempted"]), 1)
        section["cutoff"] = round(section["max_score"] * 0.52, 2)
        section["time_seconds"] = int(section["time_seconds"])
        section["allocated_seconds"] = int(section["allocated_seconds"])
        sectional_summary.append(section)

    difficulty_mastery = [
        {"difficulty": name.title(), "correct_pct": round(stat["correct"] * 100 / max(1, stat["attempted"]), 1), "attempted": stat["attempted"]}
        for name, stat in difficulty_stats.items()
    ]
    radar = [
        {"axis": "Speed", "value": round(100 * min(1, average_q_time / max(1, max_time / max(1, total_questions))), 1)},
        {"axis": "Accuracy", "value": float(attempt.get("accuracy", 0))},
        {"axis": "Question Selection", "value": round(attempted * 100 / max(1, total_questions), 1)},
        {"axis": "Stamina", "value": round(sum(x["rolling_accuracy"] for x in stamina[-max(1, len(stamina)//3):]) / max(1, len(stamina[-max(1, len(stamina)//3):])), 1)},
        {"axis": "Cutoff Margin", "value": round(100 * min(1, max(0, score - cutoffs["UR"]) / max(1, cutoffs["UR"])), 1)},
    ]
    no_negative_score = score + wrong * float(test.get("marks_wrong", test.get("negative", 0.66)))
    what_if = {
        "score": round(no_negative_score, 2),
        "score_gain": round(no_negative_score - score, 2),
        "rank": max(1, rank - min(wrong, rank - 1)),
    }

    weak_chapters, strong_chapters, uncategorized_chapters = [], [], []
    for chapter, stat in chapter_stats.items():
        stat["correct_pct"] = round(stat["correct"] * 100 / max(1, stat["attempted"]), 1)
        stat["question_bubbles"] = sorted(stat["question_bubbles"], key=lambda b: b["q_no"])
        if chapter == "Uncategorized":
            uncategorized_chapters.append(stat)
        elif stat["correct_pct"] < 50:
            weak_chapters.append(stat)
        elif stat["correct_pct"] >= 75:
            strong_chapters.append(stat)
        else:
            uncategorized_chapters.append(stat)

    manual_cutoffs = test.get("cutoffs") or {}
    cutoffs = _smart_cutoffs(max_score)
    if isinstance(manual_cutoffs, dict):
        for category in cutoffs:
            value = manual_cutoffs.get(category)
            if value is not None and float(value) > 0:
                cutoffs[category] = round(float(value), 2)
    cutoff_gap = round(score - cutoffs["UR"], 2)

    real_attempts = cohort_attempts
    real_scores = [float(a.get("score", 0)) for a in real_attempts]
    baseline_count = 120 if len(real_scores) < 25 else 0
    baseline_scores = [round(max_score * (0.30 + ((i * 37) % 58) / 100), 2) for i in range(baseline_count)]
    all_scores = real_scores + baseline_scores
    rank = 1 + sum(1 for value in all_scores if value > score)
    total_participants = len(all_scores) or 1
    below = sum(1 for value in all_scores if value < score)
    percentile = round(below * 100 / max(1, total_participants - 1), 2)
    topper_score = max(all_scores, default=score)
    average_score = round(sum(all_scores) / max(1, len(all_scores)), 2)
    average_accuracy = round(sum(float(a.get("accuracy", 0)) for a in real_attempts) / max(1, len(real_attempts)), 1)
    average_time = round(sum(int(a.get("time_taken_seconds", 0)) for a in real_attempts) / max(1, len(real_attempts)))
    topper_attempt = max(real_attempts, key=lambda a: float(a.get("score", 0)), default=None)
    topper_accuracy = float(topper_attempt.get("accuracy", 0)) if topper_attempt else 82.0
    topper_correct = int(topper_attempt.get("correct", 0)) if topper_attempt else int(total_questions * 0.82)
    topper_wrong = int(topper_attempt.get("wrong", 0)) if topper_attempt else int(total_questions * 0.12)
    topper_time = int(topper_attempt.get("time_taken_seconds", max_time * 0.82)) if topper_attempt else int(max_time * 0.82)

    bucket_width = max(5.0, round(max_score / 10, 2))
    buckets: dict[str, int] = {}
    for value in all_scores:
        lower = int((value + 20) // bucket_width * bucket_width - 20)
        upper = lower + bucket_width
        label = f"{lower}–{upper}"
        buckets[label] = buckets.get(label, 0) + 1
    distribution = [{"label": label, "count": count} for label, count in sorted(buckets.items(), key=lambda item: float(item[0].split("–")[0]))]

    compare_sections = {}
    for section in sectional_summary:
        name = section["name"]
        compare_sections[name] = {
            "you": {
                "score": section["score"], "accuracy": section["accuracy"],
                "correct": section["correct"], "wrong": section["wrong"],
                "time_seconds": section["time_seconds"],
            },
            "topper": {
                "score": round(section["max_score"] * 0.92, 2),
                "accuracy": 92.0, "correct": section["total"],
                "wrong": 0, "time_seconds": int(section["allocated_seconds"] * 0.82),
            },
            "average": {
                "score": round(section["max_score"] * 0.65, 2),
                "accuracy": 65.0, "correct": int(section["total"] * 0.65),
                "wrong": int(section["total"] * 0.25),
                "time_seconds": int(section["allocated_seconds"]),
            },
        }

    return {
        "overall": {
            "score": score, "max_score": max_score, "rank": rank,
            "total_participants": total_participants, "percentile": percentile,
            "attempted": attempted, "total_questions": total_questions,
            "correct": correct, "wrong": wrong, "unattempted": unattempted,
            "accuracy": float(attempt.get("accuracy", 0)),
            "total_time_seconds": total_time, "max_time_seconds": max_time,
        },
        "cutoffs": cutoffs,
        "cutoff_gap": cutoff_gap,
        "sectional_summary": sectional_summary,
        "weak_chapters": weak_chapters,
        "strong_chapters": strong_chapters,
        "uncategorized_chapters": uncategorized_chapters,
        "question_bubbles": bubbles,
        "compare": {
            "overall": {
                "you": {"score": score, "accuracy": float(attempt.get("accuracy", 0)), "correct": correct, "wrong": wrong, "time_seconds": total_time},
                "topper": {"score": topper_score, "accuracy": topper_accuracy, "correct": topper_correct, "wrong": topper_wrong, "time_seconds": topper_time},
                "average": {"score": average_score, "accuracy": average_accuracy, "correct": int(total_questions * average_accuracy / 100), "wrong": int(total_questions * (100 - average_accuracy) / 100), "time_seconds": average_time},
            },
            "sections": compare_sections,
        },
        "distribution": distribution,
        "rank_marker": {"rank": rank, "score": score, "position_pct": round(100 * (1 - (rank - 1) / max(1, total_participants)), 2)},
        "time_trap_questions": time_traps,
        "silly_mistakes": silly_mistakes,
        "accuracy_vs_speed_quadrant": quadrant,
        "difficulty_mastery": difficulty_mastery,
        "readiness_radar": radar,
        "what_if": what_if,
        "question_pace": pace,
        "question_analysis": question_analysis,
        "chapter_mastery": list(chapter_stats.values()),
        "stamina_curve": stamina,
        "ai_study_plan": [
            "Revisit weak chapters and solve 10 fresh questions from each.",
            "Practice long-duration questions with a 90-second timer.",
            "Review silly mistakes immediately after each mock.",
        ],
    }


@app.get("/api/tests/attempts/{attempt_id}/analytics")
async def get_test_attempt_analytics(attempt_id: str, user: dict = Depends(_require_user)):
    attempt = await db.test_attempts.find_one({"id": attempt_id, "user_id": user["id"]})
    if not attempt:
        raise HTTPException(status_code=404, detail="attempt not found")
    return await _build_test_attempt_analytics(attempt, user["id"])


@app.post("/api/tests/{test_id}/submit")
async def submit_test_with_analytics(test_id: str, body: TestAnalyticsSubmit, request: Request, user: dict = Depends(_require_user)):
    scope = await content_scope(request.headers.get("origin") or request.headers.get("x-tenant-host") or request.headers.get("host"))
    test_query = {"id": test_id} if not scope else {"$and": [{"id": test_id}, scope]}
    if not await db.tests.find_one(test_query):
        raise HTTPException(404, "test not found")
    from routers.tests import submit_test
    from models.content import TestSubmit
    old_result = await submit_test(test_id, TestSubmit(answers=body.answers, time_taken_seconds=body.time_taken_seconds, answer_key_map=body.answer_key_map, client_attempt_id=body.client_attempt_id), request, user)
    if body.question_time_seconds:
        await db.test_attempts.update_one(
            {"id": old_result.id, "test_id": test_id, "user_id": user["id"]},
            {"$set": {"question_time_seconds": body.question_time_seconds}},
        )
    attempt = await db.test_attempts.find_one({"id": old_result.id, "test_id": test_id, "user_id": user["id"]})
    test = await db.tests.find_one(test_query) or {}
    from routers.coins import _award, _settings
    rules = await _settings()
    if test.get("source_reel_id") and len(test.get("question_ids") or []) == 5:
        await _award(str(user["id"]), int(rules["quiz_complete_coins"]), f"Completed a 5-question Reel Quiz: {test.get('title', test_id)}", "reel_quiz", f"reel_quiz:{user['id']}:{old_result.id}")
    elif str(test.get("kind", "")).lower() in {"mock", "nta", "cbt"} or test.get("is_full_mock") is True or (test.get("kind") == "full" and test.get("cbt_enabled") is True):
        await _award(str(user["id"]), int(rules["mock_test_coins"]), f"Completed CBT mock: {test.get('title', test_id)}", "mock_test", f"mock_test:{user['id']}:{old_result.id}")
    analytics = await _build_test_attempt_analytics(attempt or {}, user["id"])
    return {**old_result.model_dump(mode="json"), "analytics": analytics}


@app.get("/api/site-settings")
async def get_public_site_settings():
    from fastapi.responses import JSONResponse
    doc = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "key": 0}) or {}
    from auth_providers import get_auth_config
    auth_config = await get_auth_config(db)
    return JSONResponse(
        content=_public_site_settings_response(doc, await _apk_download_count(), auth_config),
        headers={"Cache-Control": "no-store"},
    )


@app.post("/api/ecosystem/leads")
async def create_ecosystem_lead(
    body: EcosystemLeadIn,
    user: dict | None = Depends(_current_user_optional),
):
    phone = body.phone.strip()
    if not re.fullmatch(r"[0-9+() -]{8,24}", phone) or len(re.sub(r"\D", "", phone)) < 8:
        raise HTTPException(422, "Enter a valid contact phone number")
    email = body.email.strip().lower()
    if email and not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        raise HTTPException(422, "Enter a valid email address")
    lead = {
        "id": str(uuid.uuid4()),
        "brand": body.brand,
        "lead_type": body.lead_type,
        "name": body.name.strip(),
        "phone": phone,
        "email": email,
        "city": body.city.strip(),
        "organization": body.organization.strip(),
        "details": body.details.strip(),
        "status": "New",
        "user_id": str(user.get("id", "")) if user else "",
        "created_at": datetime.now(timezone.utc).isoformat(),
        "source_page": f"/ecosystem/{body.brand}",
    }
    await db.ecosystem_leads.insert_one(lead)
    return {"ok": True, "lead_id": lead["id"], "status": lead["status"]}


@app.get("/api/admin/ecosystem/leads")
async def admin_ecosystem_leads(_admin: dict = Depends(_require_super_admin)):
    leads = await db.ecosystem_leads.find({}, {"_id": 0}).sort("created_at", -1).to_list(2000)
    return {"leads": jsonable_encoder(leads)}


@app.put("/api/admin/ecosystem/leads")
async def update_ecosystem_lead_status(
    body: EcosystemLeadStatusIn,
    _admin: dict = Depends(_require_super_admin),
):
    result = await db.ecosystem_leads.update_one(
        {"id": body.lead_id},
        {"$set": {"status": body.status, "updated_at": datetime.now(timezone.utc).isoformat()}},
    )
    if not result.matched_count:
        raise HTTPException(404, "Ecosystem lead not found")
    return {"ok": True, "lead_id": body.lead_id, "status": body.status}


async def _print_publish_settings() -> dict:
    saved = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "print_publish": 1}) or {}
    configured = saved.get("print_publish")
    configured = configured if isinstance(configured, dict) else {}
    settings = {**PRINT_PUBLISH_DEFAULTS, **configured}
    settings["rates"] = {
        size: {**PRINT_PUBLISH_DEFAULTS["rates"][size], **(configured.get("rates", {}).get(size) or {})}
        for size in ("A5", "B5", "A4")
    }
    return settings


async def _print_catalog() -> dict:
    saved = await db.print_catalog.find_one({"key": "main"}, {"_id": 0, "categories": 1})
    if not saved:
        catalog = clone_print_catalog()
        await db.print_catalog.update_one(
            {"key": "main"},
            {"$setOnInsert": {**catalog, "key": "main", "updated_at": datetime.now(timezone.utc)}},
            upsert=True,
        )
        saved = await db.print_catalog.find_one({"key": "main"}, {"_id": 0, "categories": 1})
    categories = saved.get("categories", []) if saved else []
    return {"categories": categories if isinstance(categories, list) else []}


@app.get("/api/print/catalog")
async def get_print_catalog():
    catalog = await _print_catalog()
    return {
        "categories": [
            {
                **category,
                "services": [
                    service for service in category.get("services", [])
                    if service.get("active", True)
                ],
            }
            for category in catalog["categories"]
            if category.get("active", True)
        ]
    }


@app.get("/api/print/settings")
async def get_print_publish_settings():
    return await _print_publish_settings()


def _calculate_print_quote(body: PrintQuoteIn, settings: dict) -> dict:
    if body.paper_gsm not in {70, 80, 90, 100, 300}:
        raise HTTPException(422, "paper_gsm must be 70, 80, 90, 100 or 300")
    if body.pincode and not re.fullmatch(r"\d{6}", body.pincode):
        raise HTTPException(422, "pincode must be a 6-digit Indian PIN code")
    service = None
    if body.service_slug:
        service = next(
            (
                service
                for category in settings.get("catalog", {}).get("categories", [])
                for service in category.get("services", [])
                if service.get("slug") == body.service_slug and service.get("active", True)
            ),
            None,
        )
        if not service:
            raise HTTPException(422, "Choose an active print service")
    rate_key = "colour_per_page" if body.print_mode == "colour" else "bw_per_page"
    if service and service.get("rate_unit") == "item":
        page_rate = float(service.get("base_rate", 0))
        gsm_multiplier = 1.0
        printing = page_rate * body.quantity
    else:
        if service:
            configured_rate = service.get(rate_key)
            page_rate = float(
                configured_rate
                if configured_rate is not None
                else service.get("base_rate", 0)
            )
        else:
            size_rates = settings["rates"].get(body.size) or {}
            page_rate = float(size_rates.get(rate_key, 0))
        gsm_multiplier = float(settings["gsm_multipliers"].get(str(body.paper_gsm), 1))
        printing = page_rate * body.pages * gsm_multiplier * body.quantity
    finishing_per_copy = (
        float(settings["binding_cost"].get(body.binding, 0))
        + float(settings["lamination_cost"].get(body.lamination, 0))
    )
    finishing = finishing_per_copy * body.quantity
    slabs = sorted(settings.get("quantity_slabs", []), key=lambda slab: int(slab.get("min_qty", 1)))
    discount_pct = max(
        (float(slab.get("discount_pct", 0)) for slab in slabs if body.quantity >= int(slab.get("min_qty", 1))),
        default=0,
    )
    subtotal = printing + finishing
    bulk_discount = round(subtotal * min(max(discount_pct, 0), 100) / 100, 2)
    discounted_subtotal = subtotal - bulk_discount
    shipping_rules = settings.get("shipping_rules") or []
    matching_shipping_rules = [
        rule for rule in shipping_rules
        if not rule.get("pin_prefix") or body.pincode.startswith(str(rule.get("pin_prefix", "")))
    ]
    shipping_rule = max(matching_shipping_rules, key=lambda rule: len(str(rule.get("pin_prefix", ""))), default={})
    shipping_base = float(shipping_rule.get("base_fee", settings.get("shipping_base", 0)))
    shipping_per_copy = float(shipping_rule.get("per_copy_fee", settings.get("shipping_per_copy", 0)))
    shipping = shipping_base + shipping_per_copy * body.quantity
    coin_limit = discounted_subtotal * min(max(float(settings.get("max_coin_discount_pct", 0)), 0), 100) / 100
    coin_value = min(
        body.coins_to_redeem * max(float(settings.get("coin_discount_per_coin", 0)), 0),
        coin_limit,
        discounted_subtotal,
    )
    taxable = max(0, discounted_subtotal - coin_value) + shipping
    gst = round(taxable * min(max(float(settings.get("gst_pct", 0)), 0) / 100, 1), 2)
    total = round(taxable + gst, 2)
    return {
        "size": body.size,
        "service_slug": body.service_slug,
        "service_name": str(service.get("name", "")) if service else "",
        "rate_unit": str(service.get("rate_unit", "page")) if service else "page",
        "pages": body.pages,
        "quantity": body.quantity,
        "print_mode": body.print_mode,
        "paper_gsm": body.paper_gsm,
        "binding": body.binding,
        "lamination": body.lamination,
        "pincode": body.pincode,
        "shipping_rule": str(shipping_rule.get("label", "Standard")),
        "page_rate": page_rate,
        "printing_cost": round(printing, 2),
        "finishing_cost": round(finishing, 2),
        "bulk_discount_pct": discount_pct,
        "bulk_discount": round(bulk_discount, 2),
        "shipping": round(shipping, 2),
        "coins_discount": round(coin_value, 2),
        "gst_pct": float(settings.get("gst_pct", 0)),
        "gst": gst,
        "total": total,
    }


@app.post("/api/print/calculate-quote")
async def calculate_print_quote(body: PrintQuoteIn, user: dict | None = Depends(_current_user_optional)):
    if body.coins_to_redeem:
        if not user:
            raise HTTPException(401, "Sign in to redeem KapaCoins")
        wallet = await db.coin_wallets.find_one({"user_id": str(user["id"])}, {"_id": 0, "balance": 1}) or {}
        if body.coins_to_redeem > int(wallet.get("balance", 0)):
            raise HTTPException(400, "Not enough KapaCoins")
    settings = await _print_publish_settings()
    settings["catalog"] = await _print_catalog()
    return _calculate_print_quote(body, settings)


def _is_allowed_print_file_url(value: str) -> bool:
    parsed = urlparse(value.strip())
    host = (parsed.hostname or "").lower().rstrip(".")
    allowed = (
        host == "drive.google.com"
        or host.endswith(".drive.google.com")
        or host == "dropbox.com"
        or host.endswith(".dropbox.com")
        or host == "1drv.ms"
        or host.endswith(".sharepoint.com")
        or host.endswith(".onedrive.live.com")
    )
    return parsed.scheme == "https" and bool(host) and allowed and not parsed.username and not parsed.password


@app.post("/api/print/orders")
async def create_print_order(body: PrintOrderIn, request: Request, user: dict | None = Depends(_current_user_optional)):
    if not _is_allowed_print_file_url(body.cloud_file_url):
        raise HTTPException(422, detail="Use a shareable Google Drive, Dropbox or OneDrive link")
    if body.payment_mode == "razorpay" and not user:
        raise HTTPException(401, "Sign in to pay online")
    if body.quote.coins_to_redeem and not user:
        raise HTTPException(401, "Sign in to redeem KapaCoins")
    if body.payment_mode == "bulk_invoice" and body.quote.coins_to_redeem:
        raise HTTPException(422, "KapaCoins can be applied to Razorpay checkout, not a bulk invoice request")
    if user and body.quote.coins_to_redeem:
        wallet = await db.coin_wallets.find_one({"user_id": str(user["id"])}, {"_id": 0, "balance": 1}) or {}
        if body.quote.coins_to_redeem > int(wallet.get("balance", 0)):
            raise HTTPException(400, "Not enough KapaCoins")
    settings = await _print_publish_settings()
    settings["catalog"] = await _print_catalog()
    quote = _calculate_print_quote(body.quote, settings)
    order_id = f"KGPRINT-{datetime.now(timezone.utc):%y%m%d}-{uuid.uuid4().hex[:8].upper()}"
    order = {
        "id": str(uuid.uuid4()),
        "order_id": order_id,
        "status": "pending_payment" if body.payment_mode == "razorpay" else "pending_invoice",
        "payment_mode": body.payment_mode,
        "customer_name": body.customer_name.strip(),
        "phone": body.phone.strip(),
        "institute_name": body.institute_name.strip(),
        "cloud_file_url": body.cloud_file_url.strip(),
        "quote": quote,
        "quote_input": body.quote.model_dump(),
        "user_id": str(user.get("id", "")) if user else "",
        "created_at": datetime.now(timezone.utc),
    }
    await db.print_publish_orders.insert_one(order)
    settings = await _print_publish_settings()
    whatsapp_number = re.sub(r"\D", "", str(settings.get("production_whatsapp_number", "")))
    specs = f"{quote['size']}, {quote['pages']} pages, {quote['quantity']} copies, {quote['print_mode']}"
    message = (
        f"Print order {order_id}%0AInstitute: {quote_plus(body.institute_name or body.customer_name)}"
        f"%0ASpecs: {quote_plus(specs)}%0AFile: {quote_plus(body.cloud_file_url.strip())}"
    )
    return {
        "order_id": order_id,
        "status": order["status"],
        "payment_mode": body.payment_mode,
        "quote": quote,
        "whatsapp_url": f"https://wa.me/{whatsapp_number}?text={message}" if whatsapp_number else "",
    }


@app.get("/api/print/orders/track")
async def track_print_order(order_id: str, phone: str):
    normalized_order_id = order_id.strip().upper()
    normalized_phone = re.sub(r"\D", "", phone)
    if not re.fullmatch(r"KGPRINT-\d{6}-[A-F0-9]{8}", normalized_order_id) or not 8 <= len(normalized_phone) <= 15:
        raise HTTPException(404, "Print order not found")
    order = await db.print_publish_orders.find_one(
        {"order_id": normalized_order_id},
        {"_id": 0, "phone": 1, "status": 1, "created_at": 1, "quote.quantity": 1, "quote.total": 1},
    )
    saved_phone = re.sub(r"\D", "", str((order or {}).get("phone", "")))
    if not order or not hmac.compare_digest(saved_phone, normalized_phone):
        raise HTTPException(404, "Print order not found")
    return {
        "order_id": normalized_order_id,
        "status": str(order.get("status", "pending_review")),
        "created_at": order.get("created_at"),
        "quantity": int(order.get("quote", {}).get("quantity", 0)),
        "total": float(order.get("quote", {}).get("total", 0)),
    }


@app.post("/api/print/orders/{order_id}/checkout")
async def create_print_payment(order_id: str, user: dict = Depends(_require_user)):
    order = await db.print_publish_orders.find_one({
        "order_id": order_id,
        "user_id": str(user["id"]),
        "payment_mode": "razorpay",
        "status": "pending_payment",
    })
    if not order:
        raise HTTPException(404, "pending online print order not found")
    amount_paise = int(round(float(order["quote"]["total"]) * 100))
    coins_to_redeem = int(order.get("quote_input", {}).get("coins_to_redeem", 0))
    if coins_to_redeem:
        wallet = await db.coin_wallets.find_one({"user_id": str(user["id"])}, {"_id": 0, "balance": 1}) or {}
        if coins_to_redeem > int(wallet.get("balance", 0)):
            raise HTTPException(400, "Not enough KapaCoins")
    if amount_paise <= 0:
        if not coins_to_redeem:
            raise HTTPException(422, "Print order total must be greater than zero")
        from routers.coins import _spend
        await _spend(str(user["id"]), coins_to_redeem, f"Print order {order_id}", "print_publish", f"print_order:{order_id}")
        await db.print_publish_orders.update_one({"order_id": order_id, "status": "pending_payment"}, {"$set": {"status": "paid", "payment_id": "kapacoins", "paid_at": datetime.now(timezone.utc)}})
        return {"mode": "coins", "order_id": order_id, "amount": 0}
    from lib.pay_settings import razorpay_creds
    from lib.razorpay import live_creds, rzp
    credentials = await razorpay_creds()
    if credentials.usable and credentials.demo:
        await db.print_publish_orders.update_one({"order_id": order_id}, {"$set": {"checkout_mode": "demo"}})
        return {"mode": "demo", "order_id": order_id, "amount": amount_paise}
    credentials = await live_creds()
    if order.get("razorpay_order_id"):
        return {
            "mode": "order",
            "key_id": credentials.key_id,
            "order_id": order["razorpay_order_id"],
            "amount": amount_paise,
            "name": f"Print order {order_id}",
            "prefill_name": str(user.get("name", "")),
            "prefill_email": str(user.get("email", "")),
            "prefill_contact": str(user.get("phone", "")),
        }
    remote_order = await rzp(
        "POST",
        "/orders",
        {
            "amount": amount_paise,
            "currency": "INR",
            "receipt": order_id[:40],
            "notes": {"print_order_id": order_id, "user_id": str(user["id"])},
        },
        creds=credentials,
    )
    if coins_to_redeem and not order.get("coins_reserved"):
        from routers.coins import _spend
        await _spend(str(user["id"]), coins_to_redeem, f"Print order {order_id}", "print_publish", f"print_order:{order_id}")
    await db.print_publish_orders.update_one(
        {"order_id": order_id, "status": "pending_payment"},
        {"$set": {
            "razorpay_order_id": remote_order["id"],
            "payment_amount_paise": amount_paise,
            "coins_reserved": bool(coins_to_redeem),
        }},
    )
    return {
        "mode": "order",
        "key_id": credentials.key_id,
        "order_id": remote_order["id"],
        "amount": amount_paise,
        "name": f"Print order {order_id}",
        "prefill_name": str(user.get("name", "")),
        "prefill_email": str(user.get("email", "")),
        "prefill_contact": str(user.get("phone", "")),
    }


@app.post("/api/print/orders/{order_id}/cancel-checkout")
async def cancel_print_checkout(order_id: str, user: dict = Depends(_require_user)):
    order = await db.print_publish_orders.find_one({
        "order_id": order_id,
        "user_id": str(user["id"]),
        "status": "pending_payment",
        "payment_mode": "razorpay",
    })
    if not order:
        raise HTTPException(404, "pending print checkout not found")
    if order.get("razorpay_order_id"):
        from lib.razorpay import live_creds, rzp
        credentials = await live_creds()
        payments = await rzp("GET", f"/orders/{order['razorpay_order_id']}/payments", creds=credentials)
        if any(payment.get("status") in {"authorized", "captured"} for payment in payments.get("items", [])):
            raise HTTPException(409, "Payment may have completed; verify it before cancelling")
    if order.get("coins_reserved"):
        from routers.coins import _award
        await _award(
            str(user["id"]),
            int(order.get("quote_input", {}).get("coins_to_redeem", 0)),
            f"Coin release for cancelled print checkout {order_id}",
            "print_publish_refund",
            f"print_order_cancel_refund:{order_id}",
        )
    changed = await db.print_publish_orders.update_one(
        {"order_id": order_id, "status": "pending_payment"},
        {"$set": {"status": "cancelled", "coins_reserved": False, "cancelled_at": datetime.now(timezone.utc)}},
    )
    if not changed.modified_count:
        raise HTTPException(409, "Print checkout was already completed")
    await db.abandoned_checkouts.update_one({"checkout_id": order_id}, {"$set": {"checkout_id": order_id, "user_id": str(user["id"]), "partner_id": str(order.get("partner_id", "")), "kind": "print", "item_id": str(order.get("service_slug", "")), "item_title": str(order.get("service_name", "Print service")), "contact_name": str(order.get("customer_name", "")), "email": str(order.get("email", "")), "phone": str(order.get("phone", "")), "status": "open", "created_at": datetime.now(timezone.utc)}}, upsert=True)
    return {"order_id": order_id, "status": "cancelled"}


@app.post("/api/print/orders/confirm-demo")
async def confirm_print_demo_payment(order_id: str, user: dict = Depends(_require_user)):
    from lib.pay_settings import razorpay_creds
    credentials = await razorpay_creds()
    if not (credentials.usable and credentials.demo):
        raise HTTPException(403, "Demo payments are off — real Razorpay keys are active")
    order = await db.print_publish_orders.find_one({
        "order_id": order_id,
        "user_id": str(user["id"]),
        "status": "pending_payment",
        "checkout_mode": "demo",
    })
    if not order:
        raise HTTPException(404, "pending demo print order not found")
    coins_to_redeem = int(order.get("quote_input", {}).get("coins_to_redeem", 0))
    if coins_to_redeem and not order.get("coins_reserved"):
        from routers.coins import _spend
        await _spend(str(user["id"]), coins_to_redeem, f"Print order {order_id}", "print_publish", f"print_order:{order_id}")
    await db.print_publish_orders.update_one(
        {"order_id": order_id, "status": "pending_payment"},
        {"$set": {"status": "paid", "payment_id": f"demo_{uuid.uuid4().hex[:16]}", "paid_at": datetime.now(timezone.utc)}},
    )
    return {"order_id": order_id, "status": "paid", "demo": True}


@app.post("/api/print/orders/verify-payment")
async def verify_print_payment(body: PrintPaymentVerifyIn, user: dict = Depends(_require_user)):
    from lib.razorpay import live_creds, rzp, valid_signature
    credentials = await live_creds()
    order = await db.print_publish_orders.find_one({
        "razorpay_order_id": body.razorpay_order_id,
        "user_id": str(user["id"]),
        "status": "pending_payment",
    })
    if not order:
        already_paid = await db.print_publish_orders.find_one({
            "razorpay_order_id": body.razorpay_order_id,
            "user_id": str(user["id"]),
            "status": "paid",
            "payment_id": body.razorpay_payment_id,
        }, {"_id": 0, "order_id": 1, "status": 1})
        if already_paid:
            return already_paid
        raise HTTPException(404, "pending Razorpay print order not found")
    if not valid_signature(credentials, f"{body.razorpay_order_id}|{body.razorpay_payment_id}", body.razorpay_signature):
        raise HTTPException(400, "Invalid payment signature")
    payment = await rzp("GET", f"/payments/{body.razorpay_payment_id}", creds=credentials)
    if payment.get("order_id") != order["razorpay_order_id"] or payment.get("amount") != order["payment_amount_paise"]:
        raise HTTPException(400, "Payment does not match the print order")
    if payment.get("status") == "authorized":
        payment = await rzp("POST", f"/payments/{payment['id']}/capture", {"amount": order["payment_amount_paise"], "currency": "INR"}, creds=credentials)
    if payment.get("status") != "captured":
        raise HTTPException(409, "Payment is not complete yet")
    coins_to_redeem = int(order.get("quote_input", {}).get("coins_to_redeem", 0))
    if coins_to_redeem and not order.get("coins_reserved"):
        from routers.coins import _spend
        await _spend(str(user["id"]), coins_to_redeem, f"Print order {order['order_id']}", "print_publish", f"print_order:{order['order_id']}")
    changed = await db.print_publish_orders.update_one(
        {"order_id": order["order_id"], "status": "pending_payment"},
        {"$set": {"status": "paid", "payment_id": payment["id"], "paid_at": datetime.now(timezone.utc)}},
    )
    if not changed.modified_count:
        raise HTTPException(409, "Print order payment was already processed")
    return {"order_id": order["order_id"], "status": "paid"}


class PrintPartnerApplicationIn(BaseModel):
    institute_name: str = Field(min_length=2, max_length=160)
    contact_name: str = Field(min_length=2, max_length=120)
    email: str = Field(min_length=5, max_length=254)
    phone: str = Field(min_length=8, max_length=24)
    storefront_url: str = Field(default="", max_length=2000)
    services: list[str] = Field(default_factory=list, max_length=30)


@app.post("/api/print/partners/apply")
async def apply_print_partner(body: PrintPartnerApplicationIn, user: dict | None = Depends(_current_user_optional)):
    if body.storefront_url and not body.storefront_url.strip().lower().startswith("https://"):
        raise HTTPException(422, "storefront_url must use HTTPS")
    application_id = str(uuid.uuid4())
    await db.print_partner_applications.insert_one({
        "id": application_id,
        **body.model_dump(),
        "email": body.email.strip().lower(),
        "user_id": str(user.get("id", "")) if user else "",
        "status": "pending",
        "created_at": datetime.now(timezone.utc),
    })
    return {"application_id": application_id, "status": "pending"}


@app.get("/api/print/partner/me")
async def get_print_partner_profile(user: dict = Depends(_require_user)):
    query = {"$or": [{"user_id": str(user["id"])}, {"email": str(user.get("email", "")).lower()}]}
    application = await db.print_partner_applications.find_one(query, {"_id": 0}, sort=[("created_at", -1)])
    if (
        application
        and application.get("status") == "approved"
        and not application.get("user_id")
        and str(application.get("email", "")).lower() == str(user.get("email", "")).lower()
        and user.get("is_verified") is True
        and user.get("email_verified") is True
    ):
        await db.users.update_one({"id": str(user["id"])}, {"$set": {"role": "partner", "partner_type": "print_publish", "print_partner_application_id": application["id"]}})
        await db.print_partner_applications.update_one({"id": application["id"]}, {"$set": {"user_id": str(user["id"])}})
        application["user_id"] = str(user["id"])
    return {"application": application}


class PrintPartnerProfileIn(BaseModel):
    storefront_url: str = Field(default="", max_length=2000)
    upi_id: str = Field(default="", max_length=120)


@app.put("/api/print/partner/profile")
async def update_print_partner_profile(body: PrintPartnerProfileIn, user: dict = Depends(_require_user)):
    query = {"$or": [{"user_id": str(user["id"])}, {"email": str(user.get("email", "")).lower()}]}
    application = await db.print_partner_applications.find_one(query)
    if not application or application.get("status") != "approved":
        raise HTTPException(403, "approved Print & Publish partner account required")
    storefront_url = body.storefront_url.strip()
    if storefront_url and not storefront_url.lower().startswith("https://"):
        raise HTTPException(422, "storefront_url must use HTTPS")
    upi_id = body.upi_id.strip()
    if upi_id and not re.fullmatch(r"[A-Za-z0-9._-]{2,100}@[A-Za-z0-9.-]{2,50}", upi_id):
        raise HTTPException(422, "Enter a valid UPI ID")
    await db.print_partner_applications.update_one(
        {"id": application["id"]},
        {"$set": {"storefront_url": storefront_url, "upi_id": upi_id, "profile_updated_at": datetime.now(timezone.utc), "user_id": str(user["id"])}},
    )
    return {"ok": True, "storefront_url": storefront_url, "upi_id": upi_id}


@app.put("/api/admin/print-publish/settings")
async def update_print_publish_settings(updates: dict, admin: dict = Depends(_require_super_admin)):
    supported_keys = set(PRINT_PUBLISH_DEFAULTS)
    if set(updates) - supported_keys:
        raise HTTPException(422, "Unsupported print setting")
    allowed_numbers = {
        "shipping_base": (0, 50000),
        "shipping_per_copy": (0, 5000),
        "gst_pct": (0, 100),
        "coin_discount_per_coin": (0, 1000),
        "max_coin_discount_pct": (0, 100),
    }
    current = await _print_publish_settings()
    merged = {**current, **updates}
    if "production_whatsapp_number" in updates:
        number = re.sub(r"\D", "", str(updates["production_whatsapp_number"]))
        if number and not 8 <= len(number) <= 15:
            raise HTTPException(422, "production_whatsapp_number must contain 8–15 digits")
        merged["production_whatsapp_number"] = number
    for key, (minimum, maximum) in allowed_numbers.items():
        if key in updates:
            try:
                value = float(updates[key])
            except (TypeError, ValueError) as exc:
                raise HTTPException(422, f"{key} must be numeric") from exc
            if not minimum <= value <= maximum:
                raise HTTPException(422, f"{key} must be between {minimum} and {maximum}")
            merged[key] = value
    if "rates" in updates:
        rates = updates["rates"]
        if not isinstance(rates, dict) or set(rates) - {"A5", "B5", "A4"}:
            raise HTTPException(422, "rates must contain A5, B5 and/or A4 rate objects")
        for size, values in rates.items():
            if not isinstance(values, dict) or set(values) - {"bw_per_page", "colour_per_page"}:
                raise HTTPException(422, f"Invalid rate fields for {size}")
            for key, value in values.items():
                if not isinstance(value, (int, float)) or not 0 <= value <= 10000:
                    raise HTTPException(422, f"{size}.{key} must be between 0 and 10000")
        merged["rates"] = {size: {**current["rates"][size], **rates.get(size, {})} for size in ("A5", "B5", "A4")}
    for key, valid_keys in (
        ("gsm_multipliers", {"70", "80", "90", "100", "300"}),
        ("binding_cost", {"none", "staple", "perfect", "spiral"}),
        ("lamination_cost", {"none", "cover", "both_sides"}),
    ):
        if key in updates:
            values = updates[key]
            if not isinstance(values, dict) or set(values) - valid_keys:
                raise HTTPException(422, f"Invalid {key} values")
            minimum = 0.01 if key == "gsm_multipliers" else 0
            if any(not isinstance(value, (int, float)) or not minimum <= value <= 50000 for value in values.values()):
                raise HTTPException(422, f"{key} values are outside allowed limits")
            merged[key] = {**current[key], **values}
    if "quantity_slabs" in updates:
        slabs = updates["quantity_slabs"]
        if not isinstance(slabs, list) or len(slabs) > 50:
            raise HTTPException(422, "quantity_slabs must contain at most 50 rows")
        validated_slabs = []
        for slab in slabs:
            if not isinstance(slab, dict):
                raise HTTPException(422, "Each quantity slab must be an object")
            try:
                minimum_quantity = int(slab.get("min_qty", 0))
                discount = float(slab.get("discount_pct", -1))
            except (TypeError, ValueError) as exc:
                raise HTTPException(422, "Invalid quantity slab values") from exc
            if not 1 <= minimum_quantity <= 5000 or not 0 <= discount <= 100:
                raise HTTPException(422, "Quantity slab quantity or discount is outside allowed limits")
            validated_slabs.append({"min_qty": minimum_quantity, "discount_pct": discount})
        merged["quantity_slabs"] = sorted(validated_slabs, key=lambda slab: slab["min_qty"])
    if "shipping_rules" in updates:
        rules = updates["shipping_rules"]
        if not isinstance(rules, list) or not rules or len(rules) > 100:
            raise HTTPException(422, "shipping_rules must contain 1–100 rules")
        validated_rules = []
        for rule in rules:
            if not isinstance(rule, dict):
                raise HTTPException(422, "Each shipping rule must be an object")
            prefix = str(rule.get("pin_prefix", ""))
            if prefix and not re.fullmatch(r"\d{1,5}", prefix):
                raise HTTPException(422, "Shipping PIN prefixes must contain 1–5 digits")
            try:
                base_fee = float(rule.get("base_fee", 0))
                per_copy_fee = float(rule.get("per_copy_fee", 0))
            except (TypeError, ValueError) as exc:
                raise HTTPException(422, "Shipping fees must be numeric") from exc
            if not 0 <= base_fee <= 50000 or not 0 <= per_copy_fee <= 5000:
                raise HTTPException(422, "Shipping fees are outside allowed limits")
            validated_rules.append({
                "label": str(rule.get("label", "Shipping rule")).strip()[:80] or "Shipping rule",
                "pin_prefix": prefix,
                "base_fee": base_fee,
                "per_copy_fee": per_copy_fee,
            })
        merged["shipping_rules"] = validated_rules
    if "categories" in updates:
        categories = updates["categories"]
        if not isinstance(categories, list) or len(categories) > 100:
            raise HTTPException(422, "categories must be a list of at most 100 items")
        if any(not isinstance(item, dict) or not str(item.get("name", "")).strip() or len(str(item["name"])) > 100 for item in categories):
            raise HTTPException(422, "Each print category needs a name of at most 100 characters")
        merged["categories"] = [{"name": str(item["name"]).strip(), "tag": str(item.get("tag", ""))[:80]} for item in categories]
    await db.site_settings.update_one({"key": "main"}, {"$set": {"print_publish": merged}}, upsert=True)
    return merged


def _validate_print_catalog(payload: dict) -> dict:
    categories = payload.get("categories")
    if not isinstance(categories, list) or not categories or len(categories) > 100:
        raise HTTPException(422, "Catalog must contain 1–100 categories")
    category_ids: set[str] = set()
    service_ids: set[str] = set()
    validated_categories = []
    for category in categories:
        if not isinstance(category, dict):
            raise HTTPException(422, "Each catalog category must be an object")
        name = str(category.get("name", "")).strip()
        category_id = str(category.get("slug") or category.get("id") or "").strip().lower()
        if not name or len(name) > 120 or not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", category_id):
            raise HTTPException(422, "Each category needs a name and a valid unique slug")
        if category_id in category_ids:
            raise HTTPException(422, "Catalog category slugs must be unique")
        category_ids.add(category_id)
        services = category.get("services")
        if not isinstance(services, list) or len(services) > 1000:
            raise HTTPException(422, "Each category must contain at most 1000 services")
        icon = str(category.get("icon", "FileText")).strip()[:48] or "FileText"
        thumbnail_url = str(category.get("thumbnail_url", "")).strip()
        if thumbnail_url and not thumbnail_url.lower().startswith("https://"):
            raise HTTPException(422, "Catalog thumbnails must use HTTPS URLs")
        validated_services = []
        for service in services:
            if not isinstance(service, dict):
                raise HTTPException(422, "Each print service must be an object")
            service_name = str(service.get("name", "")).strip()
            service_id = str(service.get("slug") or service.get("id") or "").strip().lower()
            if not service_name or len(service_name) > 160 or not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", service_id):
                raise HTTPException(422, "Each service needs a name and a valid unique slug")
            if service_id in service_ids:
                raise HTTPException(422, "Print service slugs must be unique")
            service_ids.add(service_id)
            rate_unit = str(service.get("rate_unit", "page"))
            if rate_unit not in {"page", "item"}:
                raise HTTPException(422, "Service rate_unit must be page or item")
            try:
                base_rate = float(service.get("base_rate", 0))
                bw_per_page = float(service.get("bw_per_page", 0))
                colour_per_page = float(service.get("colour_per_page", 0))
            except (TypeError, ValueError) as exc:
                raise HTTPException(422, "Service rates must be numeric") from exc
            if not 0 <= base_rate <= 100000 or not 0 <= bw_per_page <= 10000 or not 0 <= colour_per_page <= 10000:
                raise HTTPException(422, "Service rates are outside allowed limits")
            service_thumbnail = str(service.get("thumbnail_url", "")).strip()
            if service_thumbnail and not service_thumbnail.lower().startswith("https://"):
                raise HTTPException(422, "Catalog thumbnails must use HTTPS URLs")
            validated_services.append({
                "id": service_id,
                "slug": service_id,
                "name": service_name,
                "icon": str(service.get("icon") or icon).strip()[:48] or icon,
                "thumbnail_url": service_thumbnail[:2000],
                "rate_unit": rate_unit,
                "base_rate": base_rate,
                "bw_per_page": bw_per_page,
                "colour_per_page": colour_per_page,
                "tag": str(service.get("tag", ""))[:100],
                "active": service.get("active") is not False,
            })
        try:
            category_rate = float(category.get("base_rate", 0))
        except (TypeError, ValueError):
            category_rate = 0
        validated_categories.append({
            "id": category_id,
            "slug": category_id,
            "name": name,
            "icon": icon,
            "thumbnail_url": thumbnail_url[:2000],
            "tag": str(category.get("tag", ""))[:100],
            "base_rate": min(max(category_rate, 0), 100000),
            "active": category.get("active") is not False,
            "services": validated_services,
        })
    return {"categories": validated_categories}


@app.get("/api/admin/print-publish/catalog")
async def admin_print_catalog(_admin: dict = Depends(_require_super_admin)):
    return await _print_catalog()


@app.put("/api/admin/print-publish/catalog")
async def update_print_catalog(payload: dict, _admin: dict = Depends(_require_super_admin)):
    catalog = _validate_print_catalog(payload)
    await db.print_catalog.update_one(
        {"key": "main"},
        {"$set": {**catalog, "updated_at": datetime.now(timezone.utc)}},
        upsert=True,
    )
    return catalog


@app.get("/api/admin/print-publish/orders")
async def admin_print_orders(_admin: dict = Depends(_require_super_admin)):
    orders = await db.print_publish_orders.find({}, {"_id": 0}).sort("created_at", -1).to_list(500)
    return jsonable_encoder(orders)


class PrintOrderStatusIn(BaseModel):
    status: str = Field(pattern=r"^(approved|rejected)$")


@app.post("/api/admin/print-publish/orders/{order_id}/status")
async def update_print_order_status(order_id: str, body: PrintOrderStatusIn, _admin: dict = Depends(_require_super_admin)):
    order = await db.print_publish_orders.find_one({"order_id": order_id, "status": {"$in": ["pending_review", "pending_invoice"]}})
    if not order:
        raise HTTPException(404, "pending print order not found")
    changed = await db.print_publish_orders.update_one(
        {"order_id": order_id, "status": order["status"]},
        {"$set": {"status": body.status, "reviewed_at": datetime.now(timezone.utc)}},
    )
    if not changed.modified_count:
        raise HTTPException(409, "print order was already reviewed")
    if body.status == "rejected" and order.get("coins_reserved") and int(order.get("quote_input", {}).get("coins_to_redeem", 0)) > 0:
        from routers.coins import _award
        await _award(
            str(order.get("user_id", "")),
            int(order["quote_input"]["coins_to_redeem"]),
            f"Refund for rejected print order {order_id}",
            "print_publish_refund",
            f"print_order_refund:{order_id}",
        )
    return {"order_id": order_id, "status": body.status}


@app.get("/api/admin/print-publish/partners")
async def admin_print_partner_applications(_admin: dict = Depends(_require_super_admin)):
    applications = await db.print_partner_applications.find({}, {"_id": 0}).sort("created_at", -1).to_list(500)
    return jsonable_encoder(applications)


@app.post("/api/admin/print-publish/partners/{application_id}/approve")
async def approve_print_partner_application(application_id: str, _admin: dict = Depends(_require_super_admin)):
    application = await db.print_partner_applications.find_one({"id": application_id})
    if not application:
        raise HTTPException(404, "print partner application not found")
    user_query = {"id": application.get("user_id")} if application.get("user_id") else {"email": application.get("email", "").lower()}
    linked_user = await db.users.find_one({**user_query, "is_verified": True, "email_verified": True}, {"_id": 0, "id": 1})
    if linked_user:
        await db.users.update_one(
            {"id": linked_user["id"]},
            {"$set": {"role": "partner", "partner_type": "print_publish", "print_partner_application_id": application_id}},
        )
    await db.print_partner_applications.update_one(
        {"id": application_id},
        {"$set": {"status": "approved", "approved_at": datetime.now(timezone.utc), "user_id": str((linked_user or {}).get("id", application.get("user_id", "")))}},
    )
    return {"application_id": application_id, "status": "approved", "account_activated": bool(linked_user)}


def _tenant_public(tenant: dict) -> dict:
    return {key: tenant.get(key) for key in ("tenant_id", "slug", "custom_domain", "brand_name", "logo_url", "primary_color", "secondary_color", "footer_text", "plan_tier", "approval_status", "domain_status", "service_status", "trial_ends_at")}


@app.get("/api/admin/site-settings")
async def get_admin_site_settings(admin: dict = Depends(_require_super_admin)):
    from fastapi.responses import JSONResponse
    doc = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "key": 0}) or {}
    from auth_providers import get_auth_config
    auth_config = await get_auth_config(db)
    response = _public_site_settings_response(doc, await _apk_download_count(), auth_config)
    response["auth_integrations"] = _admin_auth_integrations(doc, auth_config)
    response["auth_integrations"]["mode"] = "test" if auth_config.get("mode") == "testing" else "live"
    response["auth_integrations"]["production_mode_locked"] = bool(
        os.getenv("APP_ENV", "").lower() == "production"
        or os.getenv("BREVO_API_KEY", "").strip()
    )
    response["render_deploy_hook_configured"] = bool(doc.get("render_deploy_hook_url"))
    return JSONResponse(content=response, headers={"Cache-Control": "no-store"})


@app.post("/api/admin/render-deploy")
async def trigger_render_deploy(admin: dict = Depends(_require_super_admin)):
    settings = await db.site_settings.find_one(
        {"key": "main"},
        {"_id": 0, "render_deploy_hook_url": 1},
    ) or {}
    try:
        hook = _validated_render_deploy_hook(settings.get("render_deploy_hook_url"))
    except ValueError as exc:
        logger.warning("Saved Render deploy hook is invalid")
        raise HTTPException(status_code=409, detail="Saved Render deploy hook is invalid") from exc
    if not hook:
        raise HTTPException(status_code=409, detail="Configure a Render deploy hook first")

    try:
        async with httpx.AsyncClient(timeout=15, follow_redirects=False) as client:
            response = await client.post(hook)
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail="Could not reach the Render deploy hook") from exc
    if response.is_error:
        raise HTTPException(
            status_code=502,
            detail=f"Render deploy hook returned HTTP {response.status_code}",
        )
    return {"ok": True, "message": "Render deploy triggered"}


@app.get("/api/tenant/resolve")
async def resolve_tenant(request: Request, tenant: str = ""):
    origin = request.headers.get("origin", "")
    host = (urlparse(origin).hostname if origin else request.headers.get("x-tenant-host") or request.headers.get("host", "")).split(":", 1)[0].strip().lower().rstrip(".")
    slug = tenant.strip().lower()
    if not slug:
        if host.endswith(".kapaglobal.in"):
            slug = host.split(".", 1)[0]
        elif host not in {"kapaglobal.in", "www.kapaglobal.in", "localhost", "127.0.0.1"}:
            found = await db.saas_tenants.find_one({"custom_domain": host})
            slug = str(found.get("slug", "")) if found else ""
    tenant_doc = await db.saas_tenants.find_one({"slug": slug}) if slug and slug != "www" else None
    if not tenant_doc:
        return {"tenant_id": "kapaglobal", "slug": "kapaglobal", "brand_name": "KapaGlobal", "status": "main_platform", "service_status": "active"}
    status = "ready" if tenant_doc.get("approval_status") == "approved" and tenant_doc.get("service_status") == "active" else "awaiting_approval" if tenant_doc.get("approval_status") == "pending" else "rejected" if tenant_doc.get("approval_status") == "rejected" else "suspended"
    message = "Academy Under Verification — Awaiting Super Admin Approval" if status == "awaiting_approval" else "Subscription Paused — Contact Administrator" if status == "suspended" else "This academy is not available. Contact support." if status == "rejected" else ""
    return {**_tenant_public(tenant_doc), "status": status, "message": message}


@app.post("/api/saas/tenants")
@app.post("/api/partner/tenants")
async def create_saas_tenant(body: TenantCreateIn, request: Request, user: dict = Depends(_require_user)):
    if request.url.path == "/api/partner/tenants":
        user = await _require_partner(request)
    if body.plan_tier not in {"Free Trial", "Growth ₹999/mo", "White-Label Pro ₹2999/mo"}:
        raise HTTPException(422, "unsupported SaaS plan")
    slug = body.slug.lower().strip("-")
    if slug in {"www", "admin", "api", "partner", "saas", "kapaglobal"}:
        raise HTTPException(422, "that subdomain is reserved")
    custom_domain = body.custom_domain.strip().lower().rstrip(".")
    if custom_domain and ("/" in custom_domain or ":" in custom_domain or " " in custom_domain):
        raise HTTPException(422, "enter a hostname only, without protocol or path")
    if await db.saas_tenants.find_one({"$or": [{"slug": slug}, {"custom_domain": custom_domain}]} if custom_domain else {"slug": slug}):
        raise HTTPException(409, "subdomain or custom domain is already registered")
    now = datetime.now(timezone.utc)
    tenant = {"tenant_id": f"tenant_{uuid.uuid4().hex[:12]}", "slug": slug, "custom_domain": custom_domain,
        "owner_user_id": str(user["id"]), "owner_name": body.owner_name, "owner_email": str(user.get("email", "")).lower(), "owner_phone": body.owner_phone,
        "brand_name": body.brand_name, "logo_url": body.logo_url, "primary_color": body.primary_color, "secondary_color": body.secondary_color,
        "footer_text": body.footer_text, "plan_tier": body.plan_tier, "approval_status": "pending", "domain_status": "pending_dns" if custom_domain else "not_configured",
        "service_status": "active", "trial_ends_at": now + timedelta(days=14) if body.plan_tier == "Free Trial" else None,
        "max_students": 100 if body.plan_tier == "Free Trial" else 1000 if body.plan_tier == "Growth ₹999/mo" else 100000,
        "max_tests": 10 if body.plan_tier == "Free Trial" else 100 if body.plan_tier == "Growth ₹999/mo" else 10000,
        "total_students_count": 0, "total_tests_count": 0, "total_reels_count": 0, "total_revenue_inr": 0.0, "created_at": now}
    await db.saas_tenants.insert_one(tenant)
    return jsonable_encoder({**_tenant_public(tenant), "dns_instructions": {"type": "CNAME", "name": custom_domain.split(".")[0] if custom_domain else slug, "value": "cname.vercel-dns.com", "ttl": "Auto"}})


@app.get("/api/admin/tenants")
async def admin_list_tenants(admin: dict = Depends(_require_super_admin)):
    tenants = await db.saas_tenants.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    for tenant in tenants:
        tid = tenant["tenant_id"]
        tenant["total_students_count"] = await db.users.count_documents({"tenant_id": tid, "role": {"$ne": "admin"}})
        tenant["total_tests_count"] = await db.tests.count_documents({"tenant_id": tid})
        tenant["total_reels_count"] = await db.exam_reels.count_documents({"tenant_id": tid})
        tenant["student_preview"] = await db.users.find({"tenant_id": tid}, {"_id": 0, "password_hash": 0}).to_list(500)
        tenant["tests_preview"] = await db.tests.find({"tenant_id": tid}, {"_id": 0}).to_list(500)
        tenant["reels_preview"] = await db.exam_reels.find({"tenant_id": tid}, {"_id": 0}).to_list(500)
        tenant["activity_logs"] = await db.user_activities.find({"tenant_id": tid}, {"_id": 0}).sort("created_at", -1).to_list(500)
    return tenants


@app.put("/api/admin/tenants/{tenant_id}")
async def admin_update_tenant(tenant_id: str, body: dict, admin: dict = Depends(_require_super_admin)):
    allowed = {"approval_status", "service_status", "plan_tier", "max_students", "max_tests", "brand_name", "logo_url", "primary_color", "secondary_color", "footer_text"}
    updates = {key: value for key, value in body.items() if key in allowed}
    if updates.get("approval_status") not in {None, "pending", "approved", "rejected"} or updates.get("service_status") not in {None, "active", "suspended"}:
        raise HTTPException(422, "invalid tenant status")
    result = await db.saas_tenants.update_one({"tenant_id": tenant_id}, {"$set": {**updates, "updated_at": datetime.now(timezone.utc)}})
    if not result.matched_count: raise HTTPException(404, "tenant not found")
    return jsonable_encoder(await db.saas_tenants.find_one({"tenant_id": tenant_id}, {"_id": 0}))


@app.post("/api/admin/tenants/{tenant_id}/verify-domain")
async def admin_verify_tenant_domain(tenant_id: str, admin: dict = Depends(_require_super_admin)):
    tenant = await db.saas_tenants.find_one({"tenant_id": tenant_id})
    if not tenant: raise HTTPException(404, "tenant not found")
    domain = str(tenant.get("custom_domain", "")).lower().strip()
    if not domain: raise HTTPException(422, "tenant has no custom domain configured")
    cname_values: list[str] = []; a_values: list[str] = []
    async with httpx.AsyncClient(timeout=10) as client:
        for record_type, bucket in (("CNAME", cname_values), ("A", a_values)):
            response = await client.get("https://cloudflare-dns.com/dns-query", params={"name": domain, "type": record_type}, headers={"accept": "application/dns-json"})
            if response.status_code == 200:
                for answer in response.json().get("Answer", []): bucket.append(str(answer.get("data", "")).rstrip("."))
    verified = "cname.vercel-dns.com" in [value.lower() for value in cname_values] or "76.76.21.21" in a_values
    vercel_result = "not_configured"
    if os.getenv("VERCEL_TOKEN") and os.getenv("VERCEL_PROJECT_ID"):
        async with httpx.AsyncClient(timeout=12, headers={"Authorization": f"Bearer {os.getenv('VERCEL_TOKEN')}"}) as client:
            response = await client.post(f"https://api.vercel.com/v10/projects/{quote(os.getenv('VERCEL_PROJECT_ID', ''))}/domains", json={"name": domain})
            vercel_result = "registered" if response.status_code in {200, 201, 409} else f"error_{response.status_code}"
    status = "verified_live" if verified and tenant.get("approval_status") == "approved" else "pending_dns"
    await db.saas_tenants.update_one({"tenant_id": tenant_id}, {"$set": {"domain_status": status, "dns_checked_at": datetime.now(timezone.utc), "dns_cname_records": cname_values, "dns_a_records": a_values, "vercel_domain_status": vercel_result}})
    return {"verified": verified, "domain_status": status, "cname_records": cname_values, "a_records": a_values, "expected": {"type": "CNAME", "name": domain.split(".")[0], "value": "cname.vercel-dns.com", "ttl": "Auto"}, "vercel_domain_status": vercel_result}


@app.post("/api/admin/tenants/{tenant_id}/push-master-pyq")
async def admin_push_master_pyq(tenant_id: str, body: dict, admin: dict = Depends(_require_super_admin)):
    tenant = await db.saas_tenants.find_one({"tenant_id": tenant_id})
    if not tenant: raise HTTPException(404, "tenant not found")
    question_ids = body.get("question_ids", [])
    if not isinstance(question_ids, list): raise HTTPException(422, "question_ids must be a list")
    result = await db.questions.update_many({"id": {"$in": question_ids}, "tenant_id": {"$exists": False}}, {"$addToSet": {"shared_tenant_ids": tenant_id}})
    await db.saas_tenants.update_one({"tenant_id": tenant_id}, {"$set": {"last_master_pyq_push_at": datetime.now(timezone.utc)}, "$inc": {"master_pyq_questions_pushed": result.modified_count}})
    return {"ok": True, "pushed_questions": result.modified_count}


@app.put("/api/admin/site-settings")
async def update_public_site_settings(
    body: PublicSiteSettingsUpdate,
    admin: dict = Depends(_require_site_settings_admin),
):
    updates = body.model_dump(exclude_unset=True)
    if "coin_economy" in updates:
        email = str(admin.get("email", "")).strip().lower()
        if email != "kkchy15121996@gmail.com" or admin.get("is_verified") is not True or admin.get("email_verified") is not True:
            raise HTTPException(status_code=403, detail="super admin access only for coin economy settings")
        from routers.coins import DEFAULT_RULES
        coin_updates = updates["coin_economy"]
        if not isinstance(coin_updates, dict) or any(key not in DEFAULT_RULES for key in coin_updates):
            raise HTTPException(status_code=422, detail="coin_economy contains unsupported settings")
        for key, value in coin_updates.items():
            upper = 10000 if key == "coin_to_inr_rate" else 100 if key == "max_coin_discount_pct" else 10000
            if not isinstance(value, (int, float)) or value < 0 or value > upper:
                raise HTTPException(status_code=422, detail=f"Invalid value for {key}")
        current = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "coin_economy": 1}) or {}
        updates["coin_economy"] = {**DEFAULT_RULES, **(current.get("coin_economy") or {}), **coin_updates}
    if "tax_rules" in updates:
        email = str(admin.get("email", "")).strip().lower()
        if email != "kkchy15121996@gmail.com" or admin.get("is_verified") is not True or admin.get("email_verified") is not True:
            raise HTTPException(status_code=403, detail="super admin access only for tax rules")
        patch = updates["tax_rules"]
        if not isinstance(patch, dict):
            raise HTTPException(status_code=422, detail="tax_rules must be an object")
        allowed = set(PUBLIC_SITE_SETTINGS_DEFAULTS["tax_rules"])
        if set(patch) - allowed:
            raise HTTPException(status_code=422, detail="tax_rules contains unsupported settings")
        current = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "tax_rules": 1}) or {}
        rules = {**PUBLIC_SITE_SETTINGS_DEFAULTS["tax_rules"], **(current.get("tax_rules") or {}), **patch}
        for field in ("commission_gst_pct", "tds_194o_with_pan_pct", "tds_194o_no_pan_pct", "tds_194h_with_pan_pct", "tds_194h_no_pan_pct", "tcs_sec52_gst_pct"):
            try:
                number = float(rules[field])
            except (TypeError, ValueError):
                raise HTTPException(status_code=422, detail=f"tax_rules.{field} must be numeric")
            if number < 0 or number > 100:
                raise HTTPException(status_code=422, detail=f"tax_rules.{field} must be between 0 and 100")
            rules[field] = number
        for field in ("tier_boost_pct", "tier_conversion_thresholds"):
            matrix = rules.get(field)
            if not isinstance(matrix, dict) or set(matrix) != {"Silver", "Gold", "Platinum", "Diamond"}:
                raise HTTPException(status_code=422, detail=f"tax_rules.{field} must define Silver, Gold, Platinum and Diamond")
            for tier, value in matrix.items():
                try: number = float(value)
                except (TypeError, ValueError): raise HTTPException(status_code=422, detail=f"tax_rules.{field}.{tier} must be numeric")
                if number < 0 or number > (100 if field == "tier_boost_pct" else 1_000_000):
                    raise HTTPException(status_code=422, detail=f"tax_rules.{field}.{tier} is outside allowed range")
                matrix[tier] = int(number) if field == "tier_conversion_thresholds" else number
        try:
            rules["tds_194h_annual_threshold_inr"] = max(0.0, float(rules["tds_194h_annual_threshold_inr"]))
            rules["referral_reward_coins"] = min(100000, max(0, int(rules["referral_reward_coins"])))
        except (TypeError, ValueError):
            raise HTTPException(status_code=422, detail="tax threshold and referral reward must be valid numbers")
        gstin = str(rules.get("platform_gstin") or "").upper().strip()
        if gstin and not re.fullmatch(r"[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]", gstin):
            raise HTTPException(status_code=422, detail="platform_gstin must be a valid 15-character GSTIN")
        if not re.fullmatch(r"[0-9]{2}", str(rules.get("platform_state_code", ""))):
            raise HTTPException(status_code=422, detail="platform_state_code must be a two-digit state code")
        if gstin and gstin[:2] != str(rules["platform_state_code"]):
            raise HTTPException(status_code=422, detail="platform_gstin state prefix must match platform_state_code")
        updates["tax_rules"] = rules
    if "render_deploy_hook_url" in updates:
        email = str(admin.get("email", "")).strip().lower()
        if email != "kkchy15121996@gmail.com" or admin.get("is_verified") is not True or admin.get("email_verified") is not True:
            raise HTTPException(status_code=403, detail="super admin access only for Render deploy settings")
        try:
            updates["render_deploy_hook_url"] = _validated_render_deploy_hook(
                updates["render_deploy_hook_url"]
            ) or ""
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
    if any(key in updates for key in ("platform_rpm_inr", "partner_revenue_share_pct")):
        email = str(admin.get("email", "")).strip().lower()
        if email != "kkchy15121996@gmail.com" or admin.get("is_verified") is not True or admin.get("email_verified") is not True:
            raise HTTPException(status_code=403, detail="super admin access only for revenue settings")
    if any(key in updates for key in ("marketplace_affiliates", "offer_guardrails", "affiliate_rules", "affiliate_creator_settings", "ui_controls", "theme_presets", "portal_acl", "help_settings", "ecosystem_hubs", "footer_ecosystem_badges")):
        email = str(admin.get("email", "")).strip().lower()
        if email != "kkchy15121996@gmail.com" or admin.get("is_verified") is not True or admin.get("email_verified") is not True:
            raise HTTPException(status_code=403, detail="super admin access only for marketplace, affiliate, and ecosystem settings")
    if "ecosystem_hubs" in updates:
        updates["ecosystem_hubs"] = _validate_ecosystem_hubs(updates["ecosystem_hubs"])
    if "footer_ecosystem_badges" in updates:
        updates["footer_ecosystem_badges"] = _validate_footer_ecosystem_badges(updates["footer_ecosystem_badges"])
    if "help_settings" in updates:
        patch = updates["help_settings"]
        if not isinstance(patch, dict):
            raise HTTPException(422, "help_settings must be an object")
        current_settings = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "help_settings": 1}) or {}
        current_help = {**PUBLIC_SITE_SETTINGS_DEFAULTS["help_settings"], **(current_settings.get("help_settings") or {})}
        allowed_help = set(PUBLIC_SITE_SETTINGS_DEFAULTS["help_settings"])
        if set(patch) - allowed_help: raise HTTPException(422, "help_settings contains unsupported settings")
        merged_help = {**current_help, **patch}
        if not isinstance(merged_help["ai_enabled"], bool): raise HTTPException(422, "help_settings.ai_enabled must be a boolean")
        if merged_help["ai_provider"] not in {"auto", "openai", "gemini", "knowledge_base"}: raise HTTPException(422, "Invalid AI provider")
        merged_help["ai_model"] = str(merged_help["ai_model"]).strip()[:100]
        if not re.fullmatch(r"[A-Za-z0-9._-]{1,100}", merged_help["ai_model"]): raise HTTPException(422, "AI model name contains unsupported characters")
        for field, limit in (("support_whatsapp", 32), ("support_phone", 32), ("support_hours", 120), ("welcome_message", 300)):
            merged_help[field] = str(merged_help[field] or "").strip()[:limit]
        if merged_help["support_whatsapp"] and not re.fullmatch(r"[0-9+() -]{6,32}", merged_help["support_whatsapp"]): raise HTTPException(422, "Support WhatsApp number format is invalid")
        try: merged_help["callback_sla_minutes"] = min(1440, max(5, int(merged_help["callback_sla_minutes"])))
        except (TypeError, ValueError): raise HTTPException(422, "callback_sla_minutes must be a whole number")
        updates["help_settings"] = merged_help
    if "section_guides" in updates:
        email = str(admin.get("email", "")).strip().lower()
        if email != "kkchy15121996@gmail.com" or admin.get("is_verified") is not True or admin.get("email_verified") is not True:
            raise HTTPException(status_code=403, detail="super admin access only for section guide editing")
    if "auth_stage" in updates:
        email = str(admin.get("email", "")).strip().lower()
        if email != "kkchy15121996@gmail.com" or admin.get("is_verified") is not True or admin.get("email_verified") is not True:
            raise HTTPException(status_code=403, detail="super admin access only for auth stage settings")
        stage_updates = updates["auth_stage"]
        if not isinstance(stage_updates, dict):
            raise HTTPException(status_code=422, detail="auth_stage must be an object")
        current_settings = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "auth_stage": 1}) or {}
        saved_stage = current_settings.get("auth_stage")
        stage = {
            **PUBLIC_SITE_SETTINGS_DEFAULTS["auth_stage"],
            **(saved_stage if isinstance(saved_stage, dict) else {}),
            **stage_updates,
        }
        style = str(stage.get("style", "minimal_gradient"))
        default_tab = str(stage.get("default_tab", "login"))
        if style not in {"minimal_gradient", "exam_stats", "custom_image"}:
            raise HTTPException(status_code=422, detail="auth_stage.style must be minimal_gradient, exam_stats, or custom_image")
        if default_tab not in {"login", "signup"}:
            raise HTTPException(status_code=422, detail="auth_stage.default_tab must be login or signup")
        image_url = str(stage.get("background_image_url", "")).strip()[:2000]
        if style == "custom_image" and image_url and not image_url.lower().startswith(("https://", "/")):
            raise HTTPException(status_code=422, detail="auth_stage background image must be an HTTPS or site-relative URL")
        show_side_motto_cards = stage.get("show_side_motto_cards")
        if not isinstance(show_side_motto_cards, bool):
            raise HTTPException(status_code=422, detail="auth_stage.show_side_motto_cards must be a boolean")
        text_limits = {"motto_badge": 80, "motto_headline": 120, "motto_subtext": 220}
        normalized_text = {}
        for key, limit in text_limits.items():
            value = stage.get(key)
            if not isinstance(value, str) or len(value.strip()) > limit:
                raise HTTPException(status_code=422, detail=f"auth_stage.{key} must be text no longer than {limit} characters")
            normalized_text[key] = value.strip()
        login_title = stage.get("login_title")
        login_subtitle = stage.get("login_subtitle")
        accent_color = stage.get("card_accent_color")
        default_auth_tab = stage.get("default_auth_tab")
        if not isinstance(login_title, str) or len(login_title.strip()) > 80:
            raise HTTPException(status_code=422, detail="auth_stage.login_title must be text no longer than 80 characters")
        if not isinstance(login_subtitle, str) or len(login_subtitle.strip()) > 140:
            raise HTTPException(status_code=422, detail="auth_stage.login_subtitle must be text no longer than 140 characters")
        if not isinstance(accent_color, str) or len(accent_color) != 7 or accent_color[0] != "#" or any(char not in "0123456789abcdefABCDEF" for char in accent_color[1:]):
            raise HTTPException(status_code=422, detail="auth_stage.card_accent_color must be a 6-digit hex color")
        if not isinstance(default_auth_tab, str) or default_auth_tab not in {"phone", "email", "password"}:
            raise HTTPException(status_code=422, detail="auth_stage.default_auth_tab must be phone, email, or password")
        highlights = stage.get("side_highlights")
        if not isinstance(highlights, list) or len(highlights) != 4:
            raise HTTPException(status_code=422, detail="auth_stage.side_highlights must contain exactly four highlights")
        normalized_highlights = []
        for index, item in enumerate(highlights):
            if not isinstance(item, dict):
                raise HTTPException(status_code=422, detail=f"auth_stage.side_highlights[{index}] must be an object")
            highlight = {}
            for key, limit in (("title", 90), ("subtitle", 160)):
                value = item.get(key)
                if not isinstance(value, str) or len(value.strip()) > limit:
                    raise HTTPException(status_code=422, detail=f"auth_stage.side_highlights[{index}].{key} must be text no longer than {limit} characters")
                highlight[key] = value.strip()
            normalized_highlights.append(highlight)
        updates["auth_stage"] = {
            "style": style,
            "background_image_url": image_url,
            "default_tab": default_tab,
            "login_title": login_title.strip(),
            "login_subtitle": login_subtitle.strip(),
            "card_accent_color": accent_color.upper(),
            "default_auth_tab": default_auth_tab,
            "show_side_motto_cards": show_side_motto_cards,
            **normalized_text,
            "side_highlights": normalized_highlights,
        }
    if "auth_integrations" in updates:
        email = str(admin.get("email", "")).strip().lower()
        if email != "kkchy15121996@gmail.com" or admin.get("is_verified") is not True or admin.get("email_verified") is not True:
            raise HTTPException(status_code=403, detail="super admin access only for auth integrations")
        integration_updates = updates["auth_integrations"]
        if not isinstance(integration_updates, dict):
            raise HTTPException(status_code=422, detail="auth_integrations must be an object")
        allowed_fields = {
            "mode", "google_client_id", "google_client_secret", "google_login_enabled",
            "whatsapp_provider",
            "otp_provider", "whatsapp_api_key", "whatsapp_template_id",
            "whatsapp_phone_number_id", "whatsapp_sender_id", "whatsapp_otp_enabled",
            "sms_api_key", "sms_sender_id", "dlt_template_id", "sms_otp_enabled",
            "twilio_account_sid", "email_otp_enabled", "email_provider", "smtp_host",
            "smtp_port", "smtp_user", "smtp_pass", "smtp_from_email", "smtp_from_name",
            "resend_api_key",
        }
        unknown_fields = set(integration_updates) - allowed_fields
        if unknown_fields:
            raise HTTPException(status_code=422, detail=f"unsupported auth_integrations fields: {', '.join(sorted(unknown_fields))}")
        current_settings = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "auth_integrations": 1}) or {}
        saved_integrations = current_settings.get("auth_integrations")
        if not isinstance(saved_integrations, dict):
            legacy_auth_settings = await db.auth_settings.find_one({"key": "main"}, {"_id": 0, "key": 0}) or {}
            saved_integrations = _legacy_auth_integration_values(legacy_auth_settings)
        integration = {
            **PUBLIC_SITE_SETTINGS_DEFAULTS["auth_integrations"],
            **{key: saved_integrations[key] for key in allowed_fields if key in saved_integrations},
        }
        integration.update(integration_updates)

        if not isinstance(integration.get("mode"), str) or integration["mode"] not in {"test", "live"}:
            raise HTTPException(status_code=422, detail="auth_integrations.mode must be test or live")
        if not isinstance(integration.get("otp_provider"), str) or integration["otp_provider"] not in {"MSG91", "Fast2SMS", "Twilio", "Meta WhatsApp Cloud", "Demo/Test OTP"}:
            raise HTTPException(status_code=422, detail="auth_integrations.otp_provider is not supported")
        if not isinstance(integration.get("whatsapp_provider"), str) or integration["whatsapp_provider"] not in {"Meta WhatsApp Cloud", "Twilio"}:
            raise HTTPException(status_code=422, detail="auth_integrations.whatsapp_provider is not supported")
        if not isinstance(integration.get("email_provider"), str) or integration["email_provider"] not in {"SMTP / Gmail App Password", "Resend API"}:
            raise HTTPException(status_code=422, detail="auth_integrations.email_provider is not supported")

        boolean_fields = {"google_login_enabled", "sms_otp_enabled", "whatsapp_otp_enabled", "email_otp_enabled"}
        for key in boolean_fields:
            if not isinstance(integration.get(key), bool):
                raise HTTPException(status_code=422, detail=f"auth_integrations.{key} must be a boolean")
        production_mode_locked = bool(
            os.getenv("APP_ENV", "").lower() == "production"
            or os.getenv("BREVO_API_KEY", "").strip()
        )
        if integration["mode"] == "test" and production_mode_locked:
            raise HTTPException(status_code=422, detail="Test / Sandbox mode is unavailable on this deployment")
        if integration["otp_provider"] == "Meta WhatsApp Cloud" and integration["sms_otp_enabled"]:
            raise HTTPException(status_code=422, detail="Meta WhatsApp Cloud cannot deliver SMS OTP")
        if integration["otp_provider"] == "Demo/Test OTP" and integration["mode"] == "live" and (
            integration["sms_otp_enabled"] or integration["whatsapp_otp_enabled"]
        ):
            raise HTTPException(status_code=422, detail="Demo/Test OTP requires Test / Sandbox mode")

        secret_fields = {"google_client_secret", "whatsapp_api_key", "sms_api_key", "smtp_pass", "resend_api_key"}
        text_limits = {
            "google_client_id": 512, "whatsapp_template_id": 256,
            "whatsapp_phone_number_id": 128, "whatsapp_sender_id": 128,
            "sms_sender_id": 128, "dlt_template_id": 256,
            "twilio_account_sid": 128, "smtp_host": 255, "smtp_user": 255,
            "smtp_from_email": 255, "smtp_from_name": 120,
        }
        normalized_integrations = {
            key: integration.get(key, "")
            for key in allowed_fields - secret_fields - boolean_fields - {"mode", "otp_provider", "email_provider", "smtp_port"}
        }
        for key, limit in text_limits.items():
            value = integration.get(key, "")
            if not isinstance(value, str) or len(value.strip()) > limit:
                raise HTTPException(status_code=422, detail=f"auth_integrations.{key} must be text no longer than {limit} characters")
            normalized_integrations[key] = value.strip()
        if integration["google_login_enabled"] and not normalized_integrations["google_client_id"].lower().endswith(".apps.googleusercontent.com"):
            raise HTTPException(status_code=422, detail="A valid Google OAuth Client ID is required when Google login is enabled")
        for key in secret_fields:
            value = integration_updates.get(key)
            if value is None or (isinstance(value, str) and not value.strip()):
                normalized_integrations[key] = str(saved_integrations.get(key, ""))
            elif not isinstance(value, str) or len(value) > 4096:
                raise HTTPException(status_code=422, detail=f"auth_integrations.{key} must be text no longer than 4096 characters")
            else:
                normalized_integrations[key] = value.strip()
        normalized_integrations.update({key: integration[key] for key in boolean_fields})
        normalized_integrations.update({
            "mode": integration["mode"],
            "otp_provider": integration["otp_provider"],
            "email_provider": integration["email_provider"],
        })
        smtp_port = integration.get("smtp_port", 587)
        if isinstance(smtp_port, str) and smtp_port.isdigit():
            smtp_port = int(smtp_port)
        if isinstance(smtp_port, bool) or not isinstance(smtp_port, int) or not 1 <= smtp_port <= 65535:
            raise HTTPException(status_code=422, detail="auth_integrations.smtp_port must be between 1 and 65535")
        normalized_integrations["smtp_port"] = smtp_port
        updates["auth_integrations"] = normalized_integrations
    if "marketplace_affiliates" in updates:
        submitted = updates["marketplace_affiliates"]
        if not isinstance(submitted, dict):
            raise HTTPException(status_code=422, detail="marketplace_affiliates must be an object")
        current = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "marketplace_affiliates": 1}) or {}
        affiliate_settings = {
            **PUBLIC_SITE_SETTINGS_DEFAULTS["marketplace_affiliates"],
            **(current.get("marketplace_affiliates") or {}),
            **submitted,
        }
        for key in ("amazon_enabled", "flipkart_enabled"):
            if not isinstance(affiliate_settings.get(key), bool):
                raise HTTPException(status_code=422, detail=f"marketplace_affiliates.{key} must be a boolean")
        for key in ("amazon_associate_tag", "flipkart_affiliate_id", "flipkart_tracking_token"):
            value = affiliate_settings.get(key, "")
            if not isinstance(value, str) or len(value.strip()) > 300:
                raise HTTPException(status_code=422, detail=f"marketplace_affiliates.{key} must be text no longer than 300 characters")
            affiliate_settings[key] = value.strip()
        for key in ("amazon_default_commission_pct", "flipkart_default_commission_pct"):
            try:
                value = float(affiliate_settings.get(key, 0))
            except (TypeError, ValueError) as exc:
                raise HTTPException(status_code=422, detail=f"marketplace_affiliates.{key} must be a percentage") from exc
            if not 0 <= value <= 100:
                raise HTTPException(status_code=422, detail=f"marketplace_affiliates.{key} must be between 0 and 100")
            affiliate_settings[key] = value
        for key in ("amazon_coin_cashback", "flipkart_coin_cashback"):
            try:
                value = int(affiliate_settings.get(key, 0))
            except (TypeError, ValueError) as exc:
                raise HTTPException(status_code=422, detail=f"marketplace_affiliates.{key} must be a whole number") from exc
            if not 0 <= value <= 10000:
                raise HTTPException(status_code=422, detail=f"marketplace_affiliates.{key} must be between 0 and 10000")
            affiliate_settings[key] = value
        extra = affiliate_settings.get("extra_marketplaces", [])
        if not isinstance(extra, list):
            raise HTTPException(status_code=422, detail="marketplace_affiliates.extra_marketplaces must be a list")
        normalized_extra = []
        for item in extra:
            if not isinstance(item, dict):
                raise HTTPException(status_code=422, detail="Each extra marketplace must be an object")
            name = str(item.get("name", "")).strip()[:80]
            domain = str(item.get("base_domain", "")).strip().lower().rstrip(".")
            param = str(item.get("affiliate_param", "")).strip()[:80]
            if not name or not re.fullmatch(r"(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}", domain) or not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", param):
                raise HTTPException(status_code=422, detail="Marketplace name, base domain and affiliate parameter are required")
            try:
                commission = float(item.get("commission_pct", 0))
            except (TypeError, ValueError) as exc:
                raise HTTPException(status_code=422, detail="Marketplace commission must be a percentage") from exc
            if not 0 <= commission <= 100 or not isinstance(item.get("active", False), bool):
                raise HTTPException(status_code=422, detail="Marketplace commission must be 0–100 and active must be a boolean")
            normalized_extra.append({"name": name, "base_domain": domain, "affiliate_param": param, "affiliate_tag": str(item.get("affiliate_tag", "")).strip()[:300], "commission_pct": commission, "active": item.get("active", False)})
        affiliate_settings["extra_marketplaces"] = normalized_extra
        updates["marketplace_affiliates"] = affiliate_settings
    if "offer_guardrails" in updates:
        submitted = updates["offer_guardrails"]
        if not isinstance(submitted, dict):
            raise HTTPException(status_code=422, detail="offer_guardrails must be an object")
        current = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "offer_guardrails": 1}) or {}
        guardrails = {**PUBLIC_SITE_SETTINGS_DEFAULTS["offer_guardrails"], **(current.get("offer_guardrails") or {}), **submitted}
        try:
            minimum = float(guardrails["min_discount_pct"])
        except (TypeError, ValueError) as exc:
            raise HTTPException(status_code=422, detail="offer_guardrails.min_discount_pct must be a percentage") from exc
        if not 0 <= minimum <= 100:
            raise HTTPException(status_code=422, detail="offer_guardrails.min_discount_pct must be between 0 and 100")
        if not isinstance(guardrails["auto_approve_verified_sellers"], bool) or not isinstance(guardrails["auto_expire_past_dates"], bool):
            raise HTTPException(status_code=422, detail="offer guardrail switches must be true or false")
        updates["offer_guardrails"] = {**guardrails, "min_discount_pct": minimum}
    if "affiliate_rules" in updates:
        submitted = updates["affiliate_rules"]
        if not isinstance(submitted, dict):
            raise HTTPException(status_code=422, detail="affiliate_rules must be an object")
        current = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "affiliate_rules": 1}) or {}
        rules = {**PUBLIC_SITE_SETTINGS_DEFAULTS["affiliate_rules"], **(current.get("affiliate_rules") or {}), **submitted}
        try:
            creator_pct = float(rules["creator_share_pct"])
            platform_pct = float(rules["platform_share_pct"])
        except (TypeError, ValueError) as exc:
            raise HTTPException(status_code=422, detail="Affiliate split shares must be percentages") from exc
        if not 0 <= creator_pct <= 100 or not 0 <= platform_pct <= 100 or round(creator_pct + platform_pct, 2) != 100:
            raise HTTPException(status_code=422, detail="Creator and platform shares must each be 0–100 and total 100")
        updates["affiliate_rules"] = {"creator_share_pct": creator_pct, "platform_share_pct": platform_pct}
    if "affiliate_creator_settings" in updates:
        submitted = updates["affiliate_creator_settings"]
        if not isinstance(submitted, dict):
            raise HTTPException(status_code=422, detail="affiliate_creator_settings must be an object")
        allowed = set(PUBLIC_SITE_SETTINGS_DEFAULTS["affiliate_creator_settings"])
        if set(submitted) - allowed:
            raise HTTPException(status_code=422, detail="affiliate_creator_settings contains unsupported settings")
        current = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "affiliate_creator_settings": 1}) or {}
        config = {
            **PUBLIC_SITE_SETTINGS_DEFAULTS["affiliate_creator_settings"],
            **(current.get("affiliate_creator_settings") or {}),
            **submitted,
        }
        headline = config.get("hero_headline")
        video_url = config.get("explainer_video_url")
        if not isinstance(headline, str) or not headline.strip() or len(headline.strip()) > 160:
            raise HTTPException(status_code=422, detail="affiliate_creator_settings.hero_headline must contain 1 to 160 characters")
        if not isinstance(video_url, str) or len(video_url.strip()) > 500:
            raise HTTPException(status_code=422, detail="affiliate_creator_settings.explainer_video_url must be text of at most 500 characters")
        video_value = video_url.strip()
        if video_value and re.fullmatch(r"[A-Za-z0-9_-]{11}", video_value) is None:
            parsed_video = urlparse(video_value)
            if (
                parsed_video.scheme.lower() != "https"
                or parsed_video.hostname not in {"youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be", "www.youtube-nocookie.com"}
            ):
                raise HTTPException(status_code=422, detail="Explainer video must be a YouTube URL or 11-character video ID")
        try:
            share_pct = float(config.get("default_creator_commission_share_pct"))
            minimum_payout = float(config.get("minimum_payout_inr"))
        except (TypeError, ValueError) as exc:
            raise HTTPException(status_code=422, detail="Affiliate creator commission and payout threshold must be numeric") from exc
        if not 0 <= share_pct <= 100 or not 0 <= minimum_payout <= 1_000_000:
            raise HTTPException(status_code=422, detail="Affiliate commission must be 0–100 and payout threshold 0–1,000,000")
        updates["affiliate_creator_settings"] = {
            **config,
            "hero_headline": headline.strip(),
            "explainer_video_url": video_value,
            "default_creator_commission_share_pct": share_pct,
            "minimum_payout_inr": minimum_payout,
        }
    if "ui_controls" in updates:
        controls = updates["ui_controls"]
        if not isinstance(controls, dict) or any(key not in PUBLIC_SITE_SETTINGS_DEFAULTS["ui_controls"] for key in controls):
            raise HTTPException(status_code=422, detail="ui_controls contains unsupported controls")
        for key, value in controls.items():
            if key.endswith("_label"):
                if not isinstance(value, str) or len(value.strip()) > 80:
                    raise HTTPException(status_code=422, detail=f"{key} must be text of at most 80 characters")
            elif not isinstance(value, bool):
                raise HTTPException(status_code=422, detail=f"{key} must be boolean")
        current = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "ui_controls": 1}) or {}
        updates["ui_controls"] = {**PUBLIC_SITE_SETTINGS_DEFAULTS["ui_controls"], **(current.get("ui_controls") or {}), **controls}
    if "theme_presets" in updates:
        updates["theme_presets"] = _validated_theme_presets(updates["theme_presets"])
    if "portal_acl" in updates:
        current = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "portal_acl": 1}) or {}
        updates["portal_acl"] = _validated_portal_acl(updates["portal_acl"], current.get("portal_acl"))
    if not updates:
        doc = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "key": 0}) or {}
        from auth_providers import get_auth_config
        auth_config = await get_auth_config(db)
        return _public_site_settings_response(doc, await _apk_download_count(), auth_config)


    set_values = dict(updates)
    if "brand_name" in updates:
        set_values["brand_header_config.title_text"] = updates["brand_name"]
        set_values["footer_config.brand_title"] = updates["brand_name"]
    if "footer_watermark" in updates:
        set_values["footer_config.watermark_text"] = updates["footer_watermark"]
    if "tagline" in updates:
        set_values["brand_tag"] = updates["tagline"]
        set_values["footer_config.subtitle"] = updates["tagline"]
    if "logo_url" in updates:
        set_values["brand_header_config.logo_image_url"] = updates["logo_url"]
        set_values["footer_config.logo_url"] = updates["logo_url"]
    if "support_email" in updates:
        set_values["footer_config.support_email"] = updates["support_email"]

    await db.site_settings.update_one(
        {"key": "main"},
        {"$set": {**set_values, "key": "main"}},
        upsert=True,
    )
    doc = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "key": 0}) or {}
    from auth_providers import get_auth_config
    auth_config = await get_auth_config(db)
    return _public_site_settings_response(doc, await _apk_download_count(), auth_config)


@app.put("/api/admin/tests/{test_id}")
async def update_admin_test_engine(test_id: str, body: dict, admin: dict = Depends(_require_exam_admin)):
    from models.content import TestSeries
    existing = await db.tests.find_one({"id": test_id})
    if not existing:
        raise HTTPException(404, "test not found")
    merged = {**existing, **body}
    merged.pop("_id", None)
    test = TestSeries(**merged)
    await db.tests.update_one({"id": test_id}, {"$set": test.model_dump()}, upsert=False)
    return test.model_dump()


@app.get("/api/app/download")
async def download_android_app():
    from fastapi.responses import FileResponse, RedirectResponse

    doc = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "key": 0}) or {}
    apk_url = str(doc.get("android_apk_url", "")).strip()
    play_store_url = str(doc.get("play_store_url", "")).strip()
    if _valid_https_url(apk_url):
        await _increment_apk_downloads()
        return RedirectResponse(
            apk_url,
            status_code=302,
            headers={
                "Content-Disposition": 'attachment; filename="KapaGlobal.apk"',
                "Cache-Control": "no-store",
            },
        )

    local_apk = ROOT_DIR.parent / "frontend" / "public" / "downloads" / "kapaglobal.apk"
    if local_apk.is_file():
        await _increment_apk_downloads()
        return FileResponse(
            local_apk,
            media_type="application/vnd.android.package-archive",
            filename="KapaGlobal.apk",
            headers={"Cache-Control": "no-store"},
        )

    if _valid_https_url(play_store_url):
        return RedirectResponse(play_store_url, status_code=302, headers={"Cache-Control": "no-store"})
    return RedirectResponse(
        "https://kapaglobal.in/?install=1",
        status_code=302,
        headers={"Cache-Control": "no-store"},
    )


@app.post("/api/app/download-hit")
async def record_android_app_download_hit():
    return {"apk_download_count": await _increment_apk_downloads()}


@app.get("/api/user/target-exams")
async def get_target_exams(user: dict = Depends(_require_user)):
    doc = await db.user_target_exams.find_one({"user_id": user["id"]}, {"_id": 0}) or {}
    return {"target_exams": doc.get("target_exams", [])}


@app.put("/api/user/target-exams")
async def put_target_exams(body: TargetExamsIn, user: dict = Depends(_require_user)):
    values = [item.model_dump() for item in body.target_exams]
    await db.user_target_exams.update_one(
        {"user_id": user["id"]},
        {"$set": {"target_exams": values, "updated_at": datetime.now(timezone.utc)}},
        upsert=True,
    )
    return {"target_exams": values}


@app.get("/api/user/daily-missions")
async def get_daily_missions(user: dict = Depends(_require_user)):
    attempts = await db.test_attempts.find({"user_id": user["id"]}).sort("submitted_at", -1).to_list(20)
    weak: dict[str, int] = {}
    wrong_ids: list[str] = []
    for attempt in attempts:
        for item in attempt.get("review", []):
            question = item.get("question", {})
            chapter = question.get("chapter") or question.get("topic") or question.get("topic_tag") or "General"
            if item.get("correct") is False and item.get("selected"):
                weak[chapter] = weak.get(chapter, 0) + 1
                wrong_ids.append(question.get("id", ""))
    weak_sorted = sorted(weak.items(), key=lambda item: -item[1])
    chapter = weak_sorted[0][0] if weak_sorted else "Number Series"
    leak = weak_sorted[0][1] if weak_sorted else 8
    missions = [
        {"id": "weak-chapter", "title": f"Plug your {leak}-mark leak in {chapter}", "detail": f"10 Qs • 8 mins • target {chapter}", "action": "Start Chapter Drill", "href": "/test-series"},
        {"id": "silly-mistakes", "title": "Re-attempt 5 silly mistakes from your last test", "detail": "Review the exact trap, then solve the same pattern again", "action": "Open Wrong Questions", "href": "/test-series"},
        {"id": "speed-drill", "title": "Attempt 1 sectional speed drill", "detail": "Beat your average pace by 10% in a 15-minute sprint", "action": "Launch Speed Drill", "href": "/test-series"},
    ]
    return {"missions": missions, "wrong_question_ids": [q for q in wrong_ids if q][:5]}


@app.get("/api/official-alerts")
async def get_official_alerts(body: str | None = None):
    query = {}
    if body:
        query["conducting_body"] = body.upper()
    alerts = await db.exam_alerts.find(query, {"_id":0}).sort("synced_at",-1).to_list(200)
    return JSONResponse(jsonable_encoder(alerts), headers={"Cache-Control":"no-store"})


async def _seed_exam_portal_alerts() -> None:
    # Evergreen verified portal links are used only as a no-empty-feed baseline;
    # they do not claim a fabricated exam date or a newly published notice.
    now = datetime.now(timezone.utc)
    sources = [
        ("SSC", "Staff Selection Commission official notices", "Notification", "https://ssc.gov.in/"),
        ("NTA", "NTA public notices and admit-card updates", "Admit Card", "https://www.nta.ac.in/"),
        ("UPSC", "UPSC examination notifications and calendar", "Exam Date", "https://upsc.gov.in/"),
        ("RRB", "Railway Recruitment Board official notices", "Notification", "https://www.rrbcdg.gov.in/"),
        ("IBPS", "IBPS recruitment notifications and calendar", "Notification", "https://www.ibps.in/"),
    ]
    for body, title, alert_type, url in sources:
        doc = {"id": f"portal-{body.lower()}-latest", "title": title, "conducting_body": body, "alert_type": alert_type, "release_date": "", "apply_start_date": "", "apply_last_date": "", "exam_date": "", "official_notice_url": url, "source_portal_url": url, "matched_exam_id": body, "is_verified": True, "source_type": "official_portal", "synced_at": now}
        await db.exam_alerts.update_one({"id": doc["id"]}, {"$setOnInsert": doc}, upsert=True)


def _alert_target_match(item: dict, targets: list[str]) -> bool:
    if not targets:
        return False
    aliases = {"railways": "rrb", "railway": "rrb", "banking": "ibps", "bank": "ibps", "upsc cse": "upsc", "ssc cgl": "ssc"}
    normalized_targets = [aliases.get(value.lower().strip(), value.lower().strip()) for value in targets]
    haystack = " ".join(str(value) for value in [item.get("title", ""), item.get("conducting_body", ""), item.get("exam_category", ""), item.get("subject", ""), item.get("org", ""), *(item.get("exam_tags", []) or []), *(item.get("subjects", []) or [])]).lower()
    return any(target and (target in haystack or aliases.get(target, "") in haystack) for target in normalized_targets)


@app.get("/api/exam-alerts")
async def get_exam_alert_feed(request: Request, scope: str = "targets", user: dict | None = Depends(_current_user_optional)):
    if scope not in {"targets", "all"}:
        raise HTTPException(422, "scope must be targets or all")
    await _seed_exam_portal_alerts()
    target_names: list[str] = []
    if user:
        prefs = user.get("followed_exams", []) or []
        target_doc = await db.user_target_exams.find_one({"user_id": str(user.get("id", ""))}, {"_id": 0}) or {}
        pinned = target_doc.get("target_exams", []) or []
        target_names.extend(str(item.get("exam_name", "")) if isinstance(item, dict) else str(item) for item in pinned)
        target_names.extend(str(item) for item in prefs)
    targets = list(dict.fromkeys(item for item in target_names if item))
    rows: list[dict] = []
    official = await db.exam_alerts.find({}, {"_id": 0}).sort("synced_at", -1).to_list(100)
    for alert in official:
        item = {"id": str(alert.get("id", uuid.uuid4())), "kind": "official", "title": str(alert.get("title", "Official exam notice")), "exam": str(alert.get("conducting_body", "Official")), "alert_type": str(alert.get("alert_type", "Notification")), "summary": str(alert.get("summary", "")), "created_at": alert.get("synced_at"), "action_label": "Open Notice ↗", "action_url": str(alert.get("official_notice_url") or alert.get("source_portal_url") or "https://ssc.gov.in/"), "verified": bool(alert.get("is_verified", False)), "target_match": _alert_target_match(alert, targets), "exam_date": str(alert.get("exam_date", "")), "source_url": str(alert.get("source_portal_url", ""))}
        rows.append(item)
    tests = await db.tests.find({"owner_id": {"$exists": False}}, {"_id": 0}).sort("created_at", -1).to_list(120)
    for test in tests:
        source = {**test, "title": test.get("title", "New mock test"), "exam_category": test.get("exam_category", ""), "subjects": test.get("subjects", [])}
        match = _alert_target_match(source, targets)
        rows.append({"id": f"test-{test.get('id', '')}", "kind": "test", "title": str(test.get("title", "New mock test")), "exam": str(test.get("exam_category") or test.get("subject") or "Practice"), "alert_type": "New Mock Test", "summary": f"{int(test.get('question_count', len(test.get('question_ids', []))) or 0)} questions · {int(test.get('duration_mins', 0) or 0)} minutes", "created_at": test.get("created_at"), "action_label": "Start Test →", "action_url": f"/test-series/{test.get('id', '')}", "verified": True, "target_match": match})
    affairs = await db.current_affairs.find({}, {"_id": 0}).sort("created_at", -1).to_list(100)
    for article in affairs:
        match = _alert_target_match(article, targets)
        test_id = str(article.get("linked_test_id") or article.get("quiz_test_id") or "")
        target_url = f"/test-series/{test_id}" if test_id else f"/current-affairs/{article.get('slug') or article.get('id', '')}"
        rows.append({"id": f"ca-{article.get('id', '')}", "kind": "current_affairs", "title": str(article.get("title", "Current affairs update")), "exam": str(article.get("exam_category") or article.get("subject") or "Current Affairs"), "alert_type": "New Current Affairs Quiz" if test_id or article.get("quiz_questions") else "Current Affairs", "summary": str(article.get("summary") or article.get("description") or "New exam-focused current affairs update."), "created_at": article.get("created_at"), "action_label": "Start Quiz →" if test_id else "Read Update ↗", "action_url": target_url, "verified": bool(article.get("is_verified", True)), "target_match": match})
    if scope == "targets" and targets:
        rows = [item for item in rows if item.get("target_match")]
    rows.sort(key=lambda item: item.get("created_at") or datetime.min.replace(tzinfo=timezone.utc), reverse=True)
    return JSONResponse(jsonable_encoder({"items": rows[:120], "target_exams": targets, "scope": scope}), headers={"Cache-Control": "no-store, no-cache, must-revalidate"})


@app.get("/api/admin/official-sources")
async def admin_official_sources(admin: dict = Depends(_require_super_admin)):
    await _seed_official_sources()
    return await db.official_sources.find({}, {"_id":0}).sort("conducting_body",1).to_list(100)


@app.post("/api/admin/official-sources")
async def admin_source_create(body: OfficialSourceIn, admin: dict = Depends(_require_super_admin)):
    if not _valid_official_url(body.portal_url, body.official_domain):
        raise HTTPException(422,"portal_url must be an official government domain")
    doc = body.model_dump()
    await db.official_sources.update_one({"id": doc["id"]}, {"$set":doc}, upsert=True)
    return doc


@app.put("/api/admin/official-sources/{source_id}")
async def admin_source_update(source_id: str, body: dict, admin: dict = Depends(_require_super_admin)):
    existing = await db.official_sources.find_one({"id":source_id}) or {}
    merged = {**existing, **body, "id":source_id}
    if not _valid_official_url(merged.get("portal_url",""), merged.get("official_domain","")):
        raise HTTPException(422,"portal_url must be an official government domain")
    await db.official_sources.update_one({"id":source_id},{"$set":merged},upsert=True)
    return merged


@app.delete("/api/admin/official-sources/{source_id}")
async def admin_source_delete(source_id: str, admin: dict = Depends(_require_super_admin)):
    await db.official_sources.delete_one({"id":source_id})
    return {"ok":True}


@app.post("/api/admin/alerts/sync-now")
async def admin_alert_sync_now(admin: dict = Depends(_require_super_admin)):
    return await sync_official_alerts()


@app.post("/api/admin/official-alerts")
async def admin_alert_create(body: OfficialAlertIn, admin: dict = Depends(_require_super_admin)):
    if not _valid_official_url(body.official_notice_url) or not _valid_official_url(body.source_portal_url):
        raise HTTPException(422,"official notice and portal URLs must be government domains")
    hash_value = hashlib.sha256(f"{body.title}|{body.official_notice_url}".encode()).hexdigest()
    doc = {**body.model_dump(),"id":str(uuid.uuid4()),"content_hash":hash_value,"is_verified":True,"synced_at":datetime.now(timezone.utc)}
    await db.exam_alerts.update_one({"content_hash":hash_value},{"$setOnInsert":doc},upsert=True)
    return doc


@app.post("/api/cron/sync-official-alerts")
async def cron_alert_sync(request: Request):
    token = os.getenv("OFFICIAL_ALERT_CRON_TOKEN","").strip()
    supplied = request.headers.get("x-cron-token","") or request.headers.get("authorization","").removeprefix("Bearer ").strip()
    if not token or supplied != token:
        raise HTTPException(401,"invalid cron token")
    return await sync_official_alerts()


def _youtube_id(url: str) -> str:
    try:
        parsed = urlparse(url if "://" in url else f"https://{url}")
        host = parsed.netloc.lower().split(":", 1)[0]
        if host not in {"youtu.be", "www.youtu.be", "youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com"} and not host.endswith(".youtube.com"):
            return ""
        parts = [part for part in parsed.path.split("/") if part]
        candidate = parsed.query and dict(item.split("=", 1) for item in parsed.query.split("&") if "=" in item).get("v", "")
        if host in {"youtu.be", "www.youtu.be"}:
            candidate = parts[0] if parts else ""
        elif host.endswith("youtube.com") and len(parts) >= 2 and parts[0] in {"shorts", "embed", "live", "v"}:
            candidate = parts[1]
        elif host == "youtube.com" and parts and parts[0] in {"shorts", "embed", "live", "v"}:
            candidate = parts[1] if len(parts) > 1 else ""
        return candidate if re.fullmatch(r"[A-Za-z0-9_-]{11}", candidate or "") else ""
    except Exception:
        return ""


def _creator_slug(name: str, channel_url: str = "") -> str:
    parts = [part for part in urlparse(channel_url or "").path.split("/") if part]
    first = parts[0] if parts else ""
    if first in {"c", "user"} and len(parts) > 1: basis = parts[1]
    elif first == "channel" and len(parts) > 1 and not parts[1].startswith("UC"): basis = parts[1]
    elif first.startswith("@"): basis = first[1:]
    else: basis = name or "creator"
    return re.sub(r"[^a-z0-9]+", "-", basis.lower()).strip("-")[:80] or "creator"


async def _youtube_import(source: str, category: str, exam_tags: list[str], teacher_name: str,
                          teacher_brand: str, teacher_channel_url: str, summary: str,
                          status: str, teacher_id: str = "", tenant_id: str = "") -> dict[str, Any]:
    source = source.strip()
    if not source:
        raise HTTPException(422, "Paste a YouTube video, channel, handle, or playlist URL/ID")
    created = skipped = 0
    videos: list[dict[str, str]] = []
    channel_url = teacher_channel_url.strip()
    if "://" in source:
        normalized_source = source
    elif source.lower().startswith(("youtube.com/", "www.youtube.com/", "m.youtube.com/", "youtu.be/", "www.youtu.be/")):
        normalized_source = f"https://{source}"
    else:
        normalized_source = f"https://www.youtube.com/{source.lstrip('/')}"
    parsed = urlparse(normalized_source)
    query = dict(item.split("=", 1) for item in parsed.query.split("&") if "=" in item)
    video_id = _youtube_id(source)
    is_playlist = not video_id and (source.startswith("PL") or "list" in query or "/playlist" in parsed.path)
    channel_id = source if source.startswith("UC") else ""
    handle = ""
    channel_path = ""
    if not video_id and not is_playlist and not channel_id:
        path_parts = [part for part in parsed.path.split("/") if part]
        if source.startswith("@"):
            handle = source.split("/", 1)[0]
        elif path_parts and path_parts[0].startswith("@"):
            handle = path_parts[0]
        elif len(path_parts) > 1 and path_parts[0] == "channel" and path_parts[1].startswith("UC"):
            channel_id = path_parts[1]
        elif len(path_parts) > 1 and path_parts[0] in {"c", "user"}:
            channel_path = "/".join(path_parts[:2])
        elif source.startswith("UC"):
            channel_id = source
    if video_id:
        canonical = f"https://www.youtube.com/watch?v={video_id}"
        async with httpx.AsyncClient(follow_redirects=True, timeout=12.0, headers={"User-Agent": "KapaGlobal Reels Import/1.0"}) as client:
            response = await client.get("https://www.youtube.com/oembed", params={"url": canonical, "format": "json"})
            if response.status_code != 200:
                raise HTTPException(400, "YouTube could not provide public metadata for that video")
            metadata = response.json()
        title = str(metadata.get("title") or "YouTube Short")
        author = str(metadata.get("author_name") or "YouTube Creator")
        thumbnail = str(metadata.get("thumbnail_url") or f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg")
        author_url = str(metadata.get("author_url") or "")
        if not channel_url:
            channel_url = author_url
        video = {"video_id": video_id, "title": title, "video_url": canonical, "thumbnail_url": thumbnail, "source_name": teacher_name or author}
        videos = [video]
    else:
        if not is_playlist and not channel_id and (handle or channel_path):
            handle = handle.lstrip("@")
            channel_url = channel_url or (f"https://www.youtube.com/@{handle}" if handle else f"https://www.youtube.com/{channel_path}")
            page_url = f"https://www.youtube.com/@{handle}" if handle else f"https://www.youtube.com/{channel_path}"
            async with httpx.AsyncClient(follow_redirects=True, timeout=15.0, headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36"}) as client:
                page = await client.get(page_url)
            if page.status_code != 200:
                raise HTTPException(400, f"YouTube channel page returned HTTP {page.status_code}; check that the handle/channel is public")
            channel_pattern = r'UC[A-Za-z0-9_-]{22}'
            match = re.search(r'"channelId"\s*:\s*"(' + channel_pattern + r')"', page.text)
            if not match: match = re.search(r'"externalId"\s*:\s*"(' + channel_pattern + r')"', page.text)
            if not match: match = re.search(r'itemprop="channelId"\s+content="(' + channel_pattern + r')"', page.text)
            if not match: match = re.search(r'<meta\s+itemprop="channelId"\s+content="(' + channel_pattern + r')"', page.text)
            if not match:
                raise HTTPException(400, "Could not resolve the public YouTube handle/custom URL to a UC… channel ID")
            channel_id = match.group(1)
        if is_playlist:
            playlist_id = query.get("list", "") or (source if source.startswith("PL") else "")
            if not playlist_id:
                raise HTTPException(422, "Playlist URL must include a list= playlist ID")
            feed_url = "https://www.youtube.com/feeds/videos.xml"
            feed_params = {"playlist_id": playlist_id}
            channel_url = channel_url or f"https://www.youtube.com/playlist?list={playlist_id}"
        else:
            if not channel_id:
                raise HTTPException(422, "Use a YouTube video URL, channel ID (UC…), @handle, or playlist ID (PL…)")
            feed_url = "https://www.youtube.com/feeds/videos.xml"
            feed_params = {"channel_id": channel_id}
            channel_url = channel_url or f"https://www.youtube.com/channel/{channel_id}"
        async with httpx.AsyncClient(follow_redirects=True, timeout=15.0, headers={"User-Agent": "KapaGlobal Reels Import/1.0"}) as client:
            response = await client.get(feed_url, params=feed_params)
        ns = {"atom": "http://www.w3.org/2005/Atom", "yt": "http://www.youtube.com/xml/schemas/2015", "media": "http://search.yahoo.com/mrss/"}
        feed_author = ""
        if response.status_code == 200:
            try:
                root = ET.fromstring(response.text)
                feed_author = root.findtext("atom:author/atom:name", default="", namespaces=ns)
                for entry in root.findall("atom:entry", ns)[:15]:
                    entry_id = entry.findtext("yt:videoId", default="", namespaces=ns)
                    title = entry.findtext("atom:title", default="YouTube video", namespaces=ns)
                    if not entry_id: continue
                    thumb_node = entry.find("media:group/media:thumbnail", ns)
                    thumbnail = thumb_node.attrib.get("url", "") if thumb_node is not None else f"https://i.ytimg.com/vi/{entry_id}/hqdefault.jpg"
                    videos.append({"video_id": entry_id, "title": title, "video_url": f"https://www.youtube.com/watch?v={entry_id}", "thumbnail_url": thumbnail, "source_name": teacher_name or feed_author or "YouTube Creator"})
            except ET.ParseError:
                logger.warning("YouTube feed XML was unreadable for %s", source)
        teacher_name = teacher_name or feed_author or "YouTube Creator"
        teacher_brand = teacher_brand or teacher_name
        if not videos and channel_id:
            async with httpx.AsyncClient(follow_redirects=True, timeout=15.0, headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36"}) as client:
                ids: list[str] = []
                for suffix in ("shorts", "videos"):
                    page = await client.get(f"https://www.youtube.com/channel/{channel_id}/{suffix}")
                    if page.status_code == 200:
                        for candidate in re.findall(r'"videoId"\s*:\s*"([A-Za-z0-9_-]{11})"', page.text):
                            if candidate not in ids: ids.append(candidate)
                    if len(ids) >= 15: break
                for entry_id in ids[:15]:
                    canonical = f"https://www.youtube.com/watch?v={entry_id}"
                    try:
                        meta = await client.get("https://www.youtube.com/oembed", params={"url": canonical, "format": "json"})
                        metadata = meta.json() if meta.status_code == 200 else {}
                    except (ValueError, httpx.HTTPError): metadata = {}
                    videos.append({"video_id": entry_id, "title": str(metadata.get("title") or "YouTube video"), "video_url": canonical, "thumbnail_url": str(metadata.get("thumbnail_url") or f"https://i.ytimg.com/vi/{entry_id}/hqdefault.jpg"), "source_name": str(metadata.get("author_name") or teacher_name or "YouTube Creator")})
        if not videos:
            raise HTTPException(400, "No public videos were found in the YouTube channel/playlist feed or channel pages. Check visibility and try again.")
    for video in videos[:15]:
        existing = await db.exam_reels.find_one({"$or": [{"video_id": video["video_id"]}, {"video_url": video["video_url"]}]}, {"_id": 1})
        if existing:
            skipped += 1
            continue
        normalized_video_id = _youtube_id(str(video.get("video_url", ""))) or str(video.get("video_id", ""))
        if not normalized_video_id:
            continue
        video["video_id"] = normalized_video_id
        video["video_url"] = f"https://www.youtube.com/watch?v={normalized_video_id}"
        record = {
            "id": str(uuid.uuid4()), **video, "summary": summary or "Watch this teacher video and explore more exam-focused lessons on the channel.",
            "category": category, "exam_tags": exam_tags, "media_type": "youtube_short",
            "source_url": video["video_url"], "teacher_id": teacher_id, "teacher_name": teacher_name or video["source_name"],
            "teacher_brand": teacher_brand or teacher_name or video["source_name"], "teacher_logo_url": "", "teacher_channel_url": channel_url or teacher_channel_url,
            "teacher_slug": _creator_slug(teacher_name or video["source_name"], channel_url or teacher_channel_url),
            "audio_url": "", "audio_title": "", "custom_cta_label": "", "custom_cta_url": "",
            "likes_count": 0, "liked_by": [], "comments": [], "shares_count": 0,
            "status": status, "is_active": status == "approved", "is_featured": False, "featured": False,
            "created_at": datetime.now(timezone.utc),
        }
        if tenant_id: record["tenant_id"] = tenant_id
        await db.exam_reels.insert_one(record)
        await _maybe_generate_reel_quiz(record)
        created += 1
    channel_id = channel_id or ""
    return {"imported_count": created, "skipped_duplicates": skipped, "channel_id": channel_id, "message": f"Synced {created} videos successfully!", "imported": created, "skipped": skipped, "total": len(videos[:15]), "mode": "single" if video_id else "channel_or_playlist"}


def _youtube_meta_tags(markup: str) -> dict[str, str]:
    result: dict[str, str] = {}
    for tag in re.findall(r"<meta\b[^>]*>", markup, re.I):
        key_match = re.search(r"(?:property|name)=[\"']([^\"']+)[\"']", tag, re.I)
        value_match = re.search(r"content=[\"']([^\"']*)[\"']", tag, re.I)
        if key_match and value_match:
            result[key_match.group(1).lower()] = html.unescape(value_match.group(1))
    return result


async def _sync_creator_metadata(source: str, name: str = "", brand: str = "", current_channel: str = "") -> dict[str, str]:
    source = source.strip()
    if not source:
        raise HTTPException(422, "Paste a YouTube channel URL, @handle, channel ID, or video URL")
    video_id = _youtube_id(source)
    channel_url = current_channel
    if video_id:
        async with httpx.AsyncClient(follow_redirects=True, timeout=12, headers={"User-Agent": "Mozilla/5.0"}) as client:
            response = await client.get("https://www.youtube.com/oembed", params={"url": f"https://www.youtube.com/watch?v={video_id}", "format": "json"})
        if response.status_code != 200:
            raise HTTPException(400, "Could not read public YouTube video metadata")
        channel_url = str(response.json().get("author_url") or channel_url)
    elif source.startswith("UC"):
        channel_url = f"https://www.youtube.com/channel/{source}"
    elif source.startswith(("@", "youtube.com/@", "www.youtube.com/@")):
        value = source if source.startswith("@") else source.split("youtube.com/", 1)[-1]
        channel_url = f"https://www.youtube.com/{value}"
    elif source.startswith("http"):
        channel_url = source
    else:
        channel_url = f"https://www.youtube.com/{source.lstrip('/')}"
    async with httpx.AsyncClient(follow_redirects=True, timeout=15, headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36"}) as client:
        page = await client.get(channel_url)
    if page.status_code != 200:
        raise HTTPException(400, f"YouTube channel page returned HTTP {page.status_code}")
    markup = page.text
    tags = _youtube_meta_tags(markup)
    channel_id_match = re.search(r'"(?:channelId|externalId)"\s*:\s*"(UC[A-Za-z0-9_-]{22})"', markup)
    channel_id = channel_id_match.group(1) if channel_id_match else ""
    avatar = tags.get("og:image", "")
    avatar_match = re.search(r'"avatar"\s*:\s*\{\s*"thumbnails"\s*:\s*\[\s*\{\s*"url"\s*:\s*"([^\"]+)', markup)
    if avatar_match: avatar = avatar_match.group(1).replace("\\u0026", "&")
    banner = tags.get("channel.banner", "")
    banner_match = re.search(r'"banner"\s*:\s*\{.*?"thumbnails"\s*:\s*\[\s*\{\s*"url"\s*:\s*"([^\"]+)', markup, re.S)
    if banner_match: banner = banner_match.group(1).replace("\\u0026", "&")
    channel_name = tags.get("og:title") or tags.get("title") or name or "YouTube Creator"
    bio = tags.get("og:description") or tags.get("description") or ""
    if channel_id and "/channel/" not in channel_url:
        # Keep the public handle URL when present; the resolved ID is returned separately.
        pass
    return {"channel_url": channel_url, "channel_id": channel_id, "name": channel_name[:160], "brand_name": brand or channel_name[:160], "avatar_url": avatar, "banner_url": banner, "bio": bio[:1200], "featured_video_url": f"https://www.youtube.com/watch?v={video_id}" if video_id else ""}


REEL_VIDEO_URLS = [
    "https://media.w3.org/2010/05/bunny/trailer.mp4",
    "https://media.w3.org/2010/05/sintel/trailer_hd.mp4",
]


async def _migrate_legacy_reel_video_urls():
    legacy_reels = db.exam_reels.find(
        {"video_url": {"$regex": "storage\\.googleapis\\.com", "$options": "i"}},
        {"video_url": 1},
    )
    migrated = 0
    async for reel in legacy_reels:
        await db.exam_reels.update_one(
            {"_id": reel["_id"]},
            {"$set": {"video_url": REEL_VIDEO_URLS[migrated % len(REEL_VIDEO_URLS)]}},
        )
        migrated += 1
    if migrated:
        logger.info("Migrated %s legacy Google Storage reel video URLs", migrated)


async def _seed_reels():
    now = datetime.now(timezone.utc)
    samples = [
        {"id":"reel-pib-1","title":"PIB: New SSC exam alert","summary":"SSC has released a fresh schedule update. Check the official notice before planning your next mock.","category":"Exam Alerts","exam_tags":["SSC"],"media_type":"mp4_url","video_url":REEL_VIDEO_URLS[0],"thumbnail_url":"https://images.unsplash.com/photo-1529107386315-e1a2ed48a620?w=600","source_name":"PIB India","source_url":"https://pib.gov.in","teacher_name":"KapaGlobal Desk","teacher_brand":"KapaGlobal Exam News","teacher_logo_url":"","teacher_channel_url":"https://www.youtube.com/@PIBIndia","audio_url":"","audio_title":"","custom_cta_label":"Open Official Notice","custom_cta_url":"https://pib.gov.in","likes_count":0,"liked_by":[],"comments":[],"shares_count":0,"status":"approved","created_at":now},
        {"id":"reel-polity-1","title":"Article 14 in 45 seconds","summary":"Equality before law and equal protection explained with the exact exam trap.","category":"Polity & Economy","exam_tags":["SSC","UPSC"],"media_type":"mp4_url","video_url":REEL_VIDEO_URLS[1],"thumbnail_url":"https://images.unsplash.com/photo-1524995997946-a1c2e315a42f?w=600","source_name":"Constitution of India","source_url":"https://legislative.gov.in","teacher_name":"Sharma Sir","teacher_brand":"GS by Sharma Sir","teacher_logo_url":"","teacher_channel_url":"https://www.youtube.com/@UPSCOfficial","audio_url":"","audio_title":"","custom_cta_label":"Open Constitution Source","custom_cta_url":"https://legislative.gov.in","likes_count":0,"liked_by":[],"comments":[],"shares_count":0,"status":"approved","created_at":now},
        {"id":"reel-trick-1","title":"Number Series: 3-second elimination","summary":"Spot the second-level difference before you calculate. A 10-second SSC shortcut.","category":"Maths/Reasoning Tricks","exam_tags":["SSC","Railways","Banking"],"media_type":"mp4_url","video_url":REEL_VIDEO_URLS[0],"thumbnail_url":"https://images.unsplash.com/photo-1509228468518-180dd4864904?w=600","source_name":"SSC","source_url":"https://ssc.gov.in","teacher_name":"Ravi Sir","teacher_brand":"Reasoning Rush","teacher_logo_url":"","teacher_channel_url":"https://www.youtube.com/@SSCOfficial","audio_url":"","audio_title":"","custom_cta_label":"Open SSC Official","custom_cta_url":"https://ssc.gov.in","likes_count":0,"liked_by":[],"comments":[],"shares_count":0,"status":"approved","created_at":now},
        {"id":"reel-current-1","title":"Today’s current affair: one-minute recap","summary":"A crisp exam-linked recap with the exact why-it-matters angle.","category":"Current Affairs","exam_tags":["UPSC","SSC","Banking"],"media_type":"mp4_url","video_url":REEL_VIDEO_URLS[0],"thumbnail_url":"https://images.unsplash.com/photo-1504711434969-e33886168f5c?w=600","source_name":"The Hindu","source_url":"https://thehindu.com","teacher_name":"Neha Ma'am","teacher_brand":"Current Affairs by Neha","teacher_logo_url":"","teacher_channel_url":"https://www.youtube.com/@PIBIndia","audio_url":"","audio_title":"","custom_cta_label":"Read Full Article","custom_cta_url":"https://thehindu.com","likes_count":0,"liked_by":[],"comments":[],"shares_count":0,"status":"approved","created_at":now},
        {"id":"reel-motiv-1","title":"Rank pressure: reset in 60 seconds","summary":"Your next attempt is not a verdict. It is a data point. Reset, revise, return.","category":"Motivational","exam_tags":["SSC","UPSC","Railways","Banking"],"media_type":"mp4_url","video_url":REEL_VIDEO_URLS[1],"thumbnail_url":"https://images.unsplash.com/photo-1522202176988-66273c2fd55f?w=600","source_name":"KapaGlobal Mentor","source_url":"https://kapaglobal.in","teacher_name":"KapaGlobal Mentor","teacher_brand":"Exam Mindset","teacher_logo_url":"","teacher_channel_url":"https://www.youtube.com/@PIBIndia","audio_url":"","audio_title":"","custom_cta_label":"Open Mentor Dashboard","custom_cta_url":"https://kapaglobal.in/dashboard","likes_count":0,"liked_by":[],"comments":[],"shares_count":0,"status":"approved","created_at":now},
        {"id":"reel-nta-1","title":"NTA exam update: official notice check","summary":"Before you plan your date, open the exact official notice and verify the schedule.","category":"Exam Alerts","exam_tags":["NTA","CUET","JEE Main","NEET"],"media_type":"mp4_url","video_url":REEL_VIDEO_URLS[1],"thumbnail_url":"https://images.unsplash.com/photo-1523050854058-8df90110c9f1?w=600","source_name":"NTA","source_url":"https://www.nta.ac.in","teacher_name":"KapaGlobal Desk","teacher_brand":"NTA Exam Updates","teacher_logo_url":"","teacher_channel_url":"https://www.youtube.com/@NTAOfficial","audio_url":"","audio_title":"","custom_cta_label":"Open NTA Official","custom_cta_url":"https://www.nta.ac.in","likes_count":0,"liked_by":[],"comments":[],"shares_count":0,"status":"approved","created_at":now},
    ]
    for sample in samples:
        sample["thumbnail_url"] = ""
        existing = await db.exam_reels.find_one({"id": sample["id"]}, {"_id": 1})
        if existing:
            await db.exam_reels.update_one({"id": sample["id"]}, {"$set": {"media_type": "mp4_url", "video_url": sample["video_url"], "thumbnail_url": ""}})
        else:
            await db.exam_reels.insert_one(sample)


@app.get("/api/reels")
async def get_reels(request: Request, category: str | None = None, exam: str | None = None, creator: str | None = None):
    query: dict = {"status": "approved", "is_active": {"$ne": False}}
    scope = await content_scope(request.headers.get("origin") or request.headers.get("x-tenant-host") or request.headers.get("host"))
    if scope: query = {"$and": [query, scope]}
    if category and category != "All": query["category"] = category
    reels = await db.exam_reels.find(query, {"_id": 0}).sort([("is_featured", -1), ("featured", -1), ("created_at", -1)]).to_list(500)
    if creator:
        creator_key = creator.lower().strip()
        reels = [item for item in reels if str(item.get("teacher_slug", "")).lower() == creator_key or _creator_slug(str(item.get("teacher_name", "Creator")), str(item.get("teacher_channel_url", ""))) == creator_key]
    return JSONResponse(jsonable_encoder(reels), headers={"Cache-Control": "no-store, max-age=0"})


async def _get_reel_in_request_scope(reel_id: str, request: Request) -> dict | None:
    scope = await content_scope(request.headers.get("origin") or request.headers.get("x-tenant-host") or request.headers.get("host"))
    query = {"id": reel_id} if not scope else {"$and": [{"id": reel_id}, scope]}
    return await db.exam_reels.find_one(query)


REEL_EVENT_TYPES = {"impression", "watch_3s", "watch_complete", "like", "save", "share", "comment", "quiz_started", "channel_click", "source_click"}


def _reel_location(request: Request) -> tuple[str, str, str]:
    # Trust only deployment-provided coarse geo headers; never persist a raw IP address.
    city = unquote(request.headers.get("x-vercel-ip-city", "") or request.headers.get("cf-ipcity", "")).strip()
    state = unquote(request.headers.get("x-vercel-ip-country-region", "") or request.headers.get("cf-region", "")).strip()
    country = request.headers.get("x-vercel-ip-country", "") or request.headers.get("cf-ipcountry", "")
    return city[:100] or "Unknown", state[:100] or "Unknown", country[:8].upper() or "Unknown"


def _reel_device(request: Request) -> str:
    explicit = request.headers.get("x-client-platform", "").lower()
    ua = request.headers.get("user-agent", "").lower()
    if "android app" in explicit or "capacitor" in ua or "; wv" in ua:
        return "Android App"
    if "?1" in request.headers.get("sec-ch-ua-mobile", "") or any(token in ua for token in ("mobile", "iphone", "android")):
        return "Mobile"
    return "Desktop"


@app.post("/api/reels/{reel_id}/track")
async def track_reel_event(reel_id: str, body: ReelTelemetryIn, request: Request, user: dict | None = Depends(_current_user_optional)):
    event_type = body.event_type.strip().lower()
    if event_type not in REEL_EVENT_TYPES:
        raise HTTPException(422, "unsupported reel event_type")
    reel = await _get_reel_in_request_scope(reel_id, request)
    if not reel:
        raise HTTPException(404, "reel not found")
    now = datetime.now(timezone.utc)
    city, state, country = _reel_location(request)
    user_id = str(user.get("id", "")) if user else ""
    event = {
        "id": str(uuid.uuid4()), "reel_id": reel_id, "video_id": str(reel.get("video_id", "")),
        "reel_title": str(reel.get("title", ""))[:300], "partner_id": str(reel.get("teacher_id", "")),
        "event_type": event_type, "session_id": body.session_id[:120] or (user_id or "anonymous"),
        "watch_duration_sec": float(body.watch_duration_sec), "video_duration_sec": float(body.video_duration_sec),
        "progress_pct": float(body.progress_pct), "device_type": _reel_device(request),
        "city": city, "state": state, "country": country, "user_id": user_id,
        "user_name": str(user.get("name", ""))[:160] if user else "", "user_email": str(user.get("email", ""))[:254] if user else "",
        "saved": body.saved, "timestamp": now,
    }
    await db.reel_telemetry_events.insert_one(event)
    if user_id:
        profile_set = {"user_id": user_id, "user_name": event["user_name"], "user_email": event["user_email"],
                       "last_city": city, "last_state": state, "last_country": country, "last_active_at": now}
        update: dict[str, Any] = {"$set": profile_set, "$push": {"activity_timeline": {"$each": [{
            "event_type": event_type, "reel_id": reel_id, "reel_title": event["reel_title"], "city": city,
            "state": state, "timestamp": now,
        }], "$sort": {"timestamp": -1}, "$slice": 250}}}
        if event_type == "save":
            update["$addToSet" if body.saved is not False else "$pull"] = {"saved_reel_ids": reel_id}
        elif event_type == "like":
            update["$addToSet"] = {"liked_reel_ids": reel_id}
        elif event_type == "comment":
            update["$addToSet"] = {"commented_reel_ids": reel_id}
        elif event_type == "quiz_started":
            update["$inc"] = {"quiz_count": 1}
        await db.user_activity_profiles.update_one({"user_id": user_id}, update, upsert=True)
    return {"ok": True, "event_id": event["id"]}


async def _reels_by_ids(reel_ids: list[str]) -> dict[str, dict]:
    if not reel_ids:
        return {}
    docs = await db.exam_reels.find({"id": {"$in": list(set(reel_ids))}}, {"_id": 0}).to_list(500)
    return {str(doc.get("id")): doc for doc in docs}


async def _admin_user_profile(user_id: str) -> dict:
    user = await db.users.find_one({"id": user_id}, {"_id": 0, "password_hash": 0}) or {}
    profile = await db.user_activity_profiles.find_one({"user_id": user_id}, {"_id": 0}) or {}
    target = await db.user_target_exams.find_one({"user_id": user_id}, {"_id": 0}) or {}
    events = await db.reel_telemetry_events.find({"user_id": user_id}, {"_id": 0}).sort("timestamp", -1).to_list(5000)
    sessions: dict[tuple[str, str], dict] = {}
    for event in events:
        if event.get("event_type") in {"watch_3s", "watch_complete"}:
            key = (event.get("reel_id", ""), event.get("session_id", ""))
            session = sessions.setdefault(key, {"duration": 0.0, "seen": False})
            session["duration"] = max(session["duration"], float(event.get("watch_duration_sec", 0) or 0))
            session["seen"] = True
    watched_ids = list(dict.fromkeys(key[0] for key in sessions if key[0]))
    saved_ids = profile.get("saved_reel_ids", [])
    liked_ids = profile.get("liked_reel_ids", [])
    commented_ids = profile.get("commented_reel_ids", [])
    reel_map = await _reels_by_ids(watched_ids + saved_ids + liked_ids + commented_ids)
    def cards(ids: list[str]) -> list[dict]:
        return [{"id": rid, "title": reel_map.get(rid, {}).get("title", "Reel")} for rid in dict.fromkeys(ids)]
    exams = target.get("target_exams", [])
    return jsonable_encoder({
        "user_id": user_id, "name": user.get("name") or profile.get("user_name", "Student"),
        "email": user.get("email") or profile.get("user_email", ""),
        "target_exams": [item.get("exam_name", item) if isinstance(item, dict) else item for item in exams],
        "last_city": profile.get("last_city", "Unknown"), "last_state": profile.get("last_state", "Unknown"),
        "last_country": profile.get("last_country", "Unknown"), "total_reels_watched": len(sessions),
        "total_watch_time_minutes": round(sum(item["duration"] for item in sessions.values()) / 60, 1),
        "saved_reels": cards(saved_ids), "liked_reels": cards(liked_ids), "commented_reels": cards(commented_ids),
        "quizzes_attempted": int(profile.get("quiz_count", 0)),
        "activity_timeline": profile.get("activity_timeline", [])[:250], "last_active_at": profile.get("last_active_at"),
    })


@app.get("/api/admin/users/{user_id}/profile")
async def admin_user_profile(user_id: str, admin: dict = Depends(_require_super_admin)):
    return await _admin_user_profile(user_id)


@app.get("/api/admin/analytics/users")
async def admin_user_analytics(admin: dict = Depends(_require_super_admin)):
    profiles = await db.user_activity_profiles.find({}, {"_id": 0}).sort("last_active_at", -1).to_list(1000)
    rows = []
    for profile in profiles:
        user_id = str(profile.get("user_id", ""))
        events = await db.reel_telemetry_events.find({"user_id": user_id, "event_type": {"$in": ["watch_3s", "watch_complete"]}}, {"reel_id": 1, "session_id": 1, "watch_duration_sec": 1}).to_list(5000)
        grouped: dict[tuple[str, str], float] = {}
        for event in events:
            key = (event.get("reel_id", ""), event.get("session_id", ""))
            grouped[key] = max(grouped.get(key, 0), float(event.get("watch_duration_sec", 0) or 0))
        rows.append({"user_id": user_id, "name": profile.get("user_name", "Student"), "email": profile.get("user_email", ""),
                     "city": profile.get("last_city", "Unknown"), "state": profile.get("last_state", "Unknown"),
                     "saved_reels_count": len(profile.get("saved_reel_ids", [])), "watch_time_minutes": round(sum(grouped.values()) / 60, 1),
                     "total_reels_watched": len(grouped), "last_active_at": profile.get("last_active_at")})
    return {"users": rows}


@app.get("/api/admin/drilldown/{metric_key}")
async def admin_dashboard_drilldown(metric_key: str, admin: dict = Depends(_require_admin)):
    """Live, bounded record explorer for each dashboard KPI card."""
    from fastapi.responses import JSONResponse
    key = re.sub(r"[^a-z0-9]+", "_", metric_key.lower()).strip("_")
    aliases = {
        "students": "students", "new_this_week": "new_students", "new_this_week_students": "new_students",
        "mcq_attempts": "attempts", "tests_taken": "test_attempts", "tests": "tests",
        "questions": "questions", "mains_questions": "mains_questions", "mains_evaluated": "mains_answers",
        "current_affairs": "current_affairs", "boards": "boards", "board_posts": "board_posts",
        "courses": "courses", "products": "products", "reels": "reels",
        "partner_vendors": "partners", "partners": "partners", "saas_tenants": "tenants",
        "materials": "materials",
    }
    kind = aliases.get(key)
    if not kind:
        raise HTTPException(404, "unknown dashboard metric")
    projection = {"_id": 0, "password_hash": 0, "password": 0}
    now = datetime.now(timezone.utc)
    docs: list[dict] = []
    if kind in {"students", "new_students"}:
        query = {"role": {"$nin": ["admin", "manager", "partner"]}}
        if kind == "new_students": query["created_at"] = {"$gte": now - timedelta(days=7)}
        docs = await db.users.find(query, projection).sort("created_at", -1).to_list(500)
        user_ids = [str(row.get("id", "")) for row in docs]
        profiles = {str(p.get("user_id")): p async for p in db.user_activity_profiles.find({"user_id": {"$in": user_ids}}, {"_id": 0})} if user_ids else {}
        targets = {str(p.get("user_id")): p async for p in db.user_target_exams.find({"user_id": {"$in": user_ids}}, {"_id": 0})} if user_ids else {}
        score_stats = {}
        if user_ids:
            async for item in db.test_attempts.aggregate([{"$match": {"user_id": {"$in": user_ids}}}, {"$group": {"_id": "$user_id", "count": {"$sum": 1}, "avg_score": {"$avg": {"$cond": [{"$gt": ["$max_score", 0]}, {"$multiply": [{"$divide": ["$score", "$max_score"]}, 100]}, 0]}}}}]): score_stats[str(item["_id"])] = item
        for row in docs:
            uid = str(row.get("id", "")); profile = profiles.get(uid, {}); target = targets.get(uid, {}); stats = score_stats.get(uid, {})
            row.update({"target_exams": target.get("target_exams", []), "city": profile.get("last_city", "Unknown"), "state": profile.get("last_state", "Unknown"), "reels_saved": len(profile.get("saved_reel_ids", [])), "last_active_at": profile.get("last_active_at") or row.get("last_login_at"), "target_url": f"/admin?user={uid}"})
            row["tests_taken"] = int(stats.get("count", 0)); row["avg_score_pct"] = round(float(stats.get("avg_score", 0) or 0), 1)
    elif kind == "attempts":
        docs = await db.attempts.find({}, projection).sort("created_at", -1).to_list(500)
        qids = list({str(row.get("question_id", "")) for row in docs if row.get("question_id")})
        questions = {str(q.get("id")): q for q in await db.questions.find({"id": {"$in": qids}}, {"_id": 0, "id": 1, "question_text": 1}).to_list(500)} if qids else {}
        user_ids = list({str(row.get("user_id", "")) for row in docs if row.get("user_id")}); users = {str(u.get("id")): u for u in await db.users.find({"id": {"$in": user_ids}}, {"_id": 0, "id": 1, "name": 1}).to_list(500)} if user_ids else {}
        for row in docs: row["question_title"] = questions.get(str(row.get("question_id")), {}).get("question_text", "Question"); row["user_name"] = users.get(str(row.get("user_id")), {}).get("name", "Student"); row["target_url"] = f"/admin?tab=questions&item={row.get('question_id','')}"
    elif kind == "test_attempts":
        docs = await db.test_attempts.find({}, projection).sort("submitted_at", -1).to_list(500)
        test_ids = list({str(row.get("test_id", "")) for row in docs if row.get("test_id")})
        tests = {str(t.get("id")): t for t in await db.tests.find({"id": {"$in": test_ids}}, {"_id": 0, "id": 1, "title": 1}).to_list(500)} if test_ids else {}
        user_ids = list({str(row.get("user_id", "")) for row in docs if row.get("user_id")}); users = {str(u.get("id")): u for u in await db.users.find({"id": {"$in": user_ids}}, {"_id": 0, "id": 1, "name": 1}).to_list(500)} if user_ids else {}
        for row in docs: row["test_title"] = tests.get(str(row.get("test_id")), {}).get("title", "Test"); row["user_name"] = users.get(str(row.get("user_id")), {}).get("name", "Student"); row["percentage"] = round(float(row.get("score", 0) or 0) * 100 / max(1, float(row.get("max_score", 0) or 0)), 1); row["target_url"] = f"/test-series/{row.get('test_id','')}"
    elif kind == "reels":
        docs = await db.exam_reels.find({}, projection).sort("created_at", -1).to_list(500)
        for row in docs: row["author_name"] = row.get("teacher_name") or row.get("author_name") or "Platform"; row["author_role"] = "Partner Teacher" if row.get("teacher_id") else "Admin"; row["target_url"] = f"/reels?reel={row.get('id','')}"
    elif kind == "partners":
        docs = await db.partner_teachers.find({}, projection).sort("created_at", -1).to_list(500)
        for row in docs: row["author_name"] = row.get("teacher_name", "Partner Teacher"); row["target_url"] = "/partner"
    elif kind == "tenants":
        docs = await db.saas_tenants.find({}, projection).sort("created_at", -1).to_list(500)
        for row in docs: row["author_name"] = row.get("owner_name", "Academy Owner"); row["target_url"] = "/admin?tab=saas-tenants"
    else:
        collection, title_key, path = {
            "tests": ("tests", "title", "/tests/"), "questions": ("questions", "question_text", "/admin?tab=questions&item="),
            "mains_questions": ("mains_questions", "question_text", "/mains/"), "mains_answers": ("mains_answers", "question_text", "/admin?tab=mains&item="),
            "current_affairs": ("current_affairs", "title", "/current-affairs/"), "boards": ("boards", "name", "/desk/"),
            "board_posts": ("board_posts", "title", "/notifications/"), "courses": ("courses", "title", "/courses/"),
            "products": ("products", "title", "/store/"), "materials": ("materials", "title", "/materials/"),
        }[kind]
        docs = await db[collection].find({}, projection).sort("created_at", -1).to_list(500)
        user_map = {}
        if kind == "mains_answers":
            user_ids = list({str(row.get("user_id", "")) for row in docs if row.get("user_id")})
            user_map = {str(u.get("id")): u async for u in db.users.find({"id": {"$in": user_ids}}, {"_id": 0, "id": 1, "name": 1, "email": 1})} if user_ids else {}
        test_ids = [str(row.get("id", "")) for row in docs] if kind == "tests" else []
        attempt_counts = {}
        if test_ids:
            for item in await db.test_attempts.find({"test_id": {"$in": test_ids}}, {"test_id": 1, "score": 1, "max_score": 1}).to_list(100000):
                entry = attempt_counts.setdefault(str(item.get("test_id")), {"count": 0, "sum": 0.0})
                entry["count"] += 1; entry["sum"] += float(item.get("score", 0) or 0) * 100 / max(1, float(item.get("max_score", 0) or 0))
        for row in docs:
            rid = str(row.get("id", "")); row.setdefault("title", row.get(title_key, "Untitled")); row["author_name"] = row.get("created_by_name") or row.get("author_name") or row.get("teacher_name") or row.get("created_by") or ("Auto-Sync" if row.get("source") else "Platform Admin"); row["author_role"] = row.get("author_role") or ("Auto-Sync" if row.get("source") else "Creator"); row["folder_path"] = row.get("folder_path") or row.get("exam_name") or row.get("category") or "—"; row["target_url"] = path + str(row.get("slug") or rid)
            if kind == "mains_answers":
                student = user_map.get(str(row.get("user_id", "")), {})
                row["student_name"] = student.get("name", "Student"); row["student_email"] = student.get("email", ""); row["evaluator_status"] = row.get("status", "Awaiting review")
            if kind == "tests": row["attempts_count"] = attempt_counts.get(rid, {}).get("count", 0); row["avg_score"] = round(attempt_counts[rid]["sum"] / attempt_counts[rid]["count"], 1) if attempt_counts.get(rid, {}).get("count") else 0; row["question_count"] = len(row.get("question_ids", []))
        if kind == "questions" and docs:
            question_ids = [str(row.get("id", "")) for row in docs]; stats = {}
            async for item in db.attempts.aggregate([{"$match": {"question_id": {"$in": question_ids}}}, {"$group": {"_id": "$question_id", "total": {"$sum": 1}, "wrong": {"$sum": {"$cond": [{"$eq": ["$is_correct", False]}, 1, 0]}}}}]): stats[str(item["_id"])] = item
            for row in docs:
                stat = stats.get(str(row.get("id", "")), {}); total = int(stat.get("total", 0)); wrong = int(stat.get("wrong", 0)); row["wrong_attempt_pct"] = round(wrong * 100 / total, 1) if total else 0; row["attempts_count"] = total
    items = jsonable_encoder(docs)
    count_collection = {"students":"users","new_students":"users","attempts":"attempts","test_attempts":"test_attempts","tests":"tests","questions":"questions","mains_questions":"mains_questions","mains_answers":"mains_answers","current_affairs":"current_affairs","boards":"boards","board_posts":"board_posts","courses":"courses","products":"products","reels":"exam_reels","partners":"partner_teachers","tenants":"saas_tenants","materials":"materials"}[kind]
    count_query = {"role": {"$nin": ["admin", "manager", "partner"]}, "created_at": {"$gte": now - timedelta(days=7)}} if kind == "new_students" else ({"role": {"$nin": ["admin", "manager", "partner"]}} if kind == "students" else {})
    total_count = await db[count_collection].count_documents(count_query)
    return JSONResponse({"metric_key": key, "items": items, "count": total_count}, headers={"Cache-Control": "no-store, max-age=0"})


@app.get("/api/admin/activity-stream")
async def admin_activity_stream(admin: dict = Depends(_require_admin)):
    from fastapi.responses import JSONResponse
    sources = [("exam_reels", "reels", "title", "/reels?reel="), ("tests", "test", "title", "/tests/"), ("current_affairs", "current_affair", "title", "/current-affairs/"), ("board_posts", "board_post", "title", "/notifications/"), ("courses", "course", "title", "/courses/"), ("products", "product", "title", "/store/"), ("users", "signup", "name", "/admin?user=")]
    events = []
    for collection, event_type, title_key, prefix in sources:
        docs = await db[collection].find({}, {"_id": 0, "password_hash": 0}).sort("created_at", -1).to_list(20)
        for row in docs:
            rid = str(row.get("id", "")); when = row.get("created_at") or row.get("submitted_at")
            events.append({"id": f"{event_type}:{rid}", "event_type": event_type, "title": str(row.get(title_key) or row.get("teacher_name") or row.get("email") or "Activity"), "author_name": row.get("created_by_name") or row.get("author_name") or row.get("teacher_name") or row.get("name") or row.get("created_by") or ("Auto-Sync" if row.get("source") else "Platform"), "author_role": row.get("author_role") or ("Auto-Sync" if row.get("source") else event_type.replace("_", " ").title()), "target_url": prefix + str(row.get("slug") or rid), "folder_path": row.get("folder_path") or row.get("category") or row.get("exam_category") or "—", "created_at": when, "metrics": {"status": row.get("status") or row.get("state") or ("published" if row.get("published") else ""), "views": row.get("views", row.get("views_count", 0))}})
    events.sort(key=lambda row: str(row.get("created_at") or ""), reverse=True)
    return JSONResponse({"events": jsonable_encoder(events[:80])}, headers={"Cache-Control": "no-store, max-age=0"})


VISITOR_SOURCE_CHANNELS = {
    "instagram": "Instagram",
    "youtube": "YouTube",
    "indiamart": "IndiaMART",
    "flipkart": "Flipkart",
    "amazon": "Amazon",
    "meesho": "Meesho",
    "booksdom": "Booksdom",
    "kapamart": "KapaMart",
    "whatsapp": "WhatsApp",
}


def _journey_source(utm_source: str, referrer_url: str) -> tuple[str, str]:
    source_key = re.sub(r"[^a-z0-9]", "", utm_source.lower())
    if source_key in VISITOR_SOURCE_CHANNELS:
        return VISITOR_SOURCE_CHANNELS[source_key], ""
    try:
        parsed = urlparse(referrer_url)
        host = (parsed.hostname or "").lower().removeprefix("www.")
    except (TypeError, ValueError):
        host = ""
    source_domains = (
        (("instagram.com",), "Instagram"),
        (("youtube.com", "youtu.be"), "YouTube"),
        (("indiamart.com",), "IndiaMART"),
        (("flipkart.com",), "Flipkart"),
        (("amazon.in", "amazon.com"), "Amazon"),
        (("meesho.com",), "Meesho"),
        (("booksdom.com",), "Booksdom"),
        (("kapamart.in",), "KapaMart"),
        (("wa.me", "whatsapp.com"), "WhatsApp"),
    )
    for domains, label in source_domains:
        if any(host == domain or host.endswith(f".{domain}") for domain in domains):
            return label, host
    return ("Direct" if not host else "Organic Search"), host[:253]


def _journey_intent(paths: list[str], actions: list[str]) -> tuple[str, int, str]:
    content = " ".join(paths).lower()
    clicked = len([action for action in actions if action])
    rules = (
        (("print", "publish"), "Print & Publish enquiry", "print_clients"),
        (("franchise", "dark-store", "dark_store", "driver"), "Franchise or delivery partner interest", "franchise_delivery"),
        (("seller", "vendor", "booksdom", "kapamart", "marketplace"), "Seller or marketplace interest", "vendors"),
        (("partner", "teacher", "course", "batch", "creatorhub"), "Teacher or creator partnership interest", "teachers_creators"),
        (("affiliate", "reel", "creator"), "Social creator or affiliate interest", "social_creators"),
        (("test", "exam", "student", "dashboard", "current-affairs"), "Student and exam preparation interest", "students"),
    )
    for tokens, reason, department in rules:
        if any(token in content for token in tokens):
            score = min(100, 25 + min(len(set(paths)), 8) * 5 + min(clicked, 5) * 5)
            return reason, score, department
    score = min(55, 10 + min(len(set(paths)), 5) * 5 + min(clicked, 3) * 5)
    return "General site exploration", score, "students"


def _journey_profile_city_state(user: dict | None) -> str:
    if not user:
        return "Unknown"
    address = user.get("address") if isinstance(user.get("address"), dict) else {}
    city = str(address.get("city") or user.get("city") or "").strip()
    state = str(address.get("state") or user.get("state") or "").strip()
    if not city and not state:
        return "Unknown"
    return ", ".join(part for part in (city, state) if part)[:120]


@app.post("/api/analytics/journey-beacon")
async def visitor_journey_beacon(
    body: JourneyBeaconIn,
    user: dict | None = Depends(_current_user_optional),
):
    now = datetime.now(timezone.utc)
    timeline = []
    for entry in body.page_timeline:
        parsed_path = urlparse(entry.path)
        path = parsed_path.path.strip()
        if not path.startswith("/") or path.startswith("//") or len(path) > 300:
            raise HTTPException(422, "Journey paths must be local site paths")
        timeline.append({
            "path": path,
            "title": re.sub(r"[\x00-\x1f\x7f]", "", entry.title).strip()[:160],
            "entered_at": entry.entered_at,
            "dwell_seconds": entry.dwell_seconds,
            "action_clicked": re.sub(r"[\x00-\x1f\x7f]", "", entry.action_clicked).strip()[:100],
        })
    source, referrer_domain = _journey_source(body.utm_source, body.referrer_url)
    campaign = re.sub(r"[^A-Za-z0-9._-]", "", body.utm_campaign)[:120]
    pages = [entry["path"] for entry in timeline]
    actions = [entry["action_clicked"] for entry in timeline]
    intent_reason, lead_score, department = _journey_intent(pages, actions)
    user_id = str(user.get("id", "")) if user else ""
    city_state = _journey_profile_city_state(user)
    last_path = timeline[-1]["path"]
    update = {
        "user_id": user_id,
        "source_channel": source,
        "utm_campaign": campaign,
        "referrer_domain": referrer_domain,
        "city_state": city_state,
        "device_type": body.device_type,
        "inferred_intent_reason": intent_reason,
        "lead_score_0_100": lead_score,
        "department": department,
        "exit_page": last_path,
        "last_seen_at": now,
        "updated_at": now,
        "expires_at": now + timedelta(days=90),
    }
    await db.visitor_journeys.update_one(
        {"session_id": body.session_id},
        {
            "$set": update,
            "$push": {"page_timeline": {"$each": timeline, "$slice": -200}},
            "$setOnInsert": {
                "session_id": body.session_id,
                "first_seen_at": now,
                "pipeline_stage": "New",
                "conversion_status": "Not recorded",
                "priority": "Hot" if lead_score >= 75 else "Warm" if lead_score >= 45 else "Normal",
                "team_assignment": "",
                "next_follow_up_at": None,
                "call_notes": [],
            },
        },
        upsert=True,
    )
    return {"ok": True, "session_id": body.session_id}


@app.get("/api/admin/crm/leads")
async def admin_crm_leads(days: int = 30, _admin: dict = Depends(_require_super_admin)):
    if days not in {-1, 0, 1, 7, 30}:
        raise HTTPException(422, "days must be -1, 0, 1, 7 or 30")
    now = datetime.now(timezone.utc)
    if days == -1:
        query = {"last_seen_at": {"$gte": now - timedelta(days=2), "$lt": now - timedelta(days=1)}}
    else:
        query = {} if days == 0 else {"last_seen_at": {"$gte": now - timedelta(days=days)}}
    journeys = await db.visitor_journeys.find(query, {"_id": 0}).sort("last_seen_at", -1).to_list(3000)
    user_ids = list({str(row.get("user_id")) for row in journeys if row.get("user_id")})
    users = {}
    if user_ids:
        users = {
            str(row.get("id")): row
            async for row in db.users.find(
                {"id": {"$in": user_ids}},
                {"_id": 0, "id": 1, "name": 1, "email": 1, "mobile": 1, "phone": 1},
            )
        }
    for journey in journeys:
        user = users.get(str(journey.get("user_id", "")), {})
        journey["name"] = user.get("name", "Guest visitor")
        journey["email"] = user.get("email", "")
        journey["phone"] = user.get("mobile") or user.get("phone") or ""
        journey["conversion_status"] = journey.get("conversion_status", "Not recorded")
        journey["page_timeline"] = journey.get("page_timeline", [])[-200:]
    total = len(journeys)
    active_sessions = 0
    for row in journeys:
        last_seen = row.get("last_seen_at")
        if isinstance(last_seen, datetime):
            last_seen = last_seen.replace(tzinfo=timezone.utc) if last_seen.tzinfo is None else last_seen.astimezone(timezone.utc)
            active_sessions += int(now - last_seen <= timedelta(minutes=5))
    sources: dict[str, int] = {}
    departments: dict[str, int] = {}
    cities: dict[str, int] = {}
    exits: dict[str, int] = {}
    pipeline_stages: dict[str, int] = {}
    engagement: dict[str, dict[str, int]] = {}
    activities = []
    for row in journeys:
        source = str(row.get("source_channel", "Direct"))
        sources[source] = sources.get(source, 0) + 1
        department = str(row.get("department", "students"))
        departments[department] = departments.get(department, 0) + 1
        stage = str(row.get("pipeline_stage", "New"))
        pipeline_stages[stage] = pipeline_stages.get(stage, 0) + 1
        city_state = str(row.get("city_state", "Unknown"))
        cities[city_state] = cities.get(city_state, 0) + 1
        exit_page = str(row.get("exit_page", "Unknown"))
        exits[exit_page] = exits.get(exit_page, 0) + 1
        for page in row.get("page_timeline", []):
            if not isinstance(page, dict):
                continue
            path = str(page.get("path", "Unknown"))
            entry = engagement.setdefault(path, {"visits": 0, "dwell_seconds": 0})
            entry["visits"] += 1
            entry["dwell_seconds"] += int(page.get("dwell_seconds", 0) or 0)
        activities.append({
            "id": row.get("session_id", ""),
            "name": row.get("name", "Guest visitor"),
            "source_channel": source,
            "inferred_intent_reason": row.get("inferred_intent_reason", ""),
            "lead_score_0_100": int(row.get("lead_score_0_100", 0) or 0),
            "exit_page": exit_page,
            "current_page": str((row.get("page_timeline") or [{}])[-1].get("path", exit_page)),
            "dwell_seconds": int((row.get("page_timeline") or [{}])[-1].get("dwell_seconds", 0) or 0),
            "last_seen_at": row.get("last_seen_at"),
        })
    top_engagement = [
        {"path": path, **metrics, "avg_dwell_seconds": round(metrics["dwell_seconds"] / max(1, metrics["visits"]))}
        for path, metrics in sorted(engagement.items(), key=lambda item: item[1]["dwell_seconds"], reverse=True)[:12]
    ]
    dropoffs = [{"path": path, "count": count} for path, count in sorted(exits.items(), key=lambda item: item[1], reverse=True)[:12]]
    return jsonable_encoder({
        "journeys": journeys,
        "summary": {
            "total_sessions": total,
            "active_sessions": active_sessions,
            "high_intent": sum(1 for row in journeys if int(row.get("lead_score_0_100", 0) or 0) >= 70),
            "converted": pipeline_stages.get("Converted", 0),
            "known_regions": sum(count for region, count in cities.items() if region != "Unknown"),
            "sources": [{"source": key, "count": value} for key, value in sorted(sources.items(), key=lambda item: item[1], reverse=True)],
            "departments": [{"department": key, "count": value} for key, value in sorted(departments.items(), key=lambda item: item[1], reverse=True)],
            "pipeline_stages": [{"stage": key, "count": value} for key, value in sorted(pipeline_stages.items(), key=lambda item: item[1], reverse=True)],
            "cities": [{"city_state": key, "count": value} for key, value in sorted(cities.items(), key=lambda item: item[1], reverse=True)[:20]],
            "top_engagement_pages": top_engagement,
            "dropoff_pages": dropoffs,
            "recent_activity": sorted(activities, key=lambda row: str(row["last_seen_at"] or ""), reverse=True)[:12],
        },
    })


@app.put("/api/admin/crm/leads/{lead_id}")
async def update_crm_journey(
    lead_id: str,
    body: CrmJourneyUpdateIn,
    admin: dict = Depends(_require_super_admin),
):
    current = await db.visitor_journeys.find_one({"session_id": lead_id}, {"_id": 0, "session_id": 1})
    if not current:
        raise HTTPException(404, "Visitor journey not found")
    updates = body.model_dump(exclude_unset=True, exclude={"call_note"})
    if "team_assignment" in updates:
        updates["team_assignment"] = str(updates["team_assignment"] or "").strip()
    if updates.get("pipeline_stage") == "Converted":
        updates["conversion_status"] = "Converted"
    if updates:
        updates["updated_at"] = datetime.now(timezone.utc)
    update_doc: dict[str, Any] = {}
    if updates:
        update_doc["$set"] = updates
    if body.call_note and body.call_note.strip():
        note = {
            "id": str(uuid.uuid4()),
            "text": body.call_note.strip(),
            "author": str(admin.get("name") or admin.get("email") or "Admin")[:120],
            "created_at": datetime.now(timezone.utc),
        }
        update_doc["$push"] = {"call_notes": {"$each": [note], "$slice": -100}}
        update_doc.setdefault("$set", {})["updated_at"] = datetime.now(timezone.utc)
    if update_doc:
        await db.visitor_journeys.update_one({"session_id": lead_id}, update_doc)
    return {"ok": True, "lead_id": lead_id}


@app.get("/api/admin/crm/leads/{lead_id}")
async def admin_crm_journey_detail(lead_id: str, _admin: dict = Depends(_require_super_admin)):
    journey = await db.visitor_journeys.find_one({"session_id": lead_id}, {"_id": 0})
    if not journey:
        raise HTTPException(404, "Visitor journey not found")
    user_id = str(journey.get("user_id") or "")
    user = await db.users.find_one(
        {"id": user_id},
        {"_id": 0, "name": 1, "email": 1, "mobile": 1, "phone": 1},
    ) if user_id else None
    journey["name"] = (user or {}).get("name", "Guest visitor")
    journey["email"] = (user or {}).get("email", "")
    journey["phone"] = (user or {}).get("mobile") or (user or {}).get("phone") or ""
    journey["page_timeline"] = journey.get("page_timeline", [])[-200:]
    return jsonable_encoder(journey)


@app.get("/api/admin/analytics/campaign-qr")
async def admin_campaign_qr(url: str, _admin: dict = Depends(_require_super_admin)):
    if len(url) > 2000:
        raise HTTPException(422, "Campaign URL is too long")
    try:
        parsed = urlparse(url)
        hostname = (parsed.hostname or "").lower().rstrip(".")
        valid = parsed.scheme.lower() == "https" and hostname in {"kapaglobal.in", "www.kapaglobal.in"}
    except (TypeError, ValueError):
        valid = False
    if not valid:
        raise HTTPException(422, "QR codes may only target an HTTPS KapaGlobal link")
    import qrcode
    from qrcode.image.svg import SvgPathImage

    image = qrcode.make(url, image_factory=SvgPathImage, box_size=6, border=2)
    output = io.BytesIO()
    image.save(output)
    return Response(content=output.getvalue(), media_type="image/svg+xml", headers={"Cache-Control": "private, no-store"})


def _normalized_quiz_items(items: list[dict], count: int) -> list[dict]:
    clean = []
    for item in items[:count]:
        opts_en = item.get("options_en") or item.get("options") or []
        opts_hi = item.get("options_hi") or opts_en
        if isinstance(opts_en, dict): opts_en = [opts_en.get(key, {}) for key in ("A", "B", "C", "D")]
        if isinstance(opts_hi, dict): opts_hi = [opts_hi.get(key, {}) for key in ("A", "B", "C", "D")]
        opts_en = [{"key": str(opt.get("key") or "ABCD"[i]), "text": str(opt.get("text", ""))} if isinstance(opt, dict) else {"key": "ABCD"[i], "text": str(opt)} for i, opt in enumerate(opts_en)]
        opts_hi = [{"key": str(opt.get("key") or "ABCD"[i]), "text": str(opt.get("text", ""))} if isinstance(opt, dict) else {"key": "ABCD"[i], "text": str(opt)} for i, opt in enumerate(opts_hi)]
        answer = str(item.get("answer_key", "A")).upper().strip()
        if len(opts_en) != 4 or len(opts_hi) != 4 or answer not in {"A", "B", "C", "D"}:
            continue
        clean.append({"id": str(uuid.uuid4()), "question_en": str(item.get("question_en") or item.get("question_text") or ""),
            "question_hi": str(item.get("question_hi") or item.get("question_en") or item.get("question_text") or ""),
            "options_en": opts_en, "options_hi": opts_hi, "answer_key": answer,
            "explanation_en": str(item.get("explanation_en") or item.get("explanation") or "Review the concept and eliminate distractors."),
            "explanation_hi": str(item.get("explanation_hi") or item.get("explanation") or "अवधारणा को समझें और गलत विकल्पों को हटाएँ।"),
            "chapter": str(item.get("chapter") or ""), "difficulty": str(item.get("difficulty") or "moderate")})
    return clean


async def _generate_reel_quiz(reel: dict, question_count: int | None = None, duration_minutes: int | None = None) -> dict:
    settings = await db.site_settings.find_one({"key": "main"}) or {}
    config = {**PUBLIC_SITE_SETTINGS_DEFAULTS["reel_quiz_config"], **(settings.get("reel_quiz_config") or {})}
    count = max(3, min(20, int(question_count or config["default_question_count"])))
    duration = max(1, min(30, int(duration_minutes or config["default_duration_minutes"])))
    topic = f"{reel.get('title', '')}. {reel.get('summary', '')}. Category: {reel.get('category', 'General')}"
    raw_items = await _llm_bilingual_mcqs(topic, count, str(reel.get("category") or "Mixed"), "Moderate")
    questions = _normalized_quiz_items(raw_items, count)
    if len(questions) < 3:
        raise HTTPException(502, "AI quiz generation returned fewer than three valid bilingual questions")
    from models.content import Question, TestSeries
    question_models = []
    for item in questions:
        question_models.append(Question(kind="ai", subject=str(reel.get("category") or "Mixed"), topic=item["chapter"], topic_tag=item["chapter"],
            question_text=item["question_en"], question_en=item["question_en"], question_hi=item["question_hi"],
            options=item["options_en"], options_en=item["options_en"], options_hi=item["options_hi"], answer_key=item["answer_key"],
            explanation=item["explanation_en"], heavy_explanation=item["explanation_en"], difficulty=item["difficulty"], created_by="reel-quiz-engine"))
    question_records = [question.model_dump() for question in question_models]
    if reel.get("tenant_id"):
        for item in question_records: item["tenant_id"] = reel["tenant_id"]
    await db.questions.insert_many(question_records)
    test = TestSeries(title=f"{reel.get('title', 'Reel')} · Quick CBT Quiz", description="Bilingual practice quiz generated for this reel.", subject=str(reel.get("category") or "Mixed"), subjects=[str(reel.get("category") or "Mixed")], kind="full", exam_category=str(reel.get("category") or "Reel Quiz"), difficulty="medium", duration_mins=duration, marks_per_q=float(config.get("marks_correct", 2)), negative=float(config.get("marks_wrong", 0.5)), marks_correct=float(config.get("marks_correct", 2)), marks_wrong=float(config.get("marks_wrong", 0.5)), question_ids=[question.id for question in question_models], source_url=str(reel.get("video_url", "")), content_provenance="ai_generated", cbt_enabled=True, enforce_fullscreen=True)
    test_record = test.model_dump()
    test_record.update({"creator_id": reel.get("teacher_id", ""), "teacher_id": reel.get("teacher_id", ""), "creator_slug": reel.get("teacher_slug") or _creator_slug(str(reel.get("teacher_name", "Creator")), str(reel.get("teacher_channel_url", ""))), "source_reel_id": reel.get("id", "")})
    if reel.get("tenant_id"): test_record["tenant_id"] = reel["tenant_id"]
    await db.tests.insert_one(test_record)
    updated = {"quiz_questions": questions, "linked_cbt_test_id": test.id, "quiz_verification_status": "ai_draft", "quiz_duration_minutes": duration, "quiz_question_count": len(questions), "quiz_generated_at": datetime.now(timezone.utc)}
    await db.exam_reels.update_one({"id": reel["id"]}, {"$set": updated})
    return {**reel, **updated}


async def _maybe_generate_reel_quiz(reel: dict) -> dict:
    settings = await db.site_settings.find_one({"key": "main"}) or {}
    config = {**PUBLIC_SITE_SETTINGS_DEFAULTS["reel_quiz_config"], **(settings.get("reel_quiz_config") or {})}
    is_youtube = reel.get("media_type") == "youtube_short" or bool(_youtube_id(str(reel.get("video_url", ""))))
    if not config.get("auto_generate_on_upload", True) or not is_youtube:
        return reel
    try:
        return await _generate_reel_quiz(reel)
    except Exception as exc:
        logger.warning("Reel quiz generation failed for %s: %s", reel.get("id"), exc)
        await db.exam_reels.update_one({"id": reel["id"]}, {"$set": {"quiz_questions": [], "linked_cbt_test_id": "", "quiz_verification_status": "ai_draft", "quiz_generation_error": str(exc)[:300]}})
        return reel


@app.get("/api/admin/analytics/overview")
async def admin_reels_analytics_overview(admin: dict = Depends(_require_super_admin)):
    events = await db.reel_telemetry_events.find({}, {"_id": 0}).to_list(100000)
    profiles = await db.user_activity_profiles.find({}, {"_id": 0}).sort("last_active_at", -1).to_list(1000)
    settings = await db.site_settings.find_one({"key": "main"}) or {}
    rpm = float(settings.get("platform_rpm_inr", 45) or 0); share = float(settings.get("partner_revenue_share_pct", 60) or 0)
    views = sum(1 for event in events if event.get("event_type") == "impression")
    state_views: dict[str, int] = {}; city_views: dict[str, int] = {}
    for event in events:
        if event.get("event_type") == "impression":
            state = event.get("state", "Unknown"); city = event.get("city", "Unknown")
            state_views[state] = state_views.get(state, 0) + 1; city_views[city] = city_views.get(city, 0) + 1
    users = []
    for profile in profiles:
        uid = str(profile.get("user_id", "")); user_events = [e for e in events if e.get("user_id") == uid]
        grouped: dict[tuple[str, str], float] = {}
        for event in user_events:
            if event.get("event_type") in {"watch_3s", "watch_complete"}:
                key = (event.get("reel_id", ""), event.get("session_id", "")); grouped[key] = max(grouped.get(key, 0), float(event.get("watch_duration_sec", 0) or 0))
        users.append({"user_id": uid, "name": profile.get("user_name", "Student"), "email": profile.get("user_email", ""),
            "city": profile.get("last_city", "Unknown"), "state": profile.get("last_state", "Unknown"),
            "saved_reels_count": len(profile.get("saved_reel_ids", [])), "watch_time_minutes": round(sum(grouped.values()) / 60, 1), "last_active_at": profile.get("last_active_at")})
    partners = await db.partner_teachers.find({}, {"_id": 0}).to_list(1000)
    partner_rows = []
    for partner in partners:
        pid = str(partner.get("id", "")); partner_views = sum(1 for e in events if e.get("partner_id") == pid and e.get("event_type") == "impression")
        gross = partner_views * rpm / 1000; earned = gross * share / 100; paid = float(partner.get("paid_out_total", 0) or 0)
        partner_rows.append({"partner_id": pid, "teacher_name": partner.get("teacher_name", "Partner"), "views": partner_views,
            "estimated_partner_revenue_inr": round(earned, 2), "platform_net_revenue_inr": round(gross - earned, 2),
            "payout_balance_inr": round(max(0, earned - paid), 2), "paid_out_total_inr": round(paid, 2),
            "last_payout_at": partner.get("last_payout_at"), "payout_status": partner.get("payout_status", "Pending")})
    gross = views * rpm / 1000; partner_net = gross * share / 100
    return jsonable_encoder({"kpis": {"views": views, "watch_time_minutes": round(sum(float(e.get("watch_duration_sec", 0) or 0) for e in events if e.get("event_type") in {"watch_3s", "watch_complete"}) / 60, 1),
        "saves": sum(1 for e in events if e.get("event_type") == "save" and e.get("saved") is not False), "users": len(profiles), "gross_revenue_inr": round(gross, 2), "platform_net_revenue_inr": round(gross - partner_net, 2)},
        "settings": {"platform_rpm_inr": rpm, "partner_revenue_share_pct": share, "reel_quiz_config": {**PUBLIC_SITE_SETTINGS_DEFAULTS["reel_quiz_config"], **(settings.get("reel_quiz_config") or {})}},
        "states": [{"name": k, "views": v} for k, v in sorted(state_views.items(), key=lambda x: -x[1])],
        "cities": [{"name": k, "views": v} for k, v in sorted(city_views.items(), key=lambda x: -x[1])[:20]],
        "audience": users, "partners": partner_rows})


@app.post("/api/admin/partners/{partner_id}/payout")
async def admin_partner_payout(partner_id: str, admin: dict = Depends(_require_super_admin)):
    partner = await db.partner_teachers.find_one({"id": partner_id})
    if not partner:
        raise HTTPException(404, "partner not found")
    settings = await db.site_settings.find_one({"key": "main"}) or {}
    rpm = float(settings.get("platform_rpm_inr", 45) or 0); share = float(settings.get("partner_revenue_share_pct", 60) or 0)
    reels = await db.exam_reels.find({"teacher_id": partner_id}, {"id": 1}).to_list(1000); ids = [r["id"] for r in reels]
    views = await db.reel_telemetry_events.count_documents({"reel_id": {"$in": ids}, "event_type": "impression"}) if ids else 0
    earned = views * rpm * share / 100000; paid = float(partner.get("paid_out_total", 0) or 0); amount = round(max(0, earned - paid), 2)
    now = datetime.now(timezone.utc)
    if amount <= 0:
        return {"ok": True, "amount_inr": 0, "payout_status": "No balance"}
    await db.partner_teachers.update_one({"id": partner_id}, {"$inc": {"paid_out_total": amount}, "$set": {"last_payout_at": now, "last_payout_amount": amount, "payout_status": "Paid"}, "$push": {"payout_history": {"amount_inr": amount, "status": "Paid", "paid_at": now}}})
    return jsonable_encoder({"ok": True, "amount_inr": amount, "payout_status": "Paid", "paid_at": now})


@app.post("/api/reels/{reel_id}/like")
async def reel_like(reel_id: str, request: Request, user: dict = Depends(_require_user)):
    reel = await _get_reel_in_request_scope(reel_id, request)
    if not reel: raise HTTPException(404, "reel not found")
    liked = user["id"] in reel.get("liked_by", [])
    update = {"$inc": {"likes_count": -1 if liked else 1}}
    update["$pull" if liked else "$addToSet"] = {"liked_by": user["id"]}
    await db.exam_reels.update_one({"id": reel_id}, update)
    return {"liked": not liked, "likes_count": max(0, int(reel.get("likes_count", 0)) + (1 if not liked else -1))}


@app.post("/api/reels/{reel_id}/comment")
async def reel_comment(reel_id: str, body: ReelCommentIn, request: Request, user: dict = Depends(_require_user)):
    if not await _get_reel_in_request_scope(reel_id, request): raise HTTPException(404, "reel not found")
    comment = {"user_name": user.get("name", "Aspirant"), "text": body.text.strip(), "created_at": datetime.now(timezone.utc)}
    await db.exam_reels.update_one({"id": reel_id}, {"$push": {"comments": comment}})
    return comment


async def _require_partner_or_admin(request: Request) -> dict:
    user = await _require_user(request)
    if user.get("partner_id"):
        permission = _partner_request_permission(request)
        if permission:
            await _require_portal_permission(user, *permission)
        return user
    if str(user.get("email","")).lower() == "kkchy15121996@gmail.com" and user.get("is_verified") is True and user.get("email_verified") is True:
        return user
    raise HTTPException(status_code=403, detail="partner or admin access only")


@app.post("/api/reels/{reel_id}/reply")
async def reel_reply(reel_id: str, body: ReelReplyIn, user: dict = Depends(_require_partner_or_admin)):
    reel = await db.exam_reels.find_one({"id": reel_id})
    if not reel:
        raise HTTPException(404, "reel not found")
    comments = reel.get("comments", [])
    if body.comment_index < 0 or body.comment_index >= len(comments):
        raise HTTPException(404, "comment not found")
    comments[body.comment_index]["teacher_reply"] = body.text.strip()
    comments[body.comment_index]["teacher_reply_badge"] = "Teacher Reply"
    await db.exam_reels.update_one({"id": reel_id}, {"$set": {"comments": comments}})
    return comments[body.comment_index]


@app.post("/api/reels/{reel_id}/share")
async def reel_share(reel_id: str, request: Request):
    if not await _get_reel_in_request_scope(reel_id, request): raise HTTPException(404, "reel not found")
    await db.exam_reels.update_one({"id": reel_id}, {"$inc": {"shares_count": 1}})
    reel = await db.exam_reels.find_one({"id": reel_id}, {"shares_count": 1})
    return {"shares_count": int(reel.get("shares_count", 0)) if reel else 0}


@app.get("/api/user/followed-teachers")
async def get_followed_teachers(user: dict = Depends(_require_user)):
    doc = await db.user_followed_teachers.find_one({"user_id": user["id"]}) or {}
    return {"followed_teachers": doc.get("followed_teachers", [])}


@app.put("/api/user/followed-teachers")
async def put_followed_teachers(body: dict, user: dict = Depends(_require_user)):
    teachers = body.get("followed_teachers", [])
    if not isinstance(teachers, list):
        raise HTTPException(422, "followed_teachers must be an array")
    await db.user_followed_teachers.update_one({"user_id": user["id"]}, {"$set": {"followed_teachers": teachers}}, upsert=True)
    return {"followed_teachers": teachers}


@app.post("/api/reels/{reel_id}/quiz")
async def reel_quiz(reel_id: str, request: Request, user: dict = Depends(_require_user)):
    reel = await _get_reel_in_request_scope(reel_id, request)
    if not reel:
        raise HTTPException(404, "reel not found")
    if reel.get("linked_cbt_test_id") and await db.tests.find_one({"id": reel["linked_cbt_test_id"]}):
        return {"test_id": reel["linked_cbt_test_id"], "quiz_verification_status": reel.get("quiz_verification_status", "ai_draft")}
    if reel.get("media_type") == "youtube_short":
        reel = await _generate_reel_quiz(reel)
        return {"test_id": reel["linked_cbt_test_id"], "quiz_verification_status": reel.get("quiz_verification_status", "ai_draft")}
    category = reel.get("category", "")
    questions = await db.questions.find({"subject": {"$regex": category.split()[0], "$options": "i"}}).to_list(30)
    if len(questions) < 5:
        questions = await db.questions.find({}).to_list(30)
    if len(questions) < 5:
        raise HTTPException(422, "not enough verified questions for this reel quiz")
    from models.content import TestSeries
    test = TestSeries(
        title=f"5-Q Reel Quiz · {reel.get('title','Exam Reel')}",
        description="Five-question quick quiz generated from the reel's exam topic.",
        subject="Mixed", subjects=["Mixed"], kind="revision", exam_category="Reel Quiz",
        difficulty="medium", duration_mins=10, marks_per_q=2.0, negative=0.5,
        question_ids=[q["id"] for q in questions[:5]], owner_id=user["id"],
        content_provenance="original_practice",
    )
    test_record = test.model_dump()
    test_record["source_reel_id"] = reel_id
    await db.tests.insert_one(test_record)
    return {"test_id": test.id}


@app.post("/api/partner/reels")
async def partner_create_reel(body: ReelIn, request: Request, user: dict = Depends(_require_partner)):
    teacher = await db.partner_teachers.find_one({"id": user.get("partner_id")}) or {}
    status = "approved" if teacher.get("trusted_partner") else "pending"
    creator_name = teacher.get("teacher_name", body.teacher_name); creator_channel = teacher.get("channel_url", body.teacher_channel_url)
    reel = {**body.model_dump(), "id": str(uuid.uuid4()), "teacher_id": user.get("partner_id",""), "teacher_name": creator_name, "teacher_brand": teacher.get("brand_name", body.teacher_brand), "teacher_logo_url": teacher.get("logo_url",""), "teacher_channel_url": creator_channel, "teacher_slug": _creator_slug(creator_name, creator_channel), "likes_count":0,"liked_by":[],"comments":[],"shares_count":0,"status":status,"created_at":datetime.now(timezone.utc)}
    tenant_id = await tenant_id_for_host(request.headers.get("origin") or request.headers.get("x-tenant-host") or request.headers.get("host"))
    if tenant_id: reel["tenant_id"] = tenant_id
    await db.exam_reels.insert_one(reel)
    reel = await _maybe_generate_reel_quiz(reel)
    return reel


@app.post("/api/partner/reels/import-youtube")
async def partner_import_youtube_reels(body: YouTubeReelImportIn, request: Request, user: dict = Depends(_require_partner)):
    teacher = await db.partner_teachers.find_one({"id": user.get("partner_id")}) or {}
    try:
        return await _youtube_import(
            body.source, body.category, body.exam_tags,
            str(teacher.get("teacher_name") or user.get("name") or body.teacher_name),
            str(teacher.get("brand_name") or body.teacher_brand),
            str(teacher.get("channel_url") or body.teacher_channel_url),
            body.summary, "approved", str(user.get("partner_id", "")),
            await tenant_id_for_host(request.headers.get("origin") or request.headers.get("x-tenant-host") or request.headers.get("host")),
        )
    except HTTPException: raise
    except httpx.HTTPError as exc: raise HTTPException(400, f"YouTube sync request failed: {str(exc)[:180] or type(exc).__name__}") from exc


@app.post("/api/reels/{reel_id}/regenerate-quiz")
async def regenerate_reel_quiz(reel_id: str, body: dict, request: Request):
    user = await _require_user(request)
    reel = await db.exam_reels.find_one({"id": reel_id})
    if not reel:
        raise HTTPException(404, "reel not found")
    is_admin = str(user.get("email", "")).lower() == "kkchy15121996@gmail.com" and user.get("is_verified") is True and user.get("email_verified") is True
    if not is_admin and str(user.get("partner_id", "")) != str(reel.get("teacher_id", "")):
        raise HTTPException(403, "only the owning partner or super admin can regenerate this quiz")
    if not is_admin:
        await _require_portal_permission(user, "quiz", "can_edit")
    try:
        return await _generate_reel_quiz(reel, body.get("question_count"), body.get("duration_minutes"))
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("Reel quiz regeneration failed")
        raise HTTPException(502, "AI quiz generation failed; please try again") from exc


@app.put("/api/partner/reels/{reel_id}/quiz")
async def partner_verify_reel_quiz(reel_id: str, body: dict, user: dict = Depends(_require_partner)):
    reel = await db.exam_reels.find_one({"id": reel_id})
    if not reel or str(reel.get("teacher_id", "")) != str(user.get("partner_id", "")):
        raise HTTPException(404, "owned reel not found")
    questions = _normalized_quiz_items(body.get("quiz_questions", []), 20)
    if not 3 <= len(questions) <= 20:
        raise HTTPException(422, "quiz must contain between 3 and 20 valid questions")
    from models.content import Question
    qdocs = []
    for item in questions:
        qdocs.append(Question(kind="ai", subject=str(reel.get("category") or "Mixed"), topic=item["chapter"], topic_tag=item["chapter"], question_text=item["question_en"], question_en=item["question_en"], question_hi=item["question_hi"], options=item["options_en"], options_en=item["options_en"], options_hi=item["options_hi"], answer_key=item["answer_key"], explanation=item["explanation_en"], heavy_explanation=item["explanation_en"], difficulty=item["difficulty"], created_by=user["id"]))
    await db.questions.insert_many([q.model_dump() for q in qdocs])
    test_id = str(reel.get("linked_cbt_test_id") or "")
    from models.content import TestSeries
    if test_id:
        await db.tests.update_one({"id": test_id}, {"$set": {"question_ids": [q.id for q in qdocs], "duration_mins": max(1, min(30, int(body.get("duration_minutes", reel.get("quiz_duration_minutes", 5))))), "marks_per_q": float(body.get("marks_correct", 2)), "negative": float(body.get("marks_wrong", 0.5))}})
    else:
        test = TestSeries(title=f"{reel.get('title', 'Reel')} · Quick CBT Quiz", description="Teacher-verified bilingual reel quiz", subject=str(reel.get("category") or "Mixed"), subjects=[str(reel.get("category") or "Mixed")], kind="full", exam_category=str(reel.get("category") or "Reel Quiz"), difficulty="medium", duration_mins=max(1, min(30, int(body.get("duration_minutes", 5)))), marks_per_q=float(body.get("marks_correct", 2)), negative=float(body.get("marks_wrong", 0.5)), question_ids=[q.id for q in qdocs], source_url=str(reel.get("video_url", "")), content_provenance="original_practice", cbt_enabled=True, enforce_fullscreen=True)
        await db.tests.insert_one(test.model_dump()); test_id = test.id
    updates = {"quiz_questions": questions, "linked_cbt_test_id": test_id, "quiz_verification_status": "partner_verified", "quiz_duration_minutes": max(1, min(30, int(body.get("duration_minutes", reel.get("quiz_duration_minutes", 5))))), "quiz_question_count": len(questions), "quiz_verified_by": user.get("id"), "quiz_verified_at": datetime.now(timezone.utc)}
    await db.exam_reels.update_one({"id": reel_id}, {"$set": updates})
    return jsonable_encoder({**reel, **updates})


@app.post("/api/admin/reels/import-youtube")
async def admin_import_youtube_reels(body: YouTubeReelImportIn, admin: dict = Depends(_require_super_admin)):
    try:
        return await _youtube_import(
            body.source, body.category, body.exam_tags,
            body.teacher_name or str(admin.get("name") or "KapaGlobal Admin"),
            body.teacher_brand, body.teacher_channel_url, body.summary, "approved",
        )
    except HTTPException: raise
    except httpx.HTTPError as exc: raise HTTPException(400, f"YouTube sync request failed: {str(exc)[:180] or type(exc).__name__}") from exc


@app.get("/api/partner/my-reels")
async def partner_my_reels(user: dict = Depends(_require_partner)):
    reels = await db.exam_reels.find({"teacher_id": user.get("partner_id")}, {"_id":0}).sort("created_at",-1).to_list(100)
    return {"reels": reels}


CREATOR_PROFILE_FIELDS = {"name", "brand_name", "bio", "tagline", "accent_color", "card_style", "channel_url", "avatar_url", "banner_url", "featured_video_url", "featured_video_id", "featured_video_title", "glass_opacity", "ambient_motion_enabled", "ambient_motion", "section_visibility", "handle", "youtube_playlists"}


def _creator_profile_values(body: dict) -> dict:
    updates = {key: body[key] for key in CREATOR_PROFILE_FIELDS if key in body}
    for key in ("name", "brand_name", "bio", "tagline", "channel_url", "avatar_url", "banner_url", "featured_video_url", "featured_video_title", "handle"):
        if key in updates: updates[key] = str(updates[key] or "").strip()[:4000]
    if "accent_color" in updates:
        accent = str(updates["accent_color"] or "").strip()
        if not re.fullmatch(r"#[0-9a-fA-F]{6}", accent):
            raise HTTPException(422, "accent_color must be a six-digit hex color")
        updates["accent_color"] = accent
    if "card_style" in updates:
        style = str(updates["card_style"] or "")
        if style not in {"Glass", "Clean Paper", "Dark Studio"}:
            raise HTTPException(422, "card_style must be Glass, Clean Paper, or Dark Studio")
        updates["card_style"] = style
    if "glass_opacity" in updates: updates["glass_opacity"] = max(0.55, min(0.95, float(updates["glass_opacity"])))
    if "ambient_motion_enabled" in updates: updates["ambient_motion_enabled"] = bool(updates["ambient_motion_enabled"])
    if "ambient_motion" in updates:
        motion = str(updates["ambient_motion"])
        if motion not in {"aurora", "particles", "off"}:
            raise HTTPException(422, "ambient_motion must be aurora, particles, or off")
        updates["ambient_motion"] = motion
        updates["ambient_motion_enabled"] = motion != "off"
    if "section_visibility" in updates:
        visibility = updates["section_visibility"]
        allowed_sections = {"Home", "Shorts", "Videos", "Folders & CBT Tests", "Posts", "Posts & Blog", "Store"}
        if not isinstance(visibility, dict) or set(visibility) - allowed_sections or any(not isinstance(value, bool) for value in visibility.values()):
            raise HTTPException(422, "section_visibility must map supported channel sections to booleans")
    video_id = _youtube_id(str(updates.get("featured_video_url", "")))
    if video_id: updates["featured_video_id"] = video_id
    return updates


@app.get("/api/partner/profile")
async def partner_creator_profile(user: dict = Depends(_require_partner)):
    teacher = await db.partner_teachers.find_one({"id": user.get("partner_id")}, {"_id": 0}) or {}
    slug = _creator_slug(str(teacher.get("teacher_name") or user.get("name") or "Creator"), str(teacher.get("channel_url", "")))
    saved = await db.creator_profiles.find_one({"creator_slug": slug}, {"_id": 0}) or {}
    return jsonable_encoder({"creator_slug": slug, "name": teacher.get("teacher_name") or user.get("name", "Creator"), "brand_name": teacher.get("brand_name", ""), "channel_url": teacher.get("channel_url", ""), "avatar_url": teacher.get("logo_url", ""), "bio": teacher.get("bio", ""), "glass_opacity": 0.78, "ambient_motion_enabled": True, **saved})


@app.put("/api/partner/profile")
async def partner_update_creator_profile(body: dict, user: dict = Depends(_require_partner)):
    teacher = await db.partner_teachers.find_one({"id": user.get("partner_id")}) or {}
    slug = _creator_slug(str(teacher.get("teacher_name") or user.get("name") or "Creator"), str(teacher.get("channel_url", "")))
    updates = _creator_profile_values(body)
    partner_updates = {}
    for field in ("name", "brand_name", "channel_url", "avatar_url", "bio"):
        if field in updates:
            partner_updates[{"name": "teacher_name", "avatar_url": "logo_url"}.get(field, field)] = updates[field]
    if partner_updates: await db.partner_teachers.update_one({"id": user.get("partner_id")}, {"$set": partner_updates})
    await db.creator_profiles.update_one({"creator_slug": slug}, {"$set": {"creator_slug": slug, **updates, "updated_at": datetime.now(timezone.utc)}}, upsert=True)
    return {"creator_slug": slug, **updates}


@app.post("/api/partner/channel/sync")
async def partner_sync_creator_channel(body: dict, request: Request, user: dict = Depends(_require_partner)):
    teacher = await db.partner_teachers.find_one({"id": user.get("partner_id")}) or {}
    metadata = await _sync_creator_metadata(str(body.get("source", "")), str(teacher.get("teacher_name") or user.get("name", "")), str(teacher.get("brand_name", "")), str(teacher.get("channel_url", "")))
    slug = _creator_slug(metadata["name"], metadata["channel_url"])
    profile = {**metadata, "name": metadata["name"], "handle": metadata["channel_url"].rstrip("/").split("/")[-1], "creator_slug": slug}
    await db.partner_teachers.update_one({"id": user.get("partner_id")}, {"$set": {"teacher_name": metadata["name"], "brand_name": metadata["brand_name"], "channel_url": metadata["channel_url"], "logo_url": metadata["avatar_url"], "bio": metadata["bio"]}})
    await db.creator_profiles.update_one({"creator_slug": slug}, {"$set": {**profile, "updated_at": datetime.now(timezone.utc)}}, upsert=True)
    import_result = await _youtube_import(str(body.get("source", "")), str(body.get("category", "Current Affairs")), [str(x) for x in body.get("exam_tags", ["SSC", "UPSC"])], metadata["name"], metadata["brand_name"], metadata["channel_url"], metadata["bio"], "approved", str(user.get("partner_id", "")), await tenant_id_for_host(request.headers.get("origin") or request.headers.get("x-tenant-host") or request.headers.get("host")))
    return {"profile": profile, "sync": import_result}


@app.get("/api/admin/creator-profile")
async def admin_get_creator_profile(creator_slug: str = "kapaglobal-desk", admin: dict = Depends(_require_super_admin)):
    slug = re.sub(r"[^a-z0-9-]", "", creator_slug.lower())
    return jsonable_encoder(await db.creator_profiles.find_one({"creator_slug": slug}, {"_id": 0}) or {"creator_slug": slug, "name": "KapaGlobal Desk", "brand_name": "KapaGlobal", "glass_opacity": 0.78, "ambient_motion_enabled": True})


@app.put("/api/admin/creator-profile")
async def admin_save_creator_profile(body: dict, admin: dict = Depends(_require_super_admin)):
    slug = re.sub(r"[^a-z0-9-]", "", str(body.get("creator_slug", "kapaglobal-desk")).lower())
    if not slug: raise HTTPException(422, "creator_slug is required")
    updates = _creator_profile_values(body)
    await db.creator_profiles.update_one({"creator_slug": slug}, {"$set": {"creator_slug": slug, **updates, "updated_at": datetime.now(timezone.utc)}}, upsert=True)
    return {"creator_slug": slug, **updates}


@app.post("/api/admin/creator-channel/sync")
async def admin_sync_creator_channel(body: dict, request: Request, admin: dict = Depends(_require_super_admin)):
    slug = re.sub(r"[^a-z0-9-]", "", str(body.get("creator_slug", "kapaglobal-desk")).lower())
    current = await db.creator_profiles.find_one({"creator_slug": slug}) or {}
    metadata = await _sync_creator_metadata(str(body.get("source", "")), str(current.get("name", "KapaGlobal Desk")), str(current.get("brand_name", "KapaGlobal")), str(current.get("channel_url", "")))
    profile = {"creator_slug": slug, **metadata, "handle": metadata["channel_url"].rstrip("/").split("/")[-1]}
    await db.creator_profiles.update_one({"creator_slug": slug}, {"$set": {**profile, "updated_at": datetime.now(timezone.utc)}}, upsert=True)
    partner = await db.partner_teachers.find_one({"$or": [{"slug": slug}, {"channel_url": current.get("channel_url", "__none__")}]})
    teacher_id = str(partner.get("id", "")) if partner else ""
    if partner: await db.partner_teachers.update_one({"id": teacher_id}, {"$set": {"teacher_name": metadata["name"], "brand_name": metadata["brand_name"], "channel_url": metadata["channel_url"], "logo_url": metadata["avatar_url"], "bio": metadata["bio"]}})
    sync = await _youtube_import(str(body.get("source", "")), str(body.get("category", "Current Affairs")), [str(x) for x in body.get("exam_tags", ["SSC", "UPSC"])], metadata["name"], metadata["brand_name"], metadata["channel_url"], metadata["bio"], "approved", teacher_id, await tenant_id_for_host(request.headers.get("origin") or request.headers.get("x-tenant-host") or request.headers.get("host")))
    return {"profile": profile, "sync": sync}


@app.get("/api/partner/articles")
async def partner_creator_articles(user: dict = Depends(_require_partner)):
    return {"articles": await db.creator_articles.find({"teacher_id": str(user.get("partner_id", ""))}, {"_id": 0}).sort("created_at", -1).to_list(200)}


@app.post("/api/partner/articles")
async def partner_create_creator_article(body: dict, user: dict = Depends(_require_partner)):
    title = str(body.get("title", "")).strip(); content = str(body.get("content", "")).strip()
    if not title or not content: raise HTTPException(422, "Article title and notes are required")
    teacher = await db.partner_teachers.find_one({"id": user.get("partner_id")}) or {}
    channel = str(teacher.get("channel_url", "")); name = str(teacher.get("teacher_name") or user.get("name", "Creator")); slug = _creator_slug(name, channel)
    article = {"id": str(uuid.uuid4()), "teacher_id": str(user.get("partner_id", "")), "creator_slug": slug, "teacher_name": name,
        "title": title[:200], "subject": str(body.get("subject", "General"))[:100], "summary": str(body.get("summary", ""))[:500],
        "content": content[:100000], "article_type": str(body.get("article_type", "article"))[:40], "source_url": str(body.get("source_url", ""))[:1000],
        "published": True, "created_at": datetime.now(timezone.utc)}
    await db.creator_articles.insert_one(article)
    return jsonable_encoder(article)


def _creator_folder_seed_questions(slug: str, teacher_id: str, teacher_name: str) -> list[dict]:
    from models.content import Question, TestSeries

    definitions = [
        ("Which principle requires public officials to act within the law?", "कौन-सा सिद्धांत लोक अधिकारियों को कानून के दायरे में कार्य करने के लिए बाध्य करता है?", "Federalism", "Rule of law", "Monarchy", "Colonial rule", "B"),
        ("The Preamble describes India as a:", "प्रस्तावना भारत को किस रूप में वर्णित करती है?", "Sovereign Socialist Secular Democratic Republic", "Hereditary kingdom", "Military state", "Unitary monarchy", "A"),
        ("Fundamental Rights are primarily contained in which part?", "मौलिक अधिकार मुख्यतः किस भाग में दिए गए हैं?", "Part I", "Part II", "Part III", "Part IV", "C"),
        ("Which institution interprets the Constitution in disputes?", "विवादों में संविधान की व्याख्या कौन-सी संस्था करती है?", "Election Commission", "Supreme Court", "Finance Commission", "Union Cabinet", "B"),
        ("The words 'Justice, Liberty, Equality and Fraternity' appear in the:", "‘न्याय, स्वतंत्रता, समानता और बंधुता’ शब्द कहाँ हैं?", "Preamble", "Ninth Schedule", "Union List", "Finance Bill", "A"),
    ]
    qdocs = []
    for index, (en, hi, a, b, c, d, answer) in enumerate(definitions, 1):
        options_en = [{"key": key, "text": value} for key, value in zip("ABCD", (a, b, c, d))]
        options_hi = options_en
        question = Question(
            id=f"creator-seed-{slug}-q{index}", kind="ai", subject="Polity", topic="Constitution Basics",
            question_text=en, question_en=en, question_hi=hi, options=options_en,
            options_en=options_en, options_hi=options_hi, answer_key=answer,
            explanation="Review the constitutional text and the distinction between the listed institutions or principles.",
            heavy_explanation="Review the constitutional text and the distinction between the listed institutions or principles.",
            created_by=teacher_id or "kapaglobal", exam="Creator Hub Practice",
        )
        qdocs.append(question)
    return [item.model_dump() for item in qdocs]


async def _ensure_creator_folder_seed(slug: str, teacher_id: str, teacher_name: str) -> None:
    test_id = f"creator-seed-test-{slug}"
    seed_test_exists = bool(await db.tests.find_one({"id": test_id}, {"_id": 1}))
    now = datetime.now(timezone.utc)
    subjects = ["Polity", "Quantitative Aptitude", "Reasoning", "Current Affairs"]
    existing_folders = await db.exam_folders.find({"creator_slug": slug}, {"_id": 0}).to_list(1000)
    if not existing_folders:
        folders = []
        for index, subject in enumerate(subjects):
            folder_id = f"creator-seed-{slug}-{index + 1}"
            folders.append({"id": folder_id, "creator_slug": slug, "teacher_id": teacher_id, "name": subject, "title": subject,
                "subject": subject, "node_type": "subject", "resource_type": "folder", "parent_id": "", "icon_url": "", "photo_url": "",
                "price_type": "free", "price_inr": 0, "order": index, "is_active": True, "created_at": now, "updated_at": now})
        for folder in folders:
            await db.exam_folders.update_one({"id": folder["id"]}, {"$setOnInsert": folder}, upsert=True)
        existing_folders = folders
    if seed_test_exists:
        return
    qdocs = _creator_folder_seed_questions(slug, teacher_id, teacher_name)
    for question in qdocs:
        await db.questions.update_one({"id": question["id"]}, {"$setOnInsert": question}, upsert=True)
    test = {"id": test_id, "title": "Constitution Basics · Quick CBT", "description": "A short bilingual practice set to get started.",
        "subject": "Polity", "subjects": ["Polity"], "kind": "sectional", "exam_category": "General Practice", "difficulty": "easy",
        "duration_mins": 5, "marks_per_q": 2.0, "negative": 0.5, "question_ids": [q["id"] for q in qdocs],
        "creator_slug": slug, "teacher_id": teacher_id, "creator_name": teacher_name, "node_id": next((f["id"] for f in existing_folders if str(f.get("subject", f.get("name", ""))).lower() == "polity"), existing_folders[0]["id"]),
        "content_provenance": "original_practice", "cbt_enabled": True, "enforce_fullscreen": True, "allow_early_submit": True, "created_at": now}
    await db.tests.update_one({"id": test_id}, {"$setOnInsert": test}, upsert=True)


async def _creator_folder_owner(user: dict) -> tuple[str, str, str]:
    teacher_id = str(user.get("partner_id", ""))
    teacher = await db.partner_teachers.find_one({"id": teacher_id}) or {}
    name = str(teacher.get("teacher_name") or user.get("name") or "Creator")
    slug = _creator_slug(name, str(teacher.get("channel_url", "")))
    return teacher_id, slug, name


async def _list_creator_folders(slug: str, teacher_id: str) -> list[dict]:
    query = {"creator_slug": slug}
    if teacher_id:
        query = {"$or": [{"creator_slug": slug}, {"teacher_id": teacher_id}]}
    return await db.exam_folders.find(query, {"_id": 0}).sort([("order", 1), ("created_at", 1)]).to_list(1000)


async def _save_creator_folder(body: dict, slug: str, teacher_id: str, teacher_name: str, folder_id: str | None = None) -> dict:
    title = str(body.get("name", body.get("title", ""))).strip()
    if not title:
        raise HTTPException(422, "Folder or resource name is required")
    parent_id = str(body.get("parent_id", "") or "")
    if parent_id:
        parent = await db.exam_folders.find_one({"id": parent_id, "creator_slug": slug})
        if not parent:
            raise HTTPException(422, "Parent folder does not belong to this creator")
    node_type = str(body.get("node_type", "folder"))
    if node_type not in {"folder", "subfolder", "subject", "resource", "test"}:
        raise HTTPException(422, "Unsupported creator folder node type")
    now = datetime.now(timezone.utc)
    doc = {"id": folder_id or str(uuid.uuid4()), "creator_slug": slug, "teacher_id": teacher_id, "name": title[:160], "title": title[:160],
        "subject": str(body.get("subject", "") or title)[:100], "node_type": node_type, "resource_type": str(body.get("resource_type", "folder"))[:30],
        "parent_id": parent_id, "icon_url": str(body.get("icon_url", ""))[:2000], "photo_url": str(body.get("photo_url", ""))[:2000],
        "asset_url": str(body.get("asset_url", body.get("url", "")))[:3000], "price_type": "paid" if body.get("price_type") == "paid" else "free",
        "price_inr": max(0, min(1000000, float(body.get("price_inr", 0) or 0))), "order": int(body.get("order", 0) or 0), "is_active": bool(body.get("is_active", True)),
        "created_by": str(body.get("created_by", teacher_id)), "created_at": now, "updated_at": now}
    if doc["resource_type"] == "cbt_test" or node_type == "test":
        from models.content import Question, TestSeries
        question_rows = body.get("questions") if isinstance(body.get("questions"), list) else []
        qdocs = []
        if question_rows:
            for item in question_rows[:100]:
                if not isinstance(item, dict):
                    continue
                options = item.get("options_en") or item.get("options") or []
                if len(options) != 4:
                    continue
                answer = str(item.get("answer_key", "A")).upper()
                qdocs.append(Question(kind="ai", subject=doc["subject"], topic=str(item.get("topic", "Practice")),
                    question_text=str(item.get("question_en", item.get("question_text", title))), question_en=str(item.get("question_en", item.get("question_text", title))),
                    question_hi=str(item.get("question_hi", item.get("question_en", title))), options=options, options_en=options,
                    options_hi=item.get("options_hi") or options, answer_key=answer, explanation=str(item.get("explanation_en", item.get("explanation", "Review the key concept and eliminate distractors."))),
                    heavy_explanation=str(item.get("explanation_en", item.get("explanation", "Review the key concept and eliminate distractors."))), created_by=teacher_id))
        else:
            qdocs = [Question(**{**row, "id": str(uuid.uuid4())}) for row in _creator_folder_seed_questions(slug, teacher_id, teacher_name)]
        if not qdocs:
            raise HTTPException(422, "Add at least one valid four-option question")
        await db.questions.insert_many([question.model_dump() for question in qdocs])
        test = TestSeries(title=title, description=str(body.get("description", f"{len(qdocs)}-question creator practice test")), subject=doc["subject"],
            subjects=[doc["subject"]], kind="sectional", exam_category=str(body.get("exam_category", "General Practice")), difficulty=str(body.get("difficulty", "medium")),
            duration_mins=max(1, min(180, int(body.get("duration_mins", 10) or 10))), marks_per_q=float(body.get("marks_per_q", 2) or 2), negative=float(body.get("negative", 0.5) or 0),
            question_ids=[question.id for question in qdocs], creator_slug=slug, teacher_id=teacher_id, creator_name=teacher_name, node_id=doc["id"],
            content_provenance="original_practice", cbt_enabled=True, enforce_fullscreen=True)
        test_record = test.model_dump()
        test_record.update({"creator_slug": slug, "teacher_id": teacher_id, "creator_name": teacher_name, "node_id": doc["id"]})
        await db.tests.insert_one(test_record)
        doc["test_id"] = test.id
        doc["resource_type"] = "cbt_test"
    if folder_id:
        old = await db.exam_folders.find_one({"id": folder_id, "creator_slug": slug})
        if not old:
            raise HTTPException(404, "creator folder not found")
        doc["created_at"] = old.get("created_at", now)
        await db.exam_folders.update_one({"id": folder_id, "creator_slug": slug}, {"$set": doc})
    else:
        await db.exam_folders.insert_one(doc)
    doc.pop("_id", None)
    return jsonable_encoder(doc)


@app.get("/api/partner/folders")
async def partner_list_creator_folders(user: dict = Depends(_require_partner)):
    teacher_id, slug, name = await _creator_folder_owner(user)
    await _ensure_creator_folder_seed(slug, teacher_id, name)
    return {"folders": await _list_creator_folders(slug, teacher_id)}


@app.post("/api/partner/folders")
async def partner_create_creator_folder(body: dict, user: dict = Depends(_require_partner)):
    teacher_id, slug, name = await _creator_folder_owner(user)
    return await _save_creator_folder(body, slug, teacher_id, name)


@app.put("/api/partner/folders/{folder_id}")
async def partner_update_creator_folder(folder_id: str, body: dict, user: dict = Depends(_require_partner)):
    teacher_id, slug, name = await _creator_folder_owner(user)
    if not await db.exam_folders.find_one({"id": folder_id, "creator_slug": slug, "teacher_id": teacher_id}):
        raise HTTPException(404, "creator folder not found")
    return await _save_creator_folder(body, slug, teacher_id, name, folder_id)


@app.put("/api/partner/folders")
async def partner_update_creator_folder_body(body: dict, user: dict = Depends(_require_partner)):
    folder_id = str(body.get("id", ""))
    if not folder_id:
        raise HTTPException(422, "folder id is required")
    return await partner_update_creator_folder(folder_id, body, user)


@app.delete("/api/partner/folders/{folder_id}")
async def partner_delete_creator_folder(folder_id: str, user: dict = Depends(_require_partner)):
    teacher_id, slug, _ = await _creator_folder_owner(user)
    folders = await _list_creator_folders(slug, teacher_id)
    deleting = {folder_id}
    for _ in range(20):
        children = {str(row["id"]) for row in folders if str(row.get("parent_id", "")) in deleting}
        if children <= deleting:
            break
        deleting.update(children)
    result = await db.exam_folders.delete_many({"creator_slug": slug, "id": {"$in": list(deleting)}})
    if not result.deleted_count:
        raise HTTPException(404, "creator folder not found")
    return {"deleted_count": result.deleted_count}


@app.delete("/api/partner/folders")
async def partner_delete_creator_folder_body(id: str, user: dict = Depends(_require_partner)):
    return await partner_delete_creator_folder(id, user)


@app.get("/api/admin/creator-folders")
async def admin_list_creator_folders(creator_slug: str = "kapaglobal-desk", admin: dict = Depends(_require_exam_admin)):
    slug = re.sub(r"[^a-z0-9-]", "", creator_slug.lower())
    if not slug:
        raise HTTPException(422, "creator_slug is required")
    partner = next((item for item in await db.partner_teachers.find({}, {"_id": 0}).to_list(2000) if _creator_slug(str(item.get("teacher_name", "")), str(item.get("channel_url", ""))) == slug), {})
    teacher_id = str(partner.get("id", "")); name = str(partner.get("teacher_name", "KapaGlobal Desk" if slug == "kapaglobal-desk" else "Creator"))
    await _ensure_creator_folder_seed(slug, teacher_id, name)
    return {"folders": await _list_creator_folders(slug, teacher_id)}


@app.post("/api/admin/creator-folders")
async def admin_create_creator_folder(body: dict, admin: dict = Depends(_require_exam_admin)):
    slug = re.sub(r"[^a-z0-9-]", "", str(body.get("creator_slug", "kapaglobal-desk")).lower())
    if not slug:
        raise HTTPException(422, "creator_slug is required")
    partner = next((item for item in await db.partner_teachers.find({}, {"_id": 0}).to_list(2000) if _creator_slug(str(item.get("teacher_name", "")), str(item.get("channel_url", ""))) == slug), {})
    teacher_id = str(partner.get("id", "")); name = str(partner.get("teacher_name", "KapaGlobal Desk" if slug == "kapaglobal-desk" else "Creator"))
    return await _save_creator_folder(body, slug, teacher_id, name)


@app.put("/api/admin/creator-folders/{folder_id}")
async def admin_update_creator_folder(folder_id: str, body: dict, admin: dict = Depends(_require_exam_admin)):
    slug = re.sub(r"[^a-z0-9-]", "", str(body.get("creator_slug", "kapaglobal-desk")).lower())
    old = await db.exam_folders.find_one({"id": folder_id, "creator_slug": slug})
    if not old:
        raise HTTPException(404, "creator folder not found")
    return await _save_creator_folder(body, slug, str(old.get("teacher_id", "")), str(old.get("teacher_name", "Creator")), folder_id)


@app.put("/api/admin/creator-folders")
async def admin_update_creator_folder_body(body: dict, admin: dict = Depends(_require_exam_admin)):
    folder_id = str(body.get("id", ""))
    if not folder_id:
        raise HTTPException(422, "folder id is required")
    return await admin_update_creator_folder(folder_id, body, admin)


@app.delete("/api/admin/creator-folders/{folder_id}")
async def admin_delete_creator_folder(folder_id: str, creator_slug: str = "kapaglobal-desk", admin: dict = Depends(_require_exam_admin)):
    slug = re.sub(r"[^a-z0-9-]", "", creator_slug.lower())
    folders = await _list_creator_folders(slug, "")
    deleting = {folder_id}
    for _ in range(20):
        children = {str(row["id"]) for row in folders if str(row.get("parent_id", "")) in deleting}
        if children <= deleting:
            break
        deleting.update(children)
    result = await db.exam_folders.delete_many({"creator_slug": slug, "id": {"$in": list(deleting)}})
    if not result.deleted_count:
        raise HTTPException(404, "creator folder not found")
    return {"deleted_count": result.deleted_count}


@app.delete("/api/admin/creator-folders")
async def admin_delete_creator_folder_body(id: str, creator_slug: str = "kapaglobal-desk", admin: dict = Depends(_require_exam_admin)):
    return await admin_delete_creator_folder(id, creator_slug, admin)


@app.get("/api/creators/{slug}/storefront")
async def creator_storefront(slug: str, request: Request, demo: str | None = None, user: dict | None = Depends(_current_user_optional)):
    slug = re.sub(r"[^a-z0-9-]", "", slug.lower())
    if not slug: raise HTTPException(404, "creator not found")
    if demo == "youtuber" and slug == "exam-crackers-official":
        from lib.channel_demo import channel_demo_storefront
        return jsonable_encoder(channel_demo_storefront())
    partners = await db.partner_teachers.find({}, {"_id": 0}).to_list(2000)
    partner = next((item for item in partners if str(item.get("slug", "")).lower() == slug or _creator_slug(str(item.get("teacher_name", "")), str(item.get("channel_url", ""))) == slug), {})
    partner_id = str(partner.get("id", ""))
    query: dict = {"status": "approved", "is_active": {"$ne": False}}
    scope = await content_scope(request.headers.get("origin") or request.headers.get("x-tenant-host") or request.headers.get("host"))
    if scope: query = {"$and": [query, scope]}
    all_reels = await db.exam_reels.find(query, {"_id": 0}).sort("created_at", -1).to_list(2000)
    reels = [item for item in all_reels if str(item.get("teacher_slug", "")).lower() == slug or (partner_id and str(item.get("teacher_id", "")) == partner_id) or _creator_slug(str(item.get("teacher_name", "Creator")), str(item.get("teacher_channel_url", ""))) == slug]
    if not partner and not reels and slug != "kapaglobal-desk" and not await db.exam_folders.find_one({"creator_slug": slug}, {"_id": 1}):
        raise HTTPException(404, "creator not found")
    name = str(partner.get("teacher_name") or (reels[0].get("teacher_name") if reels else ("KapaGlobal Desk" if slug == "kapaglobal-desk" else "Creator")))
    channel = str(partner.get("channel_url") or (reels[0].get("teacher_channel_url", "") if reels else ""))
    await _ensure_creator_folder_seed(slug, partner_id, name)
    linked_test_ids = list({str(item.get("linked_cbt_test_id")) for item in reels if item.get("linked_cbt_test_id")})
    test_query_parts = [{"creator_slug": slug}]
    if partner_id: test_query_parts.extend([{"teacher_id": partner_id}, {"creator_id": partner_id}])
    if linked_test_ids: test_query_parts.append({"id": {"$in": linked_test_ids}})
    tests = await db.tests.find({"$or": test_query_parts}, {"_id": 0}).sort("created_at", -1).to_list(500)
    folders_query: list[dict] = [{"creator_slug": slug}]
    if partner_id: folders_query.extend([{"teacher_id": partner_id}, {"created_by": partner_id}, {"owner_id": partner_id}])
    folders = await db.exam_folders.find({"$or": folders_query}, {"_id": 0}).sort([("order", 1), ("created_at", 1)]).to_list(1000)
    articles = await db.creator_articles.find({"creator_slug": slug, "published": True}, {"_id": 0}).sort("created_at", -1).to_list(300)
    playlists = partner.get("youtube_playlists", []) or []
    if not playlists and channel: playlists = [{"title": "Video Classes & YouTube Channel", "url": channel}]
    followers = await db.creator_follows.count_documents({"creator_slug": slug})
    following = bool(user and await db.creator_follows.find_one({"creator_slug": slug, "user_id": str(user.get("id", ""))}))
    subjects: dict[str, dict] = {}
    for folder in folders:
        subject = str(folder.get("subject") or folder.get("name") or "General"); subjects.setdefault(subject, {"subject": subject, "folders": [], "tests": []})["folders"].append(folder)
    for test in tests:
        subject = str(test.get("subject") or "General"); subjects.setdefault(subject, {"subject": subject, "folders": [], "tests": []})["tests"].append(test)
    profile = await db.creator_profiles.find_one({"creator_slug": slug}, {"_id": 0}) or {}
    batches = await db.teacher_batches.find(
        {"partner_id": partner_id, "status": "approved"} if partner_id else {"id": "__none__"},
        {"_id": 0, "id": 1, "title": 1, "description": 1, "cover_image_url": 1, "mrp": 1, "offer_price": 1, "category": 1, "sub_category": 1, "valid_till": 1, "modules": 1, "lessons": 1, "coin_discount_allowed": 1, "teacher_name": 1},
    ).sort("category", 1).to_list(2000)
    current_time = datetime.now(timezone.utc)
    batches = [
        batch for batch in batches
        if not batch.get("valid_till")
        or _batch_expiry_is_current(str(batch["valid_till"]), current_time)
    ]
    featured_url = str(profile.get("featured_video_url") or (reels[0].get("video_url", "") if reels else ""))
    featured_id = str(profile.get("featured_video_id") or _youtube_id(featured_url))
    creator = {"slug": slug, "id": partner_id, "name": profile.get("name") or name, "brand_name": profile.get("brand_name") or partner.get("brand_name") or (reels[0].get("teacher_brand") if reels else name), "bio": profile.get("bio") or partner.get("bio") or partner.get("description") or "Exam-focused lessons, practice and notes.", "tagline": profile.get("tagline", ""), "accent_color": profile.get("accent_color", "#4F46E5"), "card_style": profile.get("card_style", "Glass"), "banner_url": profile.get("banner_url") or partner.get("banner_url", ""), "avatar_url": profile.get("avatar_url") or partner.get("logo_url") or (reels[0].get("teacher_logo_url", "") if reels else ""), "channel_url": profile.get("channel_url") or channel, "followers": followers, "following": following, "handle": profile.get("handle") or (channel.rstrip("/").split("/")[-1] if channel else slug), "featured_video_url": featured_url, "featured_video_id": featured_id, "featured_video_title": profile.get("featured_video_title") or (reels[0].get("title", "Featured lesson") if reels else "Featured lesson"), "glass_opacity": float(profile.get("glass_opacity", 0.78)), "ambient_motion_enabled": bool(profile.get("ambient_motion_enabled", True)), "ambient_motion": profile.get("ambient_motion", "aurora" if profile.get("ambient_motion_enabled", True) else "off"), "section_visibility": profile.get("section_visibility", {}), "views": int(reels[0].get("views_count", 0) if reels else 0), "synced_at": profile.get("updated_at") or (reels[0].get("created_at") if reels else None)}
    return jsonable_encoder({"creator": creator, "subjects": list(subjects.values()), "folders": folders, "tests": tests, "reels": reels, "articles": articles, "playlists": playlists, "batches": batches, "partner_page_layout": partner.get("partner_page_layout") or {"blocks": []}})


def _batch_expiry_is_current(value: str, current_time: datetime) -> bool:
    try:
        expiry = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return True
    if expiry.tzinfo is None:
        expiry = expiry.replace(tzinfo=timezone.utc)
    return expiry > current_time


@app.put("/api/creators/{slug}/follow")
async def creator_follow(slug: str, body: dict, user: dict = Depends(_require_user)):
    slug = re.sub(r"[^a-z0-9-]", "", slug.lower()); following = bool(body.get("following"))
    if not slug: raise HTTPException(422, "creator slug is required")
    query = {"creator_slug": slug, "user_id": str(user["id"])}
    if following: await db.creator_follows.update_one(query, {"$setOnInsert": {**query, "created_at": datetime.now(timezone.utc)}}, upsert=True)
    else: await db.creator_follows.delete_one(query)
    return {"following": following, "followers": await db.creator_follows.count_documents({"creator_slug": slug})}


@app.get("/api/partner/analytics")
async def partner_reel_analytics(period: str = "28d", user: dict = Depends(_require_partner)):
    if period not in {"7d", "28d", "lifetime"}:
        raise HTTPException(422, "period must be 7d, 28d or lifetime")
    partner_id = str(user.get("partner_id", ""))
    reels = await db.exam_reels.find({"teacher_id": partner_id}, {"_id": 0}).to_list(1000)
    reel_map = {str(r.get("id")): r for r in reels}
    ids = list(reel_map)
    all_events = await db.reel_telemetry_events.find({"reel_id": {"$in": ids}} if ids else {"reel_id": "__none__"}, {"_id": 0}).to_list(100000)
    now = datetime.now(timezone.utc)
    days = 7 if period == "7d" else 28 if period == "28d" else 0
    since = now - timedelta(days=days) if days else None
    selected = [e for e in all_events if since is None or (isinstance(e.get("timestamp"), datetime) and e["timestamp"] >= since)]
    settings = await db.site_settings.find_one({"key": "main"}) or {}
    rpm = float(settings.get("platform_rpm_inr", 45) or 45)
    share = float(settings.get("partner_revenue_share_pct", 60) or 0)
    def revenue(views: int) -> float: return round(views * rpm * share / 100000, 2)
    event_types = {"impression", "like", "save", "share", "quiz_started", "channel_click"}
    by_reel: dict[str, list[dict]] = {rid: [] for rid in ids}
    for event in selected:
        by_reel.setdefault(event.get("reel_id", ""), []).append(event)
    views = sum(1 for e in selected if e.get("event_type") == "impression")
    engagements = sum(1 for e in selected if e.get("event_type") in event_types - {"impression"})
    watch_sessions: dict[tuple[str, str], dict] = {}
    for event in selected:
        if event.get("event_type") in {"watch_3s", "watch_complete"}:
            key = (event.get("reel_id", ""), event.get("session_id", ""))
            slot = watch_sessions.setdefault(key, {"duration": 0.0, "video_duration": 0.0, "progress": 0.0})
            slot["duration"] = max(slot["duration"], float(event.get("watch_duration_sec", 0) or 0))
            slot["video_duration"] = max(slot["video_duration"], float(event.get("video_duration_sec", 0) or 0))
            slot["progress"] = max(slot["progress"], float(event.get("progress_pct", 0) or 0))
    watch_seconds = sum(s["duration"] for s in watch_sessions.values())
    avd = watch_seconds / max(1, len(watch_sessions))
    duration_denominator = sum(s["video_duration"] for s in watch_sessions.values())
    retention = min(100.0, 100 * watch_seconds / duration_denominator) if duration_denominator else 0.0
    hourly = []
    for offset in range(47, -1, -1):
        hour = (now - timedelta(hours=offset)).replace(minute=0, second=0, microsecond=0)
        end = hour + timedelta(hours=1)
        hourly.append({"label": hour.strftime("%H:00"), "timestamp": hour.isoformat(), "views": sum(1 for e in all_events if e.get("event_type") == "impression" and isinstance(e.get("timestamp"), datetime) and hour <= e["timestamp"] < end)})
    trajectory = []
    for offset in range(89, -1, -1):
        day = (now - timedelta(days=offset)).date()
        rows = [e for e in all_events if isinstance(e.get("timestamp"), datetime) and e["timestamp"].date() == day]
        dv = sum(1 for e in rows if e.get("event_type") == "impression")
        trajectory.append({"date": day.isoformat(), "views": dv, "watch_hours": round(sum(float(e.get("watch_duration_sec", 0) or 0) for e in rows if e.get("event_type") in {"watch_3s", "watch_complete"}) / 3600, 2), "revenue": revenue(dv)})
    geo_states: dict[str, int] = {}; geo_cities: dict[str, int] = {}; devices: dict[str, int] = {}; retention_bins = [0] * 10
    for event in selected:
        if event.get("event_type") == "impression":
            state = event.get("state", "Unknown"); city = event.get("city", "Unknown"); device = event.get("device_type", "Unknown")
            geo_states[state] = geo_states.get(state, 0) + 1; geo_cities[city] = geo_cities.get(city, 0) + 1; devices[device] = devices.get(device, 0) + 1
        if event.get("event_type") == "watch_3s":
            idx = min(9, max(0, int(float(event.get("progress_pct", 0) or 0) // 10)))
            retention_bins[idx] += 1
    performance = []
    for rid, reel in reel_map.items():
        rows = by_reel.get(rid, []); v = sum(1 for e in rows if e.get("event_type") == "impression")
        ws = [s for (r, _), s in watch_sessions.items() if r == rid]
        perf_watch = sum(s["duration"] for s in ws); denom = sum(s["video_duration"] for s in ws)
        performance.append({"reel_id": rid, "title": reel.get("title", "Reel"), "views": v,
            "avg_watch_pct": round(100 * perf_watch / denom, 1) if denom else 0,
            "saves": sum(1 for e in rows if e.get("event_type") == "save" and e.get("saved") is not False),
            "quiz_conversions": sum(1 for e in rows if e.get("event_type") == "quiz_started"),
            "channel_clicks": sum(1 for e in rows if e.get("event_type") == "channel_click"), "revenue_inr": revenue(v)})
    return jsonable_encoder({"period": period, "rpm_inr": rpm, "partner_share_pct": share,
        "kpis": {"views": views, "views_delta_pct": 0, "watch_hours": round(watch_seconds / 3600, 2), "avd_seconds": round(avd, 1), "retention_pct": round(retention, 1),
                 "saves": sum(1 for e in selected if e.get("event_type") == "save" and e.get("saved") is not False), "likes": sum(1 for e in selected if e.get("event_type") == "like"),
                 "shares": sum(1 for e in selected if e.get("event_type") == "share"), "engagement_rate_pct": round(100 * engagements / max(1, views), 1),
                 "estimated_revenue_inr": revenue(views)},
        "pulse_48h": hourly, "trajectory": trajectory, "retention_curve": [{"progress_pct": i * 10, "viewers": retention_bins[i]} for i in range(10)],
        "top_states": [{"name": k, "views": v} for k, v in sorted(geo_states.items(), key=lambda x: -x[1])[:10]],
        "top_cities": [{"name": k, "views": v} for k, v in sorted(geo_cities.items(), key=lambda x: -x[1])[:10]],
        "device_split": [{"name": k, "views": v} for k, v in sorted(devices.items(), key=lambda x: -x[1])], "reels": sorted(performance, key=lambda x: -x["views"])})


@app.post("/api/admin/partners")
async def admin_create_partner(body: PartnerCreateIn, admin: dict = Depends(_require_super_admin)):
    from lib.auth import hash_password
    partner_id = str(uuid.uuid4())
    partner = {"id":partner_id,"email":body.email.lower(),"teacher_name":body.teacher_name,"brand_name":body.brand_name,"channel_url":body.channel_url,"trusted_partner":body.trusted_partner,"logo_url":"","created_at":datetime.now(timezone.utc)}
    await db.partner_teachers.insert_one(partner)
    await db.users.insert_one({"id":str(uuid.uuid4()),"name":body.teacher_name,"email":body.email.lower(),"password_hash":hash_password(body.password),"partner_id":partner_id,"streak_count":0,"xp":0,"is_verified":True,"email_verified":True,"created_at":datetime.now(timezone.utc)})
    return {k:v for k,v in partner.items() if k!="password"}


@app.get("/api/admin/partners")
async def admin_partners(admin: dict = Depends(_require_super_admin)):
    partners = await db.partner_teachers.find({}, {"_id":0, "offer_sync_key_hash":0, "payout_details":0, "payout_details_enc":0}).to_list(100)
    return partners


@app.put("/api/admin/partners/{partner_id}")
async def admin_partner_update(partner_id: str, body: dict, admin: dict = Depends(_require_super_admin)):
    body.pop("id", None)
    body.pop("offer_sync_key_hash", None)
    body.pop("payout_details", None)
    body.pop("payout_details_enc", None)
    await db.partner_teachers.update_one({"id": partner_id}, {"$set": body})
    return await db.partner_teachers.find_one({"id": partner_id}, {"_id":0, "offer_sync_key_hash":0, "payout_details":0, "payout_details_enc":0}) or {}


@app.put("/api/admin/reels/{reel_id}")
async def admin_reel_update(reel_id: str, body: dict, admin: dict = Depends(_require_super_admin)):
    reel = await db.exam_reels.find_one({"id": reel_id})
    if not reel:
        raise HTTPException(404, "reel not found")
    allowed = {"title", "video_url", "category", "teacher_name", "teacher_channel_url", "source_name", "source_url", "quiz_questions", "summary", "exam_tags", "thumbnail_url", "teacher_brand", "status", "is_active", "is_featured", "featured"}
    updates = {key: value for key, value in body.items() if key in allowed}
    if "status" in updates and updates["status"] not in {"pending", "approved", "rejected"}:
        raise HTTPException(422, "status must be pending, approved or rejected")
    if updates.get("status") == "rejected":
        updates["is_active"] = False
    elif updates.get("status") == "approved":
        updates["is_active"] = True
        updates["approved_at"] = datetime.now(timezone.utc)
    if "video_url" in updates:
        video_id = _youtube_id(str(updates["video_url"]))
        if video_id:
            updates["video_id"] = video_id
            updates["video_url"] = f"https://www.youtube.com/watch?v={video_id}"
            updates["media_type"] = "youtube_short"
        elif reel.get("media_type") == "youtube_short":
            raise HTTPException(422, "enter a valid YouTube video URL")
    if "teacher_name" in updates or "teacher_channel_url" in updates:
        updates["teacher_slug"] = _creator_slug(str(updates.get("teacher_name", reel.get("teacher_name", "Creator"))), str(updates.get("teacher_channel_url", reel.get("teacher_channel_url", ""))))
    updates["updated_at"] = datetime.now(timezone.utc)
    await db.exam_reels.update_one({"id": reel_id}, {"$set": updates})
    return jsonable_encoder(await db.exam_reels.find_one({"id": reel_id}, {"_id": 0}) or {})


@app.put("/api/admin/reels/{reel_id}/approve")
async def admin_reel_approve(reel_id: str, admin: dict = Depends(_require_super_admin)):
    now = datetime.now(timezone.utc)
    result = await db.exam_reels.update_one({"id": reel_id}, {"$set": {"status": "approved", "approved_at": now, "is_active": True, "updated_at": now}})
    if not result.matched_count:
        raise HTTPException(404, "reel not found")
    return jsonable_encoder(await db.exam_reels.find_one({"id": reel_id}, {"_id": 0}) or {})


@app.put("/api/admin/reels/{reel_id}/feature")
async def admin_reel_feature(reel_id: str, body: dict, admin: dict = Depends(_require_super_admin)):
    reel = await db.exam_reels.find_one({"id": reel_id})
    if not reel:
        raise HTTPException(404, "reel not found")
    featured = bool(body["featured"]) if "featured" in body else not bool(reel.get("is_featured", reel.get("featured", False)))
    now = datetime.now(timezone.utc)
    await db.exam_reels.update_one({"id": reel_id}, {"$set": {"is_featured": featured, "featured": featured, "updated_at": now}})
    return {"id": reel_id, "is_featured": featured, "featured": featured}


@app.put("/api/admin/reels/{reel_id}/quiz")
async def admin_verify_reel_quiz(reel_id: str, body: dict, admin: dict = Depends(_require_super_admin)):
    reel = await db.exam_reels.find_one({"id": reel_id})
    if not reel:
        raise HTTPException(404, "reel not found")
    questions = _normalized_quiz_items(body.get("quiz_questions", []), 20)
    if not 3 <= len(questions) <= 20:
        raise HTTPException(422, "quiz must contain between 3 and 20 valid questions")
    from models.content import Question
    qdocs = [Question(kind="ai", subject=str(reel.get("category") or "Mixed"), topic=item["chapter"], topic_tag=item["chapter"], question_text=item["question_en"], question_en=item["question_en"], question_hi=item["question_hi"], options=item["options_en"], options_en=item["options_en"], options_hi=item["options_hi"], answer_key=item["answer_key"], explanation=item["explanation_en"], heavy_explanation=item["explanation_en"], difficulty=item["difficulty"], created_by=admin["id"]) for item in questions]
    await db.questions.insert_many([q.model_dump() for q in qdocs])
    duration = max(1, min(30, int(body.get("duration_minutes", reel.get("quiz_duration_minutes", 5)))))
    test_id = str(reel.get("linked_cbt_test_id") or "")
    if test_id:
        await db.tests.update_one({"id": test_id}, {"$set": {"question_ids": [q.id for q in qdocs], "duration_mins": duration, "marks_per_q": float(body.get("marks_correct", 2)), "negative": float(body.get("marks_wrong", 0.5))}})
    else:
        from models.content import TestSeries
        test = TestSeries(title=f"{reel.get('title', 'Reel')} · Quick CBT Quiz", description="Admin-verified bilingual reel quiz", subject=str(reel.get("category") or "Mixed"), subjects=[str(reel.get("category") or "Mixed")], kind="full", exam_category=str(reel.get("category") or "Reel Quiz"), difficulty="medium", duration_mins=duration, marks_per_q=float(body.get("marks_correct", 2)), negative=float(body.get("marks_wrong", 0.5)), question_ids=[q.id for q in qdocs], source_url=str(reel.get("video_url", "")), content_provenance="original_practice", cbt_enabled=True, enforce_fullscreen=True)
        await db.tests.insert_one(test.model_dump()); test_id = test.id
    updates = {"quiz_questions": questions, "linked_cbt_test_id": test_id, "quiz_verification_status": "admin_verified", "quiz_duration_minutes": duration, "quiz_question_count": len(questions), "quiz_verified_by": admin.get("id"), "quiz_verified_at": datetime.now(timezone.utc)}
    await db.exam_reels.update_one({"id": reel_id}, {"$set": updates})
    return jsonable_encoder({**reel, **updates})


@app.delete("/api/admin/reels/{reel_id}")
async def admin_reel_delete(reel_id: str, admin: dict = Depends(_require_super_admin)):
    result = await db.exam_reels.delete_one({"id": reel_id})
    if not result.deleted_count:
        raise HTTPException(404, "reel not found")
    return {"ok": True, "id": reel_id}


@app.post("/api/admin/reels")
async def admin_reel_create(body: ReelIn, admin: dict = Depends(_require_super_admin)):
    reel = {**body.model_dump(), "id": str(uuid.uuid4()), "teacher_slug": _creator_slug(body.teacher_name, body.teacher_channel_url), "likes_count":0, "liked_by":[],"comments":[],"shares_count":0,"status":"approved","featured":False,"created_at":datetime.now(timezone.utc)}
    await db.exam_reels.insert_one(reel)
    reel = await _maybe_generate_reel_quiz(reel)
    return reel


@app.get("/api/admin/reels")
async def admin_reels(admin: dict = Depends(_require_super_admin)):
    reels = await db.exam_reels.find({}, {"_id":0}).sort("created_at", -1).to_list(1000)
    for reel in reels:
        test_id = str(reel.get("linked_cbt_test_id", ""))
        attempts = await db.test_attempts.find({"test_id": test_id}, {"score": 1, "percentage": 1}).to_list(10000) if test_id else []
        scores = [float(item.get("percentage", item.get("score", 0)) or 0) for item in attempts]
        reel["quiz_attempts"] = len(attempts)
        reel["quiz_avg_score"] = round(sum(scores) / len(scores), 1) if scores else 0
    return JSONResponse(jsonable_encoder(reels), headers={"Cache-Control": "no-store, max-age=0"})


@app.post("/api/revision/mistakes")
async def save_revision_mistakes(body: dict, user: dict = Depends(_require_user)):
    question_ids = body.get("question_ids", [])
    if not isinstance(question_ids, list):
        raise HTTPException(422, "question_ids must be an array")
    await db.revision_mistakes.update_one(
        {"user_id": user["id"]},
        {"$addToSet": {"question_ids": {"$each": [str(q) for q in question_ids]}}},
        upsert=True,
    )
    return {"ok": True, "saved": len(question_ids)}

# Add your routes to the router instead of directly to app
@api_router.get("/")
async def root():
    return {"message": "Hello World"}

@api_router.post("/status", response_model=StatusCheck)
async def create_status_check(input: StatusCheckCreate):
    status_dict = input.model_dump()
    status_obj = StatusCheck(**status_dict)
    _ = await db.status_checks.insert_one(status_obj.model_dump())
    return status_obj

@api_router.get("/status", response_model=List[StatusCheck])
async def get_status_checks():
    status_checks = await db.status_checks.find().to_list(1000)
    return [StatusCheck(**status_check) for status_check in status_checks]

from routers.admin import router as admin_router
from routers.auth import router as auth_router
from routers.content import router as content_router
from routers.dashboard import router as dashboard_router
from routers.mains import router as mains_router
from routers.mentor import router as mentor_router
from routers.news_quiz import router as news_quiz_router
from routers.questions import router as questions_router
from routers.site import router as site_router
from routers.tests import router as tests_router
from routers.billing import router as billing_router, webhook_router
from routers.alerts import router as alerts_router
from routers.notifications import admin as notif_admin_router, public as notif_public_router
from routers.payments_admin import admin_router as payments_admin_router, public_router as payments_public_router
from routers.shipping import admin_router as shipping_admin_router, public_router as shipping_public_router
from routers.store import admin_router as orders_admin_router, router as store_router
from routers.sarkari_result import router as sarkari_result_router
from routers.enterprise import admin_router as enterprise_admin_router, invoice_router, track_router
from routers.eligibility import admin_router as eligibility_admin_router, router as eligibility_router
from routers.coins import admin as coin_admin_router, partner as coin_partner_router, public as coin_public_router
from routers.commerce import admin as commerce_admin_router, partner as commerce_partner_router, public as commerce_public_router
from routers.teacher_batches import (
    _encrypt_payout_details,
    _read_payout_details,
    router as teacher_batches_router,
)

for resource_router in (
    auth_router, content_router, questions_router,
    tests_router, mains_router, mentor_router, dashboard_router,
    site_router, admin_router, news_quiz_router,
    billing_router, webhook_router, alerts_router, notif_public_router, notif_admin_router,
    payments_admin_router, payments_public_router, shipping_admin_router, shipping_public_router,
    store_router, orders_admin_router,
    sarkari_result_router, enterprise_admin_router, invoice_router, track_router,
    eligibility_router, eligibility_admin_router,
    coin_public_router, coin_partner_router, coin_admin_router,
    commerce_public_router, commerce_partner_router, commerce_admin_router,
    teacher_batches_router,
):
    api_router.include_router(resource_router)

# Include the router in the main app
app.include_router(api_router)

install_api_cors_middleware(app)

async def _auto_seed_all():
    import importlib, inspect
    for mod_name in ("seed", "seed_v5", "seed_v6", "seed_pyq_bank"):
        try:
            m = importlib.import_module(mod_name)
            fn = getattr(m, "seed", None) or getattr(m, "main", None)
            if fn:
                res = fn()
                if inspect.isawaitable(res):
                    await res
        except Exception as exc:
            logger.exception("Startup warning: %s", exc)

# --- GUARDIAN_SYNC ---

@app.api_route("/api/admin/sync-guardian", methods=["GET", "POST"])
async def _sync_g(admin: dict = _Depends(_require_admin)):
    from guardian_sync import run_guardian_sync

    return {"ok": True, "synced": await run_guardian_sync(db)}

async def _guardian_sync_loop():
    from guardian_sync import run_guardian_sync

    while True:
        try:
            await run_guardian_sync(db)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.exception("Startup warning: %s", exc)
        await asyncio.sleep(900)

# --- SARKARI_AUTO_SYNC ---

@app.api_route("/api/admin/sync-sarkari", methods=["GET", "POST"])
async def _sync_sr(admin: dict = _Depends(_require_admin)):
    import re as _re
    from datetime import datetime as _dt, timedelta as _td, timezone as _tz
    branding = _re.compile(r"\bsarkari\s*(?:result|job\s*alert)\b", _re.I)
    cutoff = (_dt.now(_tz.utc) - _td(days=25)).date().isoformat()
    ids = []
    async for post in db.board_posts.find({}, {"id": 1, "title": 1, "org": 1, "short_description": 1, "details": 1, "body": 1, "source_id": 1, "post_date": 1}):
        title = str(post.get("title", ""))
        old_title = _re.search(r"\(sample\)", title, _re.I) or _re.search(r"\b(?:2015|2016|2017|2018|2019|2020|2021|2022|2023|2024|2025)\b", title)
        source_post = post.get("source_id") in {"external-feed", "sarkari-result"}
        stale_source = source_post and (not post.get("post_date") or str(post.get("post_date")) < cutoff)
        if (old_title or stale_source) and post.get("id"):
            ids.append(post["id"])
        for field in ("title", "org", "short_description", "details", "body"):
            value = post.get(field)
            if isinstance(value, str) and branding.search(value):
                await db.board_posts.update_one({"id": post["id"]}, {"$set": {field: branding.sub("", value).strip(" -|")}})
        await db.board_posts.update_one({"id": post["id"]}, {"$set": {
            "qualification": "", "selection_process": "", "exam_pattern": "", "syllabus": "",
            "how_to_apply": "", "instructions": "", "links": [], "documents": [],
        }})
    if ids:
        await db.board_posts.delete_many({"id": {"$in": ids}})
    from sarkari_sync import run_sarkari_sync

    return {"ok": True, "cleaned": len(ids), "synced": await run_sarkari_sync(db)}


class _OfferMetadataParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.meta: dict[str, str] = {}
        self.jsonld: list[str] = []
        self._capture_jsonld = False
        self._script_parts: list[str] = []
        self._capture_title = False
        self._title_parts: list[str] = []

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        if tag.lower() == "meta":
            key = str(values.get("property") or values.get("name") or "").lower()
            content = str(values.get("content") or "").strip()
            if key and content:
                self.meta[key] = content[:4000]
        elif tag.lower() == "script" and str(values.get("type", "")).lower() == "application/ld+json":
            self._capture_jsonld = True
            self._script_parts = []
        elif tag.lower() == "title":
            self._capture_title = True
            self._title_parts = []

    def handle_data(self, data):
        if self._capture_jsonld:
            self._script_parts.append(data)
        if self._capture_title:
            self._title_parts.append(data)

    def handle_endtag(self, tag):
        if tag.lower() == "script" and self._capture_jsonld:
            self.jsonld.append("".join(self._script_parts)[:20000])
            self._capture_jsonld = False
            self._script_parts = []
        elif tag.lower() == "title" and self._capture_title:
            self.meta["title"] = "".join(self._title_parts).strip()[:4000]
            self._capture_title = False
            self._title_parts = []


_KNOWN_MARKETPLACE_DOMAINS = {
    "amazon.in": "Amazon", "amazon.com": "Amazon",
    "amzn.to": "Amazon",
    "flipkart.com": "Flipkart", "meesho.com": "Meesho",
    "fkrt.it": "Flipkart",
    "myntra.com": "Myntra", "booksdum.com": "BooksDum",
    "booksdum.in": "BooksDum", "kapamart.in": "KapaMart",
    "kapaglobal.in": "KapaMart",
}


def _marketplace_for_host(host: str, settings: dict) -> str:
    normalized = host.lower().rstrip(".")
    for domain, name in _KNOWN_MARKETPLACE_DOMAINS.items():
        if normalized == domain or normalized.endswith("." + domain):
            return name
    affiliate_settings = settings.get("marketplace_affiliates") or {}
    extra_marketplaces = affiliate_settings.get("extra_marketplaces", [])
    for marketplace in extra_marketplaces if isinstance(extra_marketplaces, list) else []:
        if not isinstance(marketplace, dict):
            continue
        domain = str(marketplace.get("base_domain", "")).lower().strip().lstrip(".")
        if domain and (normalized == domain or normalized.endswith("." + domain)):
            return str(marketplace.get("name") or domain)[:80]
    raise HTTPException(422, "Use a supported marketplace product or storefront URL")


def _validated_marketplace_url(value: object, settings: dict) -> tuple[str, str]:
    if not isinstance(value, str) or len(value) > 3000:
        raise HTTPException(422, "Enter a valid marketplace URL")
    try:
        parsed = urlparse(value.strip())
        host = (parsed.hostname or "").lower().rstrip(".")
        if parsed.scheme.lower() != "https" or not host or parsed.username or parsed.password:
            raise ValueError("invalid URL")
        if parsed.port not in (None, 443):
            raise ValueError("invalid port")
        try:
            address = ipaddress.ip_address(host)
        except ValueError:
            address = None
        if address is not None and not address.is_global:
            raise ValueError("private address")
        marketplace = _marketplace_for_host(host, settings)
        return parsed.geturl(), marketplace
    except HTTPException:
        raise
    except (TypeError, ValueError) as exc:
        raise HTTPException(422, "Enter a public HTTPS marketplace URL") from exc


def _offer_url_import_values(parser: _OfferMetadataParser, source_url: str, marketplace: str) -> dict:
    title = parser.meta.get("og:title") or parser.meta.get("twitter:title") or parser.meta.get("title", "")
    image = parser.meta.get("og:image") or parser.meta.get("twitter:image", "")
    description = parser.meta.get("og:description") or parser.meta.get("description", "")
    mrp = deal_price = None
    for raw in parser.jsonld:
        try:
            data = json.loads(raw)
        except (ValueError, TypeError):
            continue
        candidates = data if isinstance(data, list) else [data]
        for item in candidates:
            if not isinstance(item, dict):
                continue
            if isinstance(item.get("@graph"), list):
                candidates.extend(x for x in item["@graph"] if isinstance(x, dict))
            if not title and item.get("name"):
                title = str(item["name"])
            if not image and item.get("image"):
                images = item["image"]
                image = str(images[0] if isinstance(images, list) and images else images)
            offers = item.get("offers") or {}
            if isinstance(offers, list):
                offers = offers[0] if offers else {}
            if isinstance(offers, dict):
                raw_price = offers.get("price") or offers.get("lowPrice")
                try:
                    deal_price = float(raw_price) if raw_price is not None else deal_price
                except (TypeError, ValueError):
                    pass
                for key in ("highPrice", "priceSpecification"):
                    price = offers.get(key)
                    if isinstance(price, dict):
                        price = price.get("price")
                    try:
                        mrp = float(price) if price is not None else mrp
                    except (TypeError, ValueError):
                        pass
    for key, target in (("product:price:amount", "deal"), ("og:price:amount", "deal"), ("product:original_price:amount", "mrp"), ("product:price:original_amount", "mrp")):
        if parser.meta.get(key):
            try:
                amount = float(parser.meta[key].replace(",", ""))
                if target == "deal" and deal_price is None:
                    deal_price = amount
                elif target == "mrp" and mrp is None:
                    mrp = amount
            except ValueError:
                pass
    if mrp is None and deal_price is not None:
        raw_mrp = parser.meta.get("product:price:original_amount")
        if raw_mrp:
            try:
                mrp = float(raw_mrp)
            except ValueError:
                pass
    image_url = urlparse(image)
    if image and image_url.scheme.lower() != "https":
        image = ""
    return {
        "title": str(title).strip()[:300],
        "description": str(description).strip()[:1000],
        "image_url": str(image)[:3000],
        "marketplace": marketplace,
        "product_url": source_url,
        "mrp": mrp,
        "offer_price": deal_price,
    }


async def _fetch_offer_metadata(product_url: str, marketplace: str, settings: dict) -> dict:
    try:
        async with httpx.AsyncClient(timeout=12, follow_redirects=False, headers={"User-Agent": "Mozilla/5.0 (compatible; KapaGlobalDeals/1.0)"}) as client:
            current_url = product_url
            for redirect_count in range(6):
                parsed = urlparse(current_url)
                addresses = await asyncio.wait_for(asyncio.to_thread(socket.getaddrinfo, parsed.hostname, parsed.port or 443, 0, socket.SOCK_STREAM), timeout=4)
                if not addresses or any(not ipaddress.ip_address(address[4][0]).is_global for address in addresses):
                    raise HTTPException(422, "Marketplace URL resolves to a non-public network")
                async with client.stream("GET", current_url) as response:
                    if response.status_code in {301, 302, 303, 307, 308}:
                        location = response.headers.get("location")
                        if not location or redirect_count == 5:
                            raise HTTPException(502, "Marketplace product URL redirected too many times")
                        current_url, marketplace = _validated_marketplace_url(urljoin(current_url, location), settings)
                        continue
                    if response.is_error:
                        raise HTTPException(502, f"Marketplace returned HTTP {response.status_code}")
                    final_url, marketplace = _validated_marketplace_url(str(response.url), settings)
                    content_type = response.headers.get("content-type", "").lower()
                    if "text/html" not in content_type and "application/xhtml" not in content_type:
                        raise HTTPException(422, "That marketplace URL did not return a product page")
                    chunks = []
                    length = 0
                    async for chunk in response.aiter_bytes():
                        length += len(chunk)
                        if length > 1_000_000:
                            break
                        chunks.append(chunk)
                    page = b"".join(chunks).decode(response.encoding or "utf-8", errors="replace")
                    break
            else:
                raise HTTPException(502, "Marketplace product URL redirected too many times")
    except HTTPException:
        raise
    except (OSError, asyncio.TimeoutError) as exc:
        logger.warning("Marketplace host could not be resolved safely: %s", type(exc).__name__)
        raise HTTPException(502, "Marketplace host could not be resolved") from exc
    except httpx.HTTPError as exc:
        logger.warning("Offer metadata fetch failed: %s", type(exc).__name__)
        raise HTTPException(502, "Could not fetch product details from that marketplace") from exc
    parser = _OfferMetadataParser()
    parser.feed(page)
    values = _offer_url_import_values(parser, final_url, marketplace)
    if not values["title"]:
        raise HTTPException(422, "Product title could not be found; enter product details manually")
    return values


def _discount_percent(mrp: object, offer_price: object) -> float:
    try:
        original, sale = float(mrp), float(offer_price)
        return round(max(0, (original - sale) * 100 / original), 2) if original > 0 and sale >= 0 else 0
    except (TypeError, ValueError):
        return 0


def _offer_input_values(body: dict, partner_id: str = "", partner: dict | None = None) -> dict:
    title = str(body.get("title", "")).strip()[:300]
    url = str(body.get("product_url", body.get("url", ""))).strip()
    mrp = body.get("mrp")
    price = body.get("offer_price", body.get("deal_price"))
    try:
        mrp = float(mrp) if mrp is not None else None
        price = float(price) if price is not None else None
    except (TypeError, ValueError) as exc:
        raise HTTPException(422, "MRP and offer price must be valid numbers") from exc
    if not title or not url:
        raise HTTPException(422, "Product title and URL are required")
    if mrp is not None and mrp <= 0 or price is not None and price < 0:
        raise HTTPException(422, "Enter valid product prices")
    if mrp is not None and price is not None and price > mrp:
        raise HTTPException(422, "Offer price cannot be greater than MRP")
    try:
        commission_pct = float(body.get("commission_pct", 0) or 0)
        coin_cashback = int(body.get("coin_cashback", 0) or 0)
        coupon_coin_cost = int(body.get("coupon_coin_cost", 0) or 0)
    except (TypeError, ValueError) as exc:
        raise HTTPException(422, "Commission and coin amounts must be valid numbers") from exc
    valid_till = None
    raw_date = body.get("valid_till")
    if raw_date:
        try:
            valid_till = datetime.fromisoformat(str(raw_date).replace("Z", "+00:00"))
            if valid_till.tzinfo is None:
                valid_till = valid_till.replace(tzinfo=timezone.utc)
        except ValueError as exc:
            raise HTTPException(422, "valid_till must be an ISO date or timestamp") from exc
    now = datetime.now(timezone.utc)
    partner = partner or {}
    return {
        "id": str(uuid.uuid4()),
        "title": title,
        "description": str(body.get("description", ""))[:2000],
        "marketplace": str(body.get("marketplace", "")).strip()[:80],
        "product_url": url,
        "image_url": str(body.get("image_url", ""))[:3000],
        "mrp": mrp,
        "offer_price": price,
        "discount_pct": _discount_percent(mrp, price),
        "coupon_code": str(body.get("coupon_code", "")).strip()[:100],
        "coupon_coin_cost": max(0, min(100000, coupon_coin_cost)),
        "valid_till": valid_till,
        "category": str(body.get("category", "General")).strip()[:100],
        "folder": str(body.get("folder", "")).strip()[:120],
        "commission_pct": max(0, min(100, commission_pct)),
        "coin_cashback": max(0, min(10000, coin_cashback)),
        "partner_id": partner_id,
        "partner_name": str(partner.get("brand_name") or partner.get("teacher_name") or ""),
        "source": "seller" if partner_id else "admin",
        "status": "pending",
        "views": 0,
        "clicks": 0,
        "share_count": 0,
        "conversion_count": 0,
        "gmv_inr": 0.0,
        "commission_owed_inr": 0.0,
        "settlement_status": "pending",
        "created_at": now,
        "updated_at": now,
    }


async def _queue_offer(values: dict, partner: dict | None = None) -> dict:
    settings = await db.site_settings.find_one({"key": "main"}) or {}
    marketplace_settings = settings.get("marketplace_affiliates") or {}
    defaults = {
        "Amazon": ("amazon_default_commission_pct", "amazon_coin_cashback"),
        "Flipkart": ("flipkart_default_commission_pct", "flipkart_coin_cashback"),
    }
    if values.get("marketplace") in defaults:
        commission_key, cashback_key = defaults[values["marketplace"]]
        if not values.get("commission_pct"):
            values["commission_pct"] = float(marketplace_settings.get(commission_key, 0) or 0)
        if not values.get("coin_cashback"):
            values["coin_cashback"] = int(marketplace_settings.get(cashback_key, 0) or 0)
    elif not values.get("commission_pct"):
        extra = marketplace_settings.get("extra_marketplaces", [])
        marketplace = next((item for item in extra if isinstance(item, dict) and str(item.get("name", "")).lower() == str(values.get("marketplace", "")).lower()), None) if isinstance(extra, list) else None
        if marketplace:
            values["commission_pct"] = float(marketplace.get("commission_pct", 0) or 0)
    guardrails = {**PUBLIC_SITE_SETTINGS_DEFAULTS["offer_guardrails"], **(settings.get("offer_guardrails") or {})}
    minimum = float(guardrails.get("min_discount_pct", 10) or 0)
    if guardrails.get("auto_expire_past_dates") and isinstance(values.get("valid_till"), datetime) and values["valid_till"] <= datetime.now(timezone.utc):
        values.update({"status": "rejected", "moderation_reason": "Offer end date has already passed"})
    elif values["discount_pct"] < minimum:
        values.update({"status": "rejected", "moderation_reason": f"Discount is below the configured {minimum:g}% minimum"})
    elif guardrails.get("auto_approve_verified_sellers") and partner and partner.get("trusted_partner"):
        values.update({"status": "approved", "approved_at": datetime.now(timezone.utc), "moderation_reason": ""})
    await db.marketplace_offers.insert_one(values)
    return jsonable_encoder({key: value for key, value in values.items() if key != "_id"})


async def _import_offer_url(url: str, partner_id: str = "", partner: dict | None = None) -> dict:
    settings = await db.site_settings.find_one({"key": "main"}) or {}
    validated_url, marketplace = _validated_marketplace_url(url, settings)
    values = await _fetch_offer_metadata(validated_url, marketplace, settings)
    values.update({"partner_id": partner_id, "category": "General"})
    values = _offer_input_values(values, partner_id, partner)
    return await _queue_offer(values, partner)


@app.get("/api/offers")
async def list_live_offers(marketplace: str = "", category: str = "", limit: int = 60):
    query: dict = {"status": "approved"}
    if marketplace:
        query["marketplace"] = marketplace
    if category:
        query["category"] = category
    now = datetime.now(timezone.utc)
    settings = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "offer_guardrails": 1}) or {}
    guardrails = {**PUBLIC_SITE_SETTINGS_DEFAULTS["offer_guardrails"], **(settings.get("offer_guardrails") or {})}
    if guardrails.get("auto_expire_past_dates", True):
        query["$or"] = [{"valid_till": None}, {"valid_till": {"$gt": now}}]
    offers = await db.marketplace_offers.find(query, {"_id": 0, "partner_id": 0}).sort([("discount_pct", -1), ("created_at", -1)]).to_list(max(1, min(limit, 100)))
    for offer in offers:
        offer["coupon_locked"] = bool(offer.get("coupon_coin_cost", 0) and offer.get("coupon_code"))
        if offer["coupon_locked"]:
            offer["coupon_code"] = ""
    return jsonable_encoder({"offers": offers})


@app.post("/api/offers/impression")
async def record_offer_impressions(body: dict, request: Request):
    session_id = str(body.get("session_id", ""))
    try:
        session_id = str(uuid.UUID(session_id))
    except (ValueError, TypeError, AttributeError) as exc:
        raise HTTPException(422, "session_id must be a UUID") from exc
    offer_ids = body.get("offer_ids", [])
    if not isinstance(offer_ids, list) or len(offer_ids) > 100:
        raise HTTPException(422, "offer_ids must be a list of up to 100 IDs")
    ids = list({str(item)[:100] for item in offer_ids if item})
    if not ids:
        return {"recorded": 0}
    now = datetime.now(timezone.utc)
    day = now.date().isoformat()
    user = await _current_user_optional(request)
    inserted = 0
    for offer in await db.marketplace_offers.find({"id": {"$in": ids}, "status": "approved"}, {"_id": 0, "id": 1, "partner_id": 1, "marketplace": 1}).to_list(100):
        impression = {"offer_id": offer["id"], "session_id": session_id, "day": day, "partner_id": str(offer.get("partner_id", "")), "marketplace": offer.get("marketplace", ""), "user_id": str(user.get("id", "")) if user else "", "created_at": now}
        try:
            result = await db.offer_impressions.update_one({"offer_id": offer["id"], "session_id": session_id, "day": day}, {"$setOnInsert": impression}, upsert=True)
        except DuplicateKeyError:
            continue
        if result.upserted_id:
            await db.marketplace_offers.update_one({"id": offer["id"]}, {"$inc": {"views": 1}})
            inserted += 1
    return {"recorded": inserted}


@app.get("/api/admin/deals")
async def admin_deal_queue(status: str = "pending", admin: dict = Depends(_require_super_admin)):
    if status not in {"pending", "approved", "rejected", "all"}:
        raise HTTPException(422, "status must be pending, approved, rejected or all")
    query = {} if status == "all" else {"status": status}
    offers = await db.marketplace_offers.find(query, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return jsonable_encoder({"offers": offers})


@app.post("/api/admin/deals/import-url")
async def admin_deal_import_url(body: dict, admin: dict = Depends(_require_super_admin)):
    return await _import_offer_url(str(body.get("product_url", body.get("url", ""))))


@app.put("/api/admin/deals/{offer_id}")
async def admin_moderate_deal(offer_id: str, body: dict, admin: dict = Depends(_require_super_admin)):
    allowed = {"title", "description", "image_url", "mrp", "offer_price", "coupon_code", "coupon_coin_cost", "valid_till", "category", "folder", "commission_pct", "creator_share_pct", "coin_cashback", "status", "moderation_reason"}
    updates = {key: body[key] for key in allowed if key in body}
    if "status" in updates and updates["status"] not in {"pending", "approved", "rejected"}:
        raise HTTPException(422, "status must be pending, approved or rejected")
    if "mrp" in updates or "offer_price" in updates:
        current = await db.marketplace_offers.find_one({"id": offer_id})
        if not current:
            raise HTTPException(404, "offer not found")
        mrp = updates.get("mrp", current.get("mrp"))
        price = updates.get("offer_price", current.get("offer_price"))
        try:
            mrp, price = float(mrp), float(price)
        except (TypeError, ValueError) as exc:
            raise HTTPException(422, "MRP and offer price must be valid numbers") from exc
        if mrp <= 0 or price < 0 or price > mrp:
            raise HTTPException(422, "Enter valid prices; the offer price must not exceed MRP")
        updates["discount_pct"] = _discount_percent(mrp, price)
        updates["mrp"], updates["offer_price"] = mrp, price
    if "commission_pct" in updates:
        try:
            commission = float(updates["commission_pct"])
        except (TypeError, ValueError) as exc:
            raise HTTPException(422, "commission_pct must be a percentage") from exc
        if not 0 <= commission <= 100:
            raise HTTPException(422, "commission_pct must be between 0 and 100")
        updates["commission_pct"] = commission
    if "creator_share_pct" in updates:
        try:
            creator_share = float(updates["creator_share_pct"])
        except (TypeError, ValueError) as exc:
            raise HTTPException(422, "creator_share_pct must be a percentage") from exc
        if not 0 <= creator_share <= 100:
            raise HTTPException(422, "creator_share_pct must be between 0 and 100")
        updates["creator_share_pct"] = creator_share
    for key, maximum in (("coin_cashback", 10000), ("coupon_coin_cost", 100000)):
        if key in updates:
            try:
                amount = int(updates[key])
            except (TypeError, ValueError) as exc:
                raise HTTPException(422, f"{key} must be a whole number") from exc
            if not 0 <= amount <= maximum:
                raise HTTPException(422, f"{key} must be between 0 and {maximum}")
            updates[key] = amount
    if "valid_till" in updates and updates["valid_till"] not in (None, ""):
        try:
            valid_till = datetime.fromisoformat(str(updates["valid_till"]).replace("Z", "+00:00"))
            updates["valid_till"] = valid_till.replace(tzinfo=timezone.utc) if valid_till.tzinfo is None else valid_till
        except ValueError as exc:
            raise HTTPException(422, "valid_till must be an ISO date or timestamp") from exc
    if "status" in updates:
        updates["approved_at"] = datetime.now(timezone.utc) if updates["status"] == "approved" else None
    updates["updated_at"] = datetime.now(timezone.utc)
    result = await db.marketplace_offers.update_one({"id": offer_id}, {"$set": updates})
    if not result.matched_count:
        raise HTTPException(404, "offer not found")
    return jsonable_encoder(await db.marketplace_offers.find_one({"id": offer_id}, {"_id": 0}) or {})


@app.post("/api/offers/redeem-coupon")
async def redeem_offer_coupon(body: dict, user: dict = Depends(_require_user)):
    offer_id = str(body.get("offer_id", ""))
    offer = await db.marketplace_offers.find_one({"id": offer_id, "status": "approved"})
    if not offer or not offer.get("coupon_code"):
        raise HTTPException(404, "Offer coupon not found")
    expiry = offer.get("valid_till")
    if isinstance(expiry, datetime) and expiry <= datetime.now(timezone.utc):
        raise HTTPException(410, "This offer has expired")
    cost = int(offer.get("coupon_coin_cost", 0) or 0)
    if cost <= 0:
        return {"coupon_code": offer["coupon_code"], "cost": 0}
    user_id = str(user["id"])
    if await db.coupon_redemptions.find_one({"offer_id": offer_id, "user_id": user_id}):
        return {"coupon_code": offer["coupon_code"], "cost": cost, "already_unlocked": True}
    result = await db.users.update_one({"id": user_id, "share_coins": {"$gte": cost}}, {"$inc": {"share_coins": -cost}})
    if not result.modified_count:
        raise HTTPException(409, f"You need {cost} KapaCoins to unlock this coupon")
    redemption = {"id": str(uuid.uuid4()), "offer_id": offer_id, "user_id": user_id, "coins_spent": cost, "created_at": datetime.now(timezone.utc)}
    try:
        await db.coupon_redemptions.insert_one(redemption)
    except DuplicateKeyError:
        await db.users.update_one({"id": user_id}, {"$inc": {"share_coins": cost}})
        return {"coupon_code": offer["coupon_code"], "cost": cost, "already_unlocked": True}
    except PyMongoError as exc:
        await db.users.update_one({"id": user_id}, {"$inc": {"share_coins": cost}})
        logger.exception("Coupon redemption could not be saved")
        raise HTTPException(503, "Coupon unlock could not be recorded; your coins were returned") from exc
    receipt = _signed_receipt("coupon_unlock", redemption["id"], {"offer_id": offer_id, "coins_spent": cost}, user_id)
    await db.attribution_receipts.insert_one(receipt)
    await db.coupon_redemptions.update_one({"id": redemption["id"]}, {"$set": {"receipt_id": receipt["receipt_id"]}})
    await db.audit_logs.insert_one({"id": str(uuid.uuid4()), "actor_id": user_id, "action": "financial.coupon_unlocked", "target_id": offer_id, "receipt_id": receipt["receipt_id"], "created_at": datetime.now(timezone.utc)})
    return {"coupon_code": offer["coupon_code"], "cost": cost, "already_unlocked": False}


@app.post("/api/offers/{offer_id}/share")
async def create_offer_share_link(offer_id: str, user: dict = Depends(_require_user)):
    offer = await db.marketplace_offers.find_one({"id": offer_id, "status": "approved"})
    if not offer:
        raise HTTPException(404, "offer not found")
    profile = await db.affiliate_profiles.find_one({"user_id": str(user["id"])})
    share_id = uuid.uuid4().hex
    await db.offer_shares.insert_one({"id": share_id, "offer_id": offer_id, "shared_by": str(user["id"]), "affiliate_code": str(profile.get("affiliate_code", "")) if profile else "", "reward_awarded": False, "created_at": datetime.now(timezone.utc)})
    await db.marketplace_offers.update_one({"id": offer_id}, {"$inc": {"share_count": 1}})
    return {"share_url": f"https://kapaglobal.in/offers/go/{offer_id}?sid={share_id}{'&aff=' + profile['affiliate_code'] if profile else ''}"}


@app.get("/api/offers/go/{offer_id}")
async def tracked_offer_redirect(offer_id: str, request: Request, aff: str = "", uid: str = "", sid: str = ""):
    from fastapi.responses import RedirectResponse
    offer = await db.marketplace_offers.find_one({"id": offer_id, "status": "approved"})
    if not offer:
        raise HTTPException(404, "offer not found")
    settings = await db.site_settings.find_one({"key": "main"}) or {}
    guardrails = {**PUBLIC_SITE_SETTINGS_DEFAULTS["offer_guardrails"], **(settings.get("offer_guardrails") or {})}
    if guardrails.get("auto_expire_past_dates", True) and isinstance(offer.get("valid_till"), datetime) and offer["valid_till"] <= datetime.now(timezone.utc):
        raise HTTPException(410, "This offer has expired")
    destination, marketplace = _validated_marketplace_url(offer.get("product_url", ""), settings)
    tags = settings.get("marketplace_affiliates") or {}
    parsed = urlparse(destination)
    params = parse_qs(parsed.query, keep_blank_values=True)
    tag = ""
    if marketplace == "Amazon" and tags.get("amazon_enabled"):
        tag = str(tags.get("amazon_associate_tag", "")).strip()
        if tag:
            params["tag"] = [tag]
    elif marketplace == "Flipkart" and tags.get("flipkart_enabled"):
        tag = str(tags.get("flipkart_affiliate_id", "")).strip()
        token = str(tags.get("flipkart_tracking_token", "")).strip()
        if tag:
            params["affid"] = [tag]
        if token:
            params["affExtParam1"] = [token]
    configured_extra = tags.get("extra_marketplaces", [])
    extra = next((item for item in configured_extra if isinstance(item, dict) and item.get("active") and str(item.get("name", "")).lower() == marketplace.lower()), None) if isinstance(configured_extra, list) else None
    if extra and extra.get("affiliate_param") and extra.get("affiliate_tag"):
        params[str(extra["affiliate_param"])[:80]] = [str(extra["affiliate_tag"])[:300]]
    click_id = uuid.uuid4().hex
    creator_code = re.sub(r"[^A-Z0-9-]", "", aff.upper())[:40]
    profile = await db.affiliate_profiles.find_one({"affiliate_code": creator_code}) if creator_code else None
    visitor = str((await _current_user_optional(request) or {}).get("id") or "")[:100]
    actual_affiliate = profile.get("affiliate_code") if profile and str(profile.get("user_id", "")) != visitor else ""
    now = datetime.now(timezone.utc)
    fingerprint = hashlib.sha256(f"{request.client.host if request.client else ''}|{request.headers.get('user-agent', '')[:250]}|{visitor}".encode()).hexdigest()
    click_window = int(now.timestamp() // 4)
    prior_click = await db.offer_clicks.find_one({"offer_id": offer_id, "visitor_fingerprint": fingerprint, "affiliate_code": actual_affiliate, "created_at": {"$gte": now - timedelta(seconds=4)}}, {"_id": 0})
    click_id = str(prior_click.get("id")) if prior_click else click_id
    click_receipt_id = str(prior_click.get("receipt_id", "")) if prior_click else ""
    if not prior_click:
        receipt = _signed_receipt("offer_click", click_id, {"offer_id": offer_id, "partner_id": str(offer.get("partner_id", "")), "affiliate_code": actual_affiliate, "marketplace": marketplace}, visitor)
        click = {"id": click_id, "receipt_id": receipt["receipt_id"], "offer_id": offer_id, "partner_id": str(offer.get("partner_id", "")), "affiliate_code": actual_affiliate, "user_id": visitor, "visitor_fingerprint": fingerprint, "click_window": click_window, "marketplace": marketplace, "created_at": now, "referrer": request.headers.get("referer", "")[:1000]}
        await db.attribution_receipts.insert_one(receipt)
        try:
            await db.offer_clicks.insert_one(click)
        except DuplicateKeyError:
            await db.attribution_receipts.delete_one({"receipt_id": receipt["receipt_id"]})
            duplicate = await db.offer_clicks.find_one({"offer_id": offer_id, "visitor_fingerprint": fingerprint, "affiliate_code": actual_affiliate, "click_window": click_window}, {"_id": 0, "id": 1})
            click_id = str((duplicate or {}).get("id") or click_id)
            prior_click = duplicate or {"id": click_id}
        if prior_click:
            pass
        else:
            click_receipt_id = receipt["receipt_id"]
            await db.marketplace_offers.update_one({"id": offer_id}, {"$inc": {"clicks": 1}})
    if sid and visitor:
        share = await db.offer_shares.find_one({"id": sid, "offer_id": offer_id, "reward_awarded": False})
        if share and str(share.get("shared_by")) != visitor:
            claimed = await db.offer_shares.update_one({"id": sid, "reward_awarded": False}, {"$set": {"reward_awarded": True, "rewarded_at": datetime.now(timezone.utc), "clicked_by": visitor}})
            if claimed.modified_count:
                await db.users.update_one({"id": str(share["shared_by"])}, {"$inc": {"share_coins": 5}})
                await db.offer_clicks.update_one({"id": click_id}, {"$set": {"share_id": sid, "share_rewarded": True}})
    params.update({"ref": ["kapaglobal"], "cid": [click_id]})
    if click_receipt_id:
        params["receipt_id"] = [click_receipt_id]
    if offer.get("partner_id"):
        params["seller"] = [str(offer["partner_id"])]
    if visitor:
        params["uid"] = [visitor]
    if actual_affiliate:
        params["aff"] = [actual_affiliate]
    target = parsed._replace(query="&".join(f"{quote(k)}={quote(value, safe='')}" for k, values in params.items() for value in values)).geturl()
    return RedirectResponse(target, status_code=302)


async def _ensure_affiliate_profile(user: dict) -> dict:
    user_id = str(user["id"])
    existing = await db.affiliate_profiles.find_one({"user_id": user_id}, {"_id": 0})
    if existing:
        return existing
    settings = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "affiliate_rules": 1, "affiliate_creator_settings": 1}) or {}
    commission_pct = float(
        (settings.get("affiliate_creator_settings") or {}).get(
            "default_creator_commission_share_pct",
            (settings.get("affiliate_rules") or {}).get("creator_share_pct", 60),
        )
    )
    name = re.sub(r"[^A-Z0-9]", "", str(user.get("name", "CREATOR")).upper())[:10] or "CREATOR"
    for _ in range(8):
        code = f"KG-{name}{uuid.uuid4().hex[:6].upper()}"
        profile = {
            "id": str(uuid.uuid4()),
            "user_id": user_id,
            "name": str(user.get("name") or "Creator")[:120],
            "handle": "",
            "affiliate_code": code,
            "tier": "Rising Creator",
            "commission_share_pct": commission_pct,
            "upi_id": "",
            "instagram_handle": "",
            "youtube_url": "",
            "telegram_url": "",
            "bio": "",
            "pinned_offer_ids": [],
            "public_page_views": 0,
            "status": "active",
            "created_at": datetime.now(timezone.utc),
        }
        try:
            await db.affiliate_profiles.insert_one(profile)
            return profile
        except DuplicateKeyError:
            existing = await db.affiliate_profiles.find_one({"user_id": user_id}, {"_id": 0})
            if existing:
                return existing
    raise HTTPException(status_code=503, detail="Could not allocate a unique Creator ID; please retry")


@app.post("/api/affiliates/join")
async def affiliate_join(user: dict = Depends(_require_user)):
    await _require_portal_permission(user, "affiliate-links", "can_create", "affiliate")
    return jsonable_encoder(await _ensure_affiliate_profile(user))


@app.get("/api/affiliates/me")
async def affiliate_me(user: dict = Depends(_require_user)):
    user_id = str(user["id"])
    await _require_any_portal_permission(
        user,
        [
            ("affiliate-links", "can_view"),
            ("affiliate-analytics", "can_view"),
            ("affiliate-payouts", "can_view"),
        ],
        "affiliate",
    )
    profile = await _ensure_affiliate_profile(user)
    code = profile["affiliate_code"]
    clicks = await db.offer_clicks.find({"affiliate_code": code}, {"_id": 0}).to_list(100000)
    conversions = await db.offer_conversions.find({"affiliate_code": code}, {"_id": 0}).to_list(100000)
    payouts = await db.affiliate_payouts.find({"affiliate_code": code}, {"_id": 0}).sort("created_at", -1).to_list(200)
    offer_ids = list({str(item.get("offer_id")) for item in clicks + conversions if item.get("offer_id")})
    offers = await db.marketplace_offers.find({"id": {"$in": offer_ids or ["__none__"]}}, {"_id": 0, "id": 1, "title": 1}).to_list(500)
    product_names = {row["id"]: row.get("title", "Product") for row in offers}
    earned = sum(float(x.get("creator_commission_inr", 0) or 0) for x in conversions)
    paid = sum(float(x.get("amount_inr", 0) or 0) for x in payouts if x.get("status") == "paid")
    today = datetime.now(timezone.utc).date()
    page_views_by_day = profile.get("daily_page_views", {})
    if not isinstance(page_views_by_day, dict):
        page_views_by_day = {}
    daily = []
    for offset in range(6, -1, -1):
        date = today - timedelta(days=offset)
        daily.append({
            "date": date.isoformat(),
            "views": int(page_views_by_day.get(date.isoformat(), 0) or 0),
            "clicks": sum(1 for item in clicks if isinstance(item.get("created_at"), datetime) and item["created_at"].date() == date),
            "conversions": sum(1 for item in conversions if isinstance(item.get("created_at"), datetime) and item["created_at"].date() == date),
        })
    per_offer = {}
    for click in clicks:
        offer_id = str(click.get("offer_id", ""))
        if not offer_id:
            continue
        slot = per_offer.setdefault(offer_id, {"offer_id": offer_id, "title": product_names.get(offer_id, "Product"), "clicks": 0})
        slot["clicks"] += 1
    attribution = {"Instagram": 0, "YouTube": 0, "WhatsApp / Telegram": 0, "Other": 0}
    for click in clicks:
        referrer = str(click.get("referrer", "")).lower()
        source = "Instagram" if "instagram" in referrer else "YouTube" if "youtube" in referrer else "WhatsApp / Telegram" if any(item in referrer for item in ("whatsapp", "telegram")) else "Other"
        attribution[source] += 1
    referral_orders = [
        {
            "id": str(item.get("id", "")),
            "date": item.get("created_at"),
            "product": product_names.get(str(item.get("offer_id", "")), "Marketplace product"),
            "marketplace": str(item.get("marketplace", "")),
            "status": "Verified",
            "commission_inr": round(float(item.get("creator_commission_inr", 0) or 0), 2),
        }
        for item in conversions
    ]
    referral_orders.sort(key=lambda row: row["date"] if isinstance(row["date"], datetime) else datetime.min.replace(tzinfo=timezone.utc), reverse=True)
    user_doc = await db.users.find_one({"id": user_id}, {"_id": 0, "share_coins": 1}) or {}
    settings = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "portal_acl": 1, "tax_rules": 1}) or {}
    portal_acl = settings.get("portal_acl")
    affiliate_permissions = portal_acl.get("affiliate", {}) if isinstance(portal_acl, dict) else {}
    profile_public = {key: value for key, value in profile.items() if key not in {"_id", "user_id", "payout_details_enc", "payout_details"}}
    tier_rules = {**PUBLIC_SITE_SETTINGS_DEFAULTS["tax_rules"], **(settings.get("tax_rules") or {})}
    tier, boost = _affiliate_tier_for_count(len(conversions), tier_rules)
    profile_public.update({"tier": tier, "commission_boost_pct": boost, "verified_conversions": len(conversions)})
    await db.affiliate_profiles.update_one({"user_id": user_id}, {"$set": {"tier": tier, "commission_boost_pct": boost, "verified_conversions": len(conversions)}})
    response = {
        "joined": True,
        "profile": profile_public,
        "kpis": {"views": int(profile.get("public_page_views", 0) or 0), "clicks": len(clicks), "conversions": len(conversions), "pending_commission_inr": round(max(0, earned - paid), 2), "paid_earnings_inr": round(paid, 2), "share_coins": int(user_doc.get("share_coins", 0) or 0)},
        "daily": daily,
        "products": list(per_offer.values()),
        "attribution": [{"platform": key, "clicks": value} for key, value in attribution.items()],
        "referral_orders": referral_orders[:200],
        "payouts": payouts,
    }
    if isinstance(affiliate_permissions.get("affiliate-analytics"), dict) and affiliate_permissions["affiliate-analytics"].get("can_view") is False:
        response.pop("kpis")
        response.pop("daily")
    if isinstance(affiliate_permissions.get("affiliate-links"), dict) and affiliate_permissions["affiliate-links"].get("can_view") is False:
        response.pop("products")
        response.pop("referral_orders", None)
    if isinstance(affiliate_permissions.get("affiliate-payouts"), dict) and affiliate_permissions["affiliate-payouts"].get("can_view") is False:
        response["profile"] = {key: value for key, value in profile_public.items() if key != "upi_id"}
        response.pop("payouts")
        response.pop("payout_details", None)
        if "kpis" in response:
            response["kpis"].pop("paid_earnings_inr")
            response["kpis"].pop("pending_commission_inr")
    else:
        response["payout_details"] = _read_payout_details(profile)
    return jsonable_encoder(response)


@app.get("/api/affiliates/{affiliate_code}/storefront")
async def affiliate_public_storefront(affiliate_code: str):
    code = re.sub(r"[^A-Z0-9-]", "", affiliate_code.upper())[:40]
    profile = await db.affiliate_profiles.find_one({"affiliate_code": code, "status": "active"}, {"_id": 0})
    if not profile:
        raise HTTPException(status_code=404, detail="Creator page not found")
    view_date = datetime.now(timezone.utc).date().isoformat()
    await db.affiliate_profiles.update_one(
        {"affiliate_code": code},
        {"$inc": {"public_page_views": 1, f"daily_page_views.{view_date}": 1}},
    )
    pinned_ids = profile.get("pinned_offer_ids", [])
    offers = await db.marketplace_offers.find(
        {"id": {"$in": pinned_ids[:100] if isinstance(pinned_ids, list) else []}, "status": "approved"},
        {"_id": 0, "id": 1, "title": 1, "marketplace": 1, "image_url": 1, "offer_price": 1, "mrp": 1, "discount_pct": 1},
    ).to_list(100)
    return jsonable_encoder({
        "creator": {
            "name": profile.get("name", "Creator"),
            "handle": profile.get("handle", ""),
            "affiliate_code": code,
            "tier": profile.get("tier", "Rising Creator"),
            "bio": profile.get("bio", ""),
            "instagram_handle": profile.get("instagram_handle", ""),
            "youtube_url": profile.get("youtube_url", ""),
            "telegram_url": profile.get("telegram_url", ""),
        },
        "offers": offers,
    })


@app.put("/api/affiliates/profile")
async def affiliate_update_profile(body: dict, user: dict = Depends(_require_user)):
    if set(body) == {"pinned_offer_ids"}:
        await _require_portal_permission(user, "affiliate-links", "can_create", "affiliate")
    else:
        await _require_portal_permission(user, "affiliate-payouts", "can_edit", "affiliate")
    profile = await db.affiliate_profiles.find_one({"user_id": str(user["id"])})
    if not profile:
        raise HTTPException(404, "Join the affiliate program first")
    updates = {}
    if "handle" in body:
        updates["handle"] = str(body["handle"]).strip()[:120]
    if "upi_id" in body:
        upi_id = str(body["upi_id"]).strip()[:100]
        if upi_id and not re.fullmatch(r"[A-Za-z0-9._-]{2,100}@[A-Za-z0-9.-]{2,100}", upi_id):
            raise HTTPException(422, "Enter a valid UPI ID")
        updates["upi_id"] = upi_id
    for key, limit in (("instagram_handle", 120), ("youtube_url", 500), ("telegram_url", 500), ("bio", 500)):
        if key in body:
            value = str(body[key]).strip()[:limit]
            if key.endswith("_url") and value and not _valid_https_url(value):
                raise HTTPException(status_code=422, detail=f"{key} must be an HTTPS URL")
            updates[key] = value
    if "pinned_offer_ids" in body:
        pinned_ids = body["pinned_offer_ids"]
        if not isinstance(pinned_ids, list) or len(pinned_ids) > 100 or any(not isinstance(item, str) or len(item) > 100 for item in pinned_ids):
            raise HTTPException(status_code=422, detail="pinned_offer_ids must be a list of up to 100 offer IDs")
        normalized_ids = list(dict.fromkeys(pinned_ids))
        approved = await db.marketplace_offers.count_documents({"id": {"$in": normalized_ids}, "status": "approved"})
        if approved != len(normalized_ids):
            raise HTTPException(status_code=422, detail="Only approved marketplace products can be pinned")
        updates["pinned_offer_ids"] = normalized_ids
    payout_fields = {"account_holder_name", "bank_name", "account_number", "ifsc_code", "pan_optional"}
    if payout_fields.intersection(body):
        details = _read_payout_details(profile)
        for key in payout_fields.intersection(body):
            details[key] = str(body[key]).strip()[:160]
        if details.get("account_number") and not details.get("ifsc_code"):
            raise HTTPException(status_code=422, detail="IFSC code is required when adding a bank account")
        if any(str(details.get(key, "")).strip() for key in payout_fields) or profile.get("payout_details_enc"):
            updates["payout_details_enc"] = _encrypt_payout_details(details)
    if updates:
        await db.affiliate_profiles.update_one({"user_id": str(user["id"])}, {"$set": updates})
    saved = await db.affiliate_profiles.find_one({"user_id": str(user["id"])}, {"_id": 0})
    profile_public = {key: value for key, value in saved.items() if key not in {"_id", "user_id", "payout_details_enc", "payout_details"}}
    return jsonable_encoder({**profile_public, "payout_details": _read_payout_details(saved)})


@app.post("/api/affiliates/payouts")
async def affiliate_request_payout(body: dict, user: dict = Depends(_require_user)):
    await _require_portal_permission(user, "affiliate-payouts", "can_create", "affiliate")
    profile = await db.affiliate_profiles.find_one({"user_id": str(user["id"])})
    if not profile:
        raise HTTPException(404, "Join the affiliate program first")
    bank_details = _read_payout_details(profile)
    has_bank_destination = bool(bank_details.get("account_number") and bank_details.get("ifsc_code"))
    if not profile.get("upi_id") and not has_bank_destination:
        raise HTTPException(422, "Add a UPI ID or complete bank account and IFSC details before requesting payout")
    pending = await db.affiliate_payouts.find_one({"affiliate_code": profile["affiliate_code"], "status": "pending"})
    if pending:
        raise HTTPException(409, "You already have a payout request under review")
    conversions = await db.offer_conversions.find({"affiliate_code": profile["affiliate_code"]}, {"creator_commission_inr": 1}).to_list(100000)
    paid = await db.affiliate_payouts.find({"affiliate_code": profile["affiliate_code"], "status": "paid"}, {"amount_inr": 1}).to_list(1000)
    amount = round(sum(float(x.get("creator_commission_inr", 0) or 0) for x in conversions) - sum(float(x.get("amount_inr", 0) or 0) for x in paid), 2)
    if amount <= 0:
        raise HTTPException(422, "There are no unpaid verified commissions yet")
    settings = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "affiliate_creator_settings": 1}) or {}
    minimum_payout = float((settings.get("affiliate_creator_settings") or {}).get("minimum_payout_inr", 500))
    if amount < minimum_payout:
        raise HTTPException(422, f"Your unpaid balance must reach ₹{minimum_payout:.0f} before requesting payout")
    payout = {
        "id": str(uuid.uuid4()),
        "affiliate_code": profile["affiliate_code"],
        "user_id": str(user["id"]),
        "amount_inr": amount,
        "upi_id": profile.get("upi_id", ""),
        "payout_method": "upi" if profile.get("upi_id") else "bank",
        "status": "pending",
        "created_at": datetime.now(timezone.utc),
    }
    await db.affiliate_payouts.insert_one(payout)
    return jsonable_encoder(payout)


def _offer_api_key_from_request(request: Request) -> str:
    return str(request.headers.get("x-seller-api-key") or request.headers.get("authorization", "").removeprefix("Bearer ")).strip()


async def _partner_for_offer_key(request: Request) -> dict:
    raw_key = _offer_api_key_from_request(request)
    if not raw_key or len(raw_key) > 200:
        raise HTTPException(401, "A valid Seller Sync API key is required")
    digest = hashlib.sha256(raw_key.encode()).hexdigest()
    partner = await db.partner_teachers.find_one({"offer_sync_key_hash": digest})
    if not partner:
        raise HTTPException(401, "Seller Sync API key is invalid")
    return partner


@app.post("/api/partner/offer-sync/key")
async def partner_regenerate_offer_key(user: dict = Depends(_require_partner)):
    partner_id = str(user["partner_id"])
    raw_key = "kg_live_" + uuid.uuid4().hex + uuid.uuid4().hex[:8]
    await db.partner_teachers.update_one({"id": partner_id}, {"$set": {"offer_sync_key_hash": hashlib.sha256(raw_key.encode()).hexdigest(), "offer_sync_key_created_at": datetime.now(timezone.utc)}})
    return {"api_key": raw_key, "webhook_url": "/api/partner/webhook/push-offer"}


@app.post("/api/partner/webhook/push-offer")
async def partner_webhook_push_offer(body: dict, request: Request):
    partner = await _partner_for_offer_key(request)
    portal_role = partner.get("portal_role") or partner.get("partner_type") or "partner"
    await _require_portal_permission({"portal_role": portal_role}, "seller-offers", "can_create", portal_role)
    settings = await db.site_settings.find_one({"key": "main"}) or {}
    url, marketplace = _validated_marketplace_url(body.get("product_url", ""), settings)
    values = _offer_input_values({**body, "product_url": url, "marketplace": marketplace}, str(partner["id"]), partner)
    return await _queue_offer(values, partner)


@app.post("/api/partner/deals/submit")
async def partner_submit_deal(body: dict, user: dict = Depends(_require_partner)):
    settings = await db.site_settings.find_one({"key": "main"}) or {}
    url, marketplace = _validated_marketplace_url(body.get("product_url", body.get("url", "")), settings)
    values = _offer_input_values({**body, "product_url": url, "marketplace": marketplace}, str(user["partner_id"]))
    partner = await db.partner_teachers.find_one({"id": str(user["partner_id"])}) or {}
    return await _queue_offer(values, partner)


@app.post("/api/partner/deals/import-url")
async def partner_import_deal_url(body: dict, user: dict = Depends(_require_partner)):
    partner = await db.partner_teachers.find_one({"id": str(user["partner_id"])}) or {}
    return await _import_offer_url(str(body.get("product_url", body.get("url", ""))), str(user["partner_id"]), partner)


@app.post("/api/partner/deals/bulk-csv")
async def partner_bulk_deals(body: dict, user: dict = Depends(_require_partner)):
    raw_csv = str(body.get("csv", ""))
    if not raw_csv or len(raw_csv.encode("utf-8")) > 1_000_000:
        raise HTTPException(422, "Paste a CSV file under 1 MB")
    try:
        reader = csv.DictReader(io.StringIO(raw_csv))
        if not reader.fieldnames:
            raise HTTPException(422, "CSV headers are missing")
        rows = list(reader)
    except csv.Error as exc:
        raise HTTPException(422, "Could not read the CSV file") from exc
    if len(rows) > 500:
        raise HTTPException(422, "A single CSV upload is limited to 500 offers")
    partner = await db.partner_teachers.find_one({"id": str(user["partner_id"])}) or {}
    imported = []
    for row in rows:
        mapped = {str(key or "").strip().lower().replace(" ", "_"): value for key, value in row.items()}
        settings = await db.site_settings.find_one({"key": "main"}) or {}
        url, marketplace = _validated_marketplace_url(mapped.get("url", mapped.get("product_url", "")), settings)
        values = _offer_input_values({"title": mapped.get("title"), "marketplace": marketplace, "product_url": url, "image_url": mapped.get("imageurl", mapped.get("image_url", "")), "mrp": mapped.get("mrp"), "offer_price": mapped.get("dealprice", mapped.get("deal_price", mapped.get("offer_price"))), "coupon_code": mapped.get("couponcode", mapped.get("coupon_code", "")), "category": mapped.get("category", "General")}, str(user["partner_id"]), partner)
        imported.append(await _queue_offer(values, partner))
    return {"imported": len(imported), "offers": imported}


@app.post("/api/partner/webhook/conversion")
async def partner_record_conversion(body: dict, request: Request):
    partner = await _partner_for_offer_key(request)
    portal_role = partner.get("portal_role") or partner.get("partner_type") or "partner"
    if portal_role not in DEFAULT_PORTAL_ACL:
        portal_role = "partner"
    await _require_portal_permission({"portal_role": portal_role}, "seller-offers", "can_edit", portal_role)
    offer_id = str(body.get("offer_id", ""))
    order_id = str(body.get("order_id", "")).strip()[:160]
    if not order_id:
        raise HTTPException(422, "order_id is required for idempotent conversion reporting")
    offer = await db.marketplace_offers.find_one({"id": offer_id, "partner_id": str(partner["id"]), "status": "approved"})
    if not offer:
        raise HTTPException(404, "approved seller offer not found")
    existing = await db.offer_conversions.find_one({"partner_id": str(partner["id"]), "order_id": order_id})
    if existing:
        return {"ok": True, "duplicate": True, "id": existing["id"]}
    try:
        order_value = float(body.get("order_value_inr", offer.get("offer_price") or 0))
    except (TypeError, ValueError) as exc:
        raise HTTPException(422, "order_value_inr must be a valid amount") from exc
    if order_value <= 0 or order_value > 10_000_000:
        raise HTTPException(422, "order_value_inr is outside the allowed range")
    click_id = str(body.get("click_id", ""))
    click = await db.offer_clicks.find_one({"id": click_id, "offer_id": offer_id}) if click_id else None
    settings = await db.site_settings.find_one({"key": "main"}) or {}
    split = {**PUBLIC_SITE_SETTINGS_DEFAULTS["affiliate_rules"], **(settings.get("affiliate_rules") or {})}
    creator_settings = {**PUBLIC_SITE_SETTINGS_DEFAULTS["affiliate_creator_settings"], **(settings.get("affiliate_creator_settings") or {})}
    seller_commission = order_value * float(offer.get("commission_pct", 0) or 0) / 100
    creator_code = str((click or {}).get("affiliate_code", ""))
    creator_cut = min(100, max(0, float(offer.get("creator_share_pct", creator_settings.get("default_creator_commission_share_pct", split.get("creator_share_pct", 60))) or 0)))
    creator_tier, tier_boost = "Silver", 0.0
    affiliate_profile = await db.affiliate_profiles.find_one({"affiliate_code": creator_code}) if creator_code else None
    if affiliate_profile:
        tax_rules = {**PUBLIC_SITE_SETTINGS_DEFAULTS["tax_rules"], **(settings.get("tax_rules") or {})}
        verified_count = len(await db.offer_conversions.find({"affiliate_code": creator_code}, {"_id": 0, "id": 1}).to_list(100000)) + 1
        thresholds = tax_rules.get("tier_conversion_thresholds") or {}
        boosts = tax_rules.get("tier_boost_pct") or {}
        for tier_name in ("Diamond", "Platinum", "Gold", "Silver"):
            if verified_count >= int(thresholds.get(tier_name, 0)):
                creator_tier = tier_name
                tier_boost = float(boosts.get(tier_name, 0))
                break
        creator_cut = min(100, creator_cut + tier_boost)
        await db.affiliate_profiles.update_one({"affiliate_code": creator_code}, {"$set": {"tier": creator_tier, "commission_boost_pct": tier_boost, "verified_conversions": verified_count}})
    conversion = {"id": str(uuid.uuid4()), "order_id": order_id, "offer_id": offer_id, "partner_id": str(partner["id"]), "affiliate_code": creator_code, "affiliate_tier": creator_tier if creator_code else "", "commission_boost_pct": tier_boost if creator_code else 0, "order_value_inr": round(order_value, 2), "commission_inr": round(seller_commission, 2), "creator_commission_inr": round(seller_commission * creator_cut / 100, 2) if creator_code else 0, "platform_commission_inr": round(seller_commission * (100 - creator_cut) / 100, 2) if creator_code else round(seller_commission, 2), "created_at": datetime.now(timezone.utc)}
    conversion["marketplace"] = offer.get("marketplace", "")
    conversion["coins_issued"] = int(offer.get("coin_cashback", 0) or 0) if click and click.get("user_id") else 0
    receipt = _signed_receipt("verified_order_conversion", conversion["id"], {"offer_id": offer_id, "partner_id": str(partner["id"]), "order_id": order_id, "gross_sales_inr": order_value, "commission_inr": conversion["commission_inr"], "affiliate_code": creator_code}, str((click or {}).get("user_id", "")))
    conversion["receipt_id"] = receipt["receipt_id"]
    try:
        await db.offer_conversions.insert_one(conversion)
    except DuplicateKeyError:
        existing = await db.offer_conversions.find_one({"partner_id": str(partner["id"]), "order_id": order_id})
        return {"ok": True, "duplicate": True, "id": existing.get("id") if existing else ""}
    await db.attribution_receipts.insert_one(receipt)
    await db.audit_logs.insert_one({"id": str(uuid.uuid4()), "actor_id": str(partner.get("id", "")), "action": "financial.conversion.recorded", "target_id": conversion["id"], "receipt_id": receipt["receipt_id"], "created_at": datetime.now(timezone.utc)})
    increments = {"conversion_count": 1, "gmv_inr": order_value, "commission_owed_inr": seller_commission}
    if conversion["coins_issued"]:
        increments["coins_issued"] = conversion["coins_issued"]
        await db.users.update_one({"id": click["user_id"]}, {"$inc": {"share_coins": conversion["coins_issued"]}})
    await db.marketplace_offers.update_one({"id": offer_id}, {"$inc": increments})
    return jsonable_encoder({"ok": True, "conversion": conversion})


@app.get("/api/partner/deals")
async def partner_deal_analytics(user: dict = Depends(_require_partner)):
    partner_id = str(user["partner_id"])
    offers = await db.marketplace_offers.find({"partner_id": partner_id}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    conversions = await db.offer_conversions.find({"partner_id": partner_id}, {"_id": 0}).to_list(10000)
    clicks = await db.offer_clicks.find({"partner_id": partner_id}, {"_id": 0}).to_list(100000)
    by_marketplace = {}
    for row in offers:
        slot = by_marketplace.setdefault(row.get("marketplace", "Other"), {"marketplace": row.get("marketplace", "Other"), "clicks": 0, "shares": 0, "conversions": 0, "gmv_inr": 0, "commission_owed_inr": 0, "coins_issued": 0})
        slot["clicks"] += int(row.get("clicks", 0) or 0)
        slot["shares"] += int(row.get("share_count", 0) or 0)
        slot["conversions"] += int(row.get("conversion_count", 0) or 0)
        slot["gmv_inr"] += float(row.get("gmv_inr", 0) or 0)
        slot["commission_owed_inr"] += float(row.get("commission_owed_inr", 0) or 0)
        slot["coins_issued"] += int(row.get("coins_issued", 0) or 0)
    creator_clicks = sum(1 for row in clicks if row.get("affiliate_code"))
    return jsonable_encoder({"offers": offers, "kpis": {"views": sum(int(x.get("views", 0) or 0) for x in offers), "clicks": len(clicks), "direct_clicks": len(clicks) - creator_clicks, "creator_driven_clicks": creator_clicks, "conversions": len(conversions), "creator_commission_inr": round(sum(float(x.get("creator_commission_inr", 0) or 0) for x in conversions), 2), "platform_commission_inr": round(sum(float(x.get("platform_commission_inr", 0) or 0) for x in conversions), 2), "gmv_inr": round(sum(float(x.get("gmv_inr", 0) or 0) for x in offers), 2), "commission_owed_inr": round(sum(float(x.get("commission_owed_inr", 0) or 0) for x in offers), 2)}, "marketplaces": list(by_marketplace.values())})


@app.get("/api/admin/affiliate-settlements")
async def admin_affiliate_settlements(admin: dict = Depends(_require_super_admin)):
    payouts = await db.affiliate_payouts.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    profiles = await db.affiliate_profiles.find({}, {"_id": 0}).to_list(10000)
    profile_map = {row.get("affiliate_code"): row for row in profiles}
    clicks_by_code = {}
    for item in await db.offer_clicks.find({"affiliate_code": {"$ne": ""}}, {"_id": 0, "affiliate_code": 1}).to_list(100000):
        clicks_by_code[item["affiliate_code"]] = clicks_by_code.get(item["affiliate_code"], 0) + 1
    conversions_by_code = {}
    earned_by_code = {}
    for item in await db.offer_conversions.find({"affiliate_code": {"$ne": ""}}, {"_id": 0, "affiliate_code": 1, "creator_commission_inr": 1}).to_list(100000):
        code = item["affiliate_code"]
        conversions_by_code[code] = conversions_by_code.get(code, 0) + 1
        earned_by_code[code] = earned_by_code.get(code, 0) + float(item.get("creator_commission_inr", 0) or 0)
    for payout in payouts:
        profile = profile_map.get(payout.get("affiliate_code"), {})
        payout.update({
            "creator_name": profile.get("name", ""),
            "handle": profile.get("handle", ""),
            "views": clicks_by_code.get(payout.get("affiliate_code"), 0),
            "clicks": clicks_by_code.get(payout.get("affiliate_code"), 0),
            "conversions": conversions_by_code.get(payout.get("affiliate_code"), 0),
            "earned_inr": round(earned_by_code.get(payout.get("affiliate_code"), 0), 2),
            "bank_details": _read_payout_details(profile),
        })
    sellers = await db.marketplace_offers.find({"status": "approved"}, {"_id": 0, "partner_id": 1, "partner_name": 1, "clicks": 1, "views": 1, "gmv_inr": 1, "commission_owed_inr": 1, "settlement_status": 1}).to_list(10000)
    all_clicks = await db.offer_clicks.find({"partner_id": {"$ne": ""}}, {"_id": 0, "partner_id": 1, "affiliate_code": 1}).to_list(100000)
    grouped = {}
    for row in sellers:
        key = row.get("partner_id", "")
        slot = grouped.setdefault(key, {"partner_id": key, "seller": row.get("partner_name", ""), "views": 0, "clicks": 0, "gmv_inr": 0, "commission_owed_inr": 0, "settlement_status": row.get("settlement_status", "pending")})
        for field in ("views", "clicks", "gmv_inr", "commission_owed_inr"):
            slot[field] += row.get(field, 0) or 0
    for click in all_clicks:
        slot = grouped.get(click.get("partner_id"))
        if slot:
            slot["creator_driven_clicks"] = slot.get("creator_driven_clicks", 0) + int(bool(click.get("affiliate_code")))
    for slot in grouped.values():
        slot["direct_clicks"] = max(0, slot["clicks"] - slot.get("creator_driven_clicks", 0))
    approved_offers = await db.marketplace_offers.find({"status": "approved"}, {"_id": 0, "marketplace": 1, "clicks": 1, "share_count": 1, "conversion_count": 1, "gmv_inr": 1, "commission_owed_inr": 1, "coins_issued": 1}).to_list(10000)
    by_marketplace = {}
    for item in approved_offers:
        name = item.get("marketplace", "Other")
        row = by_marketplace.setdefault(name, {"marketplace": name, "clicks": 0, "shares": 0, "conversions": 0, "gmv_inr": 0.0, "commission_earned_inr": 0.0, "coins_issued": 0})
        for key, source in (("clicks", "clicks"), ("shares", "share_count"), ("conversions", "conversion_count"), ("gmv_inr", "gmv_inr"), ("commission_earned_inr", "commission_owed_inr"), ("coins_issued", "coins_issued")):
            row[key] += item.get(source, 0) or 0
    return jsonable_encoder({"creator_payouts": payouts, "seller_settlements": list(grouped.values()), "marketplace_analytics": list(by_marketplace.values())})


@app.put("/api/admin/affiliate-settlements/{record_id}")
async def admin_mark_affiliate_settlement(record_id: str, body: dict, admin: dict = Depends(_require_super_admin)):
    status = str(body.get("status", ""))
    if status not in {"paid", "settled"}:
        raise HTTPException(422, "status must be paid or settled")
    result = await db.affiliate_payouts.update_one({"id": record_id}, {"$set": {"status": "paid", "paid_at": datetime.now(timezone.utc), "paid_by": str(admin.get("id", ""))}})
    if not result.matched_count:
        raise HTTPException(404, "payout request not found")
    await db.audit_logs.insert_one({"id": str(uuid.uuid4()), "actor_id": str(admin.get("id", "")), "actor_email": str(admin.get("email", "")), "action": "financial.affiliate_payout.settled", "target_id": record_id, "created_at": datetime.now(timezone.utc)})
    return {"ok": True, "id": record_id, "status": "paid"}


@app.put("/api/admin/seller-settlements/{partner_id}")
async def admin_mark_seller_settlement(partner_id: str, admin: dict = Depends(_require_super_admin)):
    result = await db.marketplace_offers.update_many({"partner_id": partner_id, "status": "approved", "settlement_status": {"$ne": "settled"}}, {"$set": {"settlement_status": "settled", "settled_at": datetime.now(timezone.utc), "settled_by": str(admin.get("id", ""))}})
    if not result.matched_count:
        raise HTTPException(404, "seller has no unsettled approved offers")
    conversions = await db.offer_conversions.find({"partner_id": partner_id}, {"_id": 0}).to_list(100000)
    total_sales = round(sum(float(row.get("order_value_inr", 0) or 0) for row in conversions), 2)
    commission = round(sum(float(row.get("commission_inr", 0) or 0) for row in conversions), 2)
    owner = await db.users.find_one({"partner_id": partner_id}, {"_id": 0, "id": 1})
    profile_record = await db.tax_profiles.find_one({"partner_id": partner_id}, {"_id": 0, "encrypted_profile": 1, "user_id": 1})
    profile = _decrypt_tax_vault(profile_record["encrypted_profile"]) if profile_record else {}
    settings = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "tax_rules": 1}) or {}
    rules = {**PUBLIC_SITE_SETTINGS_DEFAULTS["tax_rules"], **(settings.get("tax_rules") or {})}
    same_state = str(profile.get("state_code") or rules["platform_state_code"]) == str(rules["platform_state_code"])
    gst_rate = float(rules["commission_gst_pct"])
    commission_gst = round(commission * gst_rate / 100, 2)
    tds_rate = float(rules["tds_194o_with_pan_pct"] if profile.get("pan_number") else rules["tds_194o_no_pan_pct"])
    tds = round(total_sales * tds_rate / 100, 2)
    tcs = round(total_sales * float(rules["tcs_sec52_gst_pct"]) / 100, 2) if profile.get("is_gst_registered") else 0.0
    statement = {"id": str(uuid.uuid4()), "user_id": str((owner or {}).get("id") or (profile_record or {}).get("user_id") or ""), "partner_id": partner_id, "invoice_no": f"KG-SET-{uuid.uuid4().hex[:10].upper()}", "utr_ref": "", "status": "settled", "gross_sales_inr": total_sales, "kapa_coins_discount_inr": 0.0, "platform_commission_inr": commission, "commission_gst_cgst_inr": round(commission_gst / 2, 2) if same_state else 0.0, "commission_gst_sgst_inr": round(commission_gst / 2, 2) if same_state else 0.0, "commission_gst_igst_inr": 0.0 if same_state else commission_gst, "tds_194o_inr": tds, "tcs_sec52_inr": tcs, "net_bank_payout_inr": round(max(0.0, total_sales - commission - commission_gst - tds - tcs), 2), "created_at": datetime.now(timezone.utc)}
    receipt = _signed_receipt("seller_settlement", statement["id"], statement, statement["user_id"])
    statement["receipt_id"] = receipt["receipt_id"]
    await db.tax_statements.insert_one(statement)
    await db.attribution_receipts.insert_one(receipt)
    await db.audit_logs.insert_one({"id": str(uuid.uuid4()), "actor_id": str(admin.get("id", "")), "actor_email": str(admin.get("email", "")), "action": "financial.seller_settlement.recorded", "target_id": statement["id"], "receipt_id": receipt["receipt_id"], "created_at": datetime.now(timezone.utc)})
    return {"ok": True, "partner_id": partner_id, "settled_offers": result.modified_count}


# KapaGlobal compliance and trust primitives. Sensitive identifiers are encrypted at rest;
# only the authenticated owner and the Super Admin can read the plaintext vault.
def _tax_vault_key() -> bytes:
    import base64
    from fastapi import HTTPException
    configured = os.environ.get("PAYOUT_ENCRYPTION_KEY", "").strip()
    try:
        key = bytes.fromhex(configured) if re.fullmatch(r"[a-fA-F0-9]{64}", configured) else base64.urlsafe_b64decode(configured + "=" * (-len(configured) % 4))
    except Exception as exc:
        raise HTTPException(503, "Tax vault encryption is not configured; set PAYOUT_ENCRYPTION_KEY") from exc
    if len(key) != 32:
        raise HTTPException(503, "PAYOUT_ENCRYPTION_KEY must decode to exactly 32 bytes")
    return key


def _encrypt_tax_vault(values: dict) -> str:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    import base64
    nonce = os.urandom(12)
    payload = AESGCM(_tax_vault_key()).encrypt(nonce, json.dumps(values, separators=(",", ":")).encode(), b"kapaglobal-tax-vault-v1")
    return base64.urlsafe_b64encode(nonce + payload).decode()


def _decrypt_tax_vault(value: str) -> dict:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    import base64
    from cryptography.exceptions import InvalidTag
    try:
        payload = base64.urlsafe_b64decode(value.encode())
        return json.loads(AESGCM(_tax_vault_key()).decrypt(payload[:12], payload[12:], b"kapaglobal-tax-vault-v1"))
    except InvalidTag as exc:
        raise HTTPException(503, "Tax vault could not be decrypted; verify PAYOUT_ENCRYPTION_KEY") from exc
    except Exception as exc:
        if isinstance(exc, HTTPException):
            raise
        raise HTTPException(503, "Tax vault data is unavailable") from exc


def _clean_tax_profile(body: dict, state_default: str) -> dict:
    allowed = {"legal_entity_name", "pan_number", "aadhaar_last4", "gstin", "is_gst_registered", "state_code", "bank_account_holder", "bank_account_number", "ifsc_code", "upi_id"}
    if set(body) - allowed:
        raise HTTPException(422, "Unsupported tax profile fields")
    data = {key: body.get(key, "") for key in allowed}
    data["legal_entity_name"] = str(data["legal_entity_name"] or "").strip()[:160]
    data["pan_number"] = str(data["pan_number"] or "").strip().upper()
    if data["pan_number"] and not re.fullmatch(r"[A-Z]{5}[0-9]{4}[A-Z]", data["pan_number"]):
        raise HTTPException(422, "PAN must match the 10-character Indian PAN format")
    data["aadhaar_last4"] = str(data["aadhaar_last4"] or "").strip()
    if data["aadhaar_last4"] and not re.fullmatch(r"[0-9]{4}", data["aadhaar_last4"]):
        raise HTTPException(422, "Only the last four Aadhaar digits may be stored")
    data["gstin"] = str(data["gstin"] or "").strip().upper()
    if data["gstin"] and not re.fullmatch(r"[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]", data["gstin"]):
        raise HTTPException(422, "GSTIN must match the 15-character GSTIN format")
    if data["gstin"] and data["pan_number"] and data["gstin"][2:12] != data["pan_number"]:
        raise HTTPException(422, "GSTIN PAN portion must match the supplied PAN")
    if not isinstance(data["is_gst_registered"], bool):
        data["is_gst_registered"] = str(data["is_gst_registered"]).lower() in {"true", "1", "yes"}
    if data["is_gst_registered"] and not data["gstin"]:
        raise HTTPException(422, "GSTIN is required when GST registration is enabled")
    data["state_code"] = str(data["state_code"] or state_default).strip()
    if not re.fullmatch(r"[0-9]{2}", data["state_code"]):
        raise HTTPException(422, "State code must be two digits")
    for key in ("bank_account_holder", "bank_account_number", "ifsc_code", "upi_id"):
        data[key] = str(data[key] or "").strip()[:160]
    if data["ifsc_code"] and not re.fullmatch(r"[A-Z]{4}0[A-Z0-9]{6}", data["ifsc_code"].upper()):
        raise HTTPException(422, "IFSC code format is invalid")
    data["ifsc_code"] = data["ifsc_code"].upper()
    if data["bank_account_number"] and not re.fullmatch(r"[0-9]{6,24}", data["bank_account_number"]):
        raise HTTPException(422, "Bank account number must contain 6-24 digits")
    return data


@app.get("/api/tax/profile")
async def get_own_tax_profile(user: dict | None = Depends(_current_user_optional)):
    if not user:
        raise HTTPException(401, "Sign in to view your compliance vault")
    record = await db.tax_profiles.find_one({"user_id": str(user["id"])}, {"_id": 0})
    if not record:
        return {"profile": None, "updated_at": None}
    return {"profile": _decrypt_tax_vault(record["encrypted_profile"]), "updated_at": record.get("updated_at")}


@app.put("/api/tax/profile")
async def save_own_tax_profile(body: dict, user: dict | None = Depends(_current_user_optional)):
    if not user:
        raise HTTPException(401, "Sign in to save your compliance vault")
    settings = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "tax_rules": 1}) or {}
    rules = {**PUBLIC_SITE_SETTINGS_DEFAULTS["tax_rules"], **(settings.get("tax_rules") or {})}
    profile = _clean_tax_profile(body, str(rules.get("platform_state_code", "08")))
    now = datetime.now(timezone.utc)
    affiliate = await db.affiliate_profiles.find_one({"user_id": str(user["id"])}, {"_id": 0, "affiliate_code": 1})
    await db.tax_profiles.update_one({"user_id": str(user["id"])}, {"$set": {"user_id": str(user["id"]), "partner_id": str(user.get("partner_id", "")), "affiliate_code": str((affiliate or {}).get("affiliate_code", "")), "owner_type": str(user.get("portal_role") or user.get("role") or "student"), "encrypted_profile": _encrypt_tax_vault(profile), "updated_at": now}}, upsert=True)
    await db.audit_logs.insert_one({"id": str(uuid.uuid4()), "actor_id": str(user["id"]), "actor_email": str(user.get("email", "")), "action": "tax_profile.updated", "target_id": str(user["id"]), "created_at": now})
    return {"ok": True, "profile": profile, "updated_at": now.isoformat()}


@app.get("/api/partner/tax/statements")
async def partner_tax_statements(user: dict | None = Depends(_current_user_optional), since: str = "", until: str = ""):
    if not user:
        raise HTTPException(401, "Sign in to view tax statements")
    query = {"user_id": str(user["id"])}
    try:
        date_filter = {}
        if since: date_filter["$gte"] = datetime.fromisoformat(since).replace(tzinfo=timezone.utc)
        if until: date_filter["$lt"] = datetime.fromisoformat(until).replace(tzinfo=timezone.utc) + timedelta(days=1)
        if date_filter: query["created_at"] = date_filter
    except ValueError as exc:
        raise HTTPException(422, "since and until must use YYYY-MM-DD") from exc
    rows = await db.tax_statements.find(query, {"_id": 0}).sort("created_at", -1).to_list(5000)
    return {"statements": rows, "filters": {"since": since, "until": until}, "note": "Amounts reflect recorded KapaGlobal settlement events; have your CA verify applicability and statutory filing treatment."}


def _one_page_pdf(lines: list[str]) -> bytes:
    safe_lines = [line.encode("ascii", "replace").decode("ascii")[:110] for line in lines[:42]]
    commands = ["BT", "/F1 10 Tf", "50 780 Td"]
    for index, line in enumerate(safe_lines):
        escaped = line.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        if index: commands.append("0 -16 Td")
        commands.append(f"({escaped}) Tj")
    commands.append("ET")
    stream = "\n".join(commands).encode("ascii")
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
        b"<< /Length " + str(len(stream)).encode() + b" >>\nstream\n" + stream + b"\nendstream",
    ]
    result = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for number, obj in enumerate(objects, 1):
        offsets.append(len(result)); result.extend(f"{number} 0 obj\n".encode()); result.extend(obj); result.extend(b"\nendobj\n")
    xref = len(result)
    result.extend(f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode())
    for offset in offsets[1:]: result.extend(f"{offset:010d} 00000 n \n".encode())
    result.extend(f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF".encode())
    return bytes(result)


@app.get("/api/partner/tax/statements/{statement_id}.pdf")
async def partner_tax_statement_pdf(statement_id: str, user: dict | None = Depends(_current_user_optional)):
    if not user: raise HTTPException(401, "Sign in to view tax statements")
    statement = await db.tax_statements.find_one({"id": statement_id}, {"_id": 0})
    if not statement: raise HTTPException(404, "Settlement statement not found")
    if str(user.get("email", "")).lower() != "kkchy15121996@gmail.com" and statement.get("user_id") != str(user["id"]):
        raise HTTPException(403, "This statement belongs to another account")
    lines = ["KapaGlobal - Settlement Statement (CA review copy)", f"Invoice No: {statement.get('invoice_no', '')}", f"Receipt ID: {statement.get('receipt_id', '')}", f"UTR Ref: {statement.get('utr_ref') or 'Not recorded'}", f"Gross Sales INR: {statement.get('gross_sales_inr', 0)}", f"KapaCoins Discount INR: {statement.get('kapa_coins_discount_inr', 0)}", f"Platform Commission INR: {statement.get('platform_commission_inr', 0)}", f"Commission CGST INR: {statement.get('commission_gst_cgst_inr', 0)}", f"Commission SGST INR: {statement.get('commission_gst_sgst_inr', 0)}", f"Commission IGST INR: {statement.get('commission_gst_igst_inr', 0)}", f"TDS u/s 194O INR: {statement.get('tds_194o_inr', 0)}", f"GST TCS u/s 52 INR: {statement.get('tcs_sec52_inr', 0)}", f"Net Bank Payout INR: {statement.get('net_bank_payout_inr', 0)}", "", "Preparation copy only. Verify amounts and statutory treatment with your Chartered Accountant."]
    return Response(_one_page_pdf(lines), media_type="application/pdf", headers={"Content-Disposition": f'attachment; filename="settlement-{statement_id}.pdf"'})


def _csv_response(filename: str, rows: list[dict]) -> Response:
    keys = list(dict.fromkeys(key for row in rows for key in row.keys()))
    buffer = io.StringIO()
    writer = csv.DictWriter(buffer, fieldnames=keys or ["empty"], extrasaction="ignore")
    writer.writeheader()
    for row in rows:
        writer.writerow({key: (value.isoformat() if isinstance(value, datetime) else value) for key, value in row.items()})
    return Response(buffer.getvalue(), media_type="text/csv; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@app.get("/api/admin/tax/ca-export")
async def admin_tax_ca_export(
    format: str = "json", kind: str = "", since: str = "", until: str = "", admin: dict = Depends(_require_super_admin)
):
    if format not in {"json", "csv", "pdf"}:
        raise HTTPException(422, "format must be json, csv, or pdf")
    date_query: dict = {}
    try:
        if since: date_query["$gte"] = datetime.fromisoformat(since).replace(tzinfo=timezone.utc)
        if until: date_query["$lt"] = datetime.fromisoformat(until).replace(tzinfo=timezone.utc) + timedelta(days=1)
    except ValueError as exc:
        raise HTTPException(422, "since and until must use YYYY-MM-DD") from exc
    conversions = await db.offer_conversions.find({}, {"_id": 0}).sort("created_at", 1).to_list(200000)
    rules_doc = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "tax_rules": 1}) or {}
    rules = {**PUBLIC_SITE_SETTINGS_DEFAULTS["tax_rules"], **(rules_doc.get("tax_rules") or {})}
    profiles = await db.tax_profiles.find({}, {"_id": 0, "user_id": 1, "partner_id": 1, "affiliate_code": 1, "encrypted_profile": 1}).to_list(100000)
    profile_map, affiliate_profile_map = {}, {}
    for record in profiles:
        try:
            data = _decrypt_tax_vault(record["encrypted_profile"])
            profile_map[record["user_id"]] = data
            if record.get("partner_id"): profile_map[str(record["partner_id"])] = data
            if record.get("affiliate_code"): affiliate_profile_map[str(record["affiliate_code"]).upper()] = data
        except HTTPException: raise
    selected_since = datetime.fromisoformat(since).replace(tzinfo=timezone.utc) if since else None
    selected_until = datetime.fromisoformat(until).replace(tzinfo=timezone.utc) + timedelta(days=1) if until else None
    cumulative_194h, filtered_conversions = {}, []
    for item in conversions:
        created = item.get("created_at")
        if isinstance(created, datetime) and created.tzinfo is None: created = created.replace(tzinfo=timezone.utc)
        code = str(item.get("affiliate_code", "")).upper()
        fy_key = f"{created.year if created.month >= 4 else created.year - 1}:{code}" if isinstance(created, datetime) else f"unknown:{code}"
        commission_amount = float(item.get("creator_commission_inr", 0) or 0)
        cumulative_194h[fy_key] = cumulative_194h.get(fy_key, 0.0) + commission_amount
        in_period = (selected_since is None or (isinstance(created, datetime) and created >= selected_since)) and (selected_until is None or (isinstance(created, datetime) and created < selected_until))
        if in_period:
            item["_tds_194h_taxable_inr"] = round(max(0.0, min(commission_amount, cumulative_194h[fy_key] - float(rules["tds_194h_annual_threshold_inr"]))), 2)
            filtered_conversions.append(item)
    conversions = filtered_conversions
    invoices, tds_rows, tcs_rows = [], [], []
    for conversion in conversions:
        seller_profile = profile_map.get(str(conversion.get("partner_id", "")), {})
        affiliate_profile = affiliate_profile_map.get(str(conversion.get("affiliate_code", "")).upper(), {})
        commission = round(float(conversion.get("commission_inr", 0) or 0), 2)
        state = str(seller_profile.get("state_code") or rules["platform_state_code"])
        intra = state == str(rules["platform_state_code"])
        rate = float(rules["commission_gst_pct"])
        invoices.append({"invoice_no": f"KG-COM-{conversion.get('id', '')}", "invoice_date": conversion.get("created_at"), "recipient_gstin": seller_profile.get("gstin", ""), "pos": state, "sac": rules["commission_sac_code"], "taxable_value_inr": commission, "igst_inr": 0 if intra else round(commission * rate / 100, 2), "cgst_inr": round(commission * rate / 200, 2) if intra else 0, "sgst_inr": round(commission * rate / 200, 2) if intra else 0, "receipt_id": conversion.get("receipt_id", conversion.get("id", ""))})
        gross_sales = float(conversion.get("order_value_inr", 0) or 0)
        rate_194o = float(rules["tds_194o_with_pan_pct"] if seller_profile.get("pan_number") else rules["tds_194o_no_pan_pct"])
        tds_rows.append({"receipt_id": conversion.get("receipt_id", conversion.get("id", "")), "deductee_pan": seller_profile.get("pan_number", ""), "section": "194O", "gross_amount_inr": gross_sales, "tds_rate_pct": rate_194o, "tds_amount_inr": round(gross_sales * rate_194o / 100, 2)})
        if seller_profile.get("is_gst_registered"):
            rate_tcs = float(rules["tcs_sec52_gst_pct"])
            tcs_rows.append({"receipt_id": conversion.get("receipt_id", conversion.get("id", "")), "seller_gstin": seller_profile.get("gstin", ""), "pos": state, "gross_value_inr": gross_sales, "igst_inr": round(gross_sales * rate_tcs / 100, 2) if not intra else 0, "cgst_inr": round(gross_sales * rate_tcs / 200, 2) if intra else 0, "sgst_inr": round(gross_sales * rate_tcs / 200, 2) if intra else 0})
        tds_base = float(conversion.get("_tds_194h_taxable_inr", 0) or 0)
        if tds_base:
            rate_194h = float(rules["tds_194h_with_pan_pct"] if affiliate_profile.get("pan_number") else rules["tds_194h_no_pan_pct"])
            tds_rows.append({"receipt_id": conversion.get("receipt_id", conversion.get("id", "")), "deductee_pan": affiliate_profile.get("pan_number", ""), "section": "194H", "gross_amount_inr": tds_base, "tds_rate_pct": rate_194h, "tds_amount_inr": round(tds_base * rate_194h / 100, 2)})
    b2b_invoices = [row for row in invoices if row.get("recipient_gstin")]
    pack = {"period": {"since": since, "until": until}, "disclaimer": "Preparation pack only. Validate statutory applicability, thresholds, rates, GSTIN, PAN, invoice numbering and filing schemas with your Chartered Accountant before submission.", "platform_gstin": rules["platform_gstin"], "gstr1_b2b_commission": b2b_invoices, "gstr8_tcs_return": tcs_rows, "form_26q_tds_register": tds_rows, "gstr8_tcs_register": tcs_rows, "commission_gst_invoices": invoices}
    if format == "pdf":
        lines = ["KapaGlobal CA Filing Summary (review copy)", f"Period: {since or 'all'} to {until or 'all'}", f"Commission GST invoice rows: {len(invoices)}", f"TDS register rows: {len(tds_rows)}", f"GST TCS register rows: {len(tcs_rows)}", f"Commission taxable total INR: {round(sum(float(row.get('taxable_value_inr', 0) or 0) for row in invoices), 2)}", f"TDS total INR: {round(sum(float(row.get('tds_amount_inr', 0) or 0) for row in tds_rows), 2)}", f"TCS total INR: {round(sum(float(row.get('cgst_inr', 0) or 0) + float(row.get('sgst_inr', 0) or 0) + float(row.get('igst_inr', 0) or 0) for row in tcs_rows), 2)}", "", "Preparation copy only; not a government filing or tax opinion."]
        return Response(_one_page_pdf(lines), media_type="application/pdf", headers={"Content-Disposition": 'attachment; filename="kapaglobal_ca_filing_summary.pdf"'})
    if format == "csv":
        sheet = {"form_26q_tds_register": tds_rows, "gstr8_tcs_register": tcs_rows, "commission_gst_invoices": invoices, "gstr1_b2b_commission": b2b_invoices, "gstr8_tcs_return": tcs_rows}.get(kind)
        if sheet is None: raise HTTPException(422, "kind must name a supported CA export sheet")
        return _csv_response(f"{kind}.csv", sheet)
    return jsonable_encoder(pack)


@app.post("/api/tickets")
async def create_support_ticket(body: dict, user: dict | None = Depends(_current_user_optional)):
    if not user: raise HTTPException(401, "Sign in to open a support ticket")
    subject, message = str(body.get("subject", "")).strip()[:160], str(body.get("message", "")).strip()[:5000]
    if len(subject) < 4 or len(message) < 10: raise HTTPException(422, "Provide a subject and at least 10 characters of detail")
    receipt_id, order_id = str(body.get("receipt_id", "")).strip()[:120], str(body.get("order_id", "")).strip()[:120]
    issue_category = str(body.get("issue_category", "General support")).strip()[:80]
    screenshot_url = str(body.get("screenshot_url", "")).strip()[:2000]
    reference_type = str(body.get("reference_type", "receipt" if receipt_id else "order" if order_id else "none"))
    reference_id = str(body.get("reference_id", "")).strip()[:120]
    if reference_id and reference_type not in {"order", "receipt", "payout"}: raise HTTPException(422, "reference_type must be order, receipt, payout or none")
    if reference_id and reference_type == "receipt": receipt_id = reference_id
    if reference_id and reference_type == "order": order_id = reference_id
    if screenshot_url:
        parsed_screenshot = urlparse(screenshot_url)
        host = (parsed_screenshot.hostname or "").lower()
        if parsed_screenshot.scheme != "https" or not host or not (host == "drive.google.com" or host.endswith(".drive.google.com") or host == "docs.google.com" or host.endswith(".docs.google.com")):
            raise HTTPException(422, "Screenshot must be an HTTPS Google Drive or Docs link")
    if receipt_id:
        linked = await db.attribution_receipts.find_one({"receipt_id": receipt_id}, {"_id": 0, "user_id": 1, "payload": 1})
        if not linked: raise HTTPException(404, "Linked receipt was not found")
        payload = linked.get("payload") if isinstance(linked.get("payload"), dict) else {}
        owned = str(linked.get("user_id", "")) == str(user["id"]) or bool(user.get("partner_id") and str(payload.get("partner_id", "")) == str(user["partner_id"]))
        affiliate = await db.affiliate_profiles.find_one({"user_id": str(user["id"])}, {"_id": 0, "affiliate_code": 1})
        owned = owned or bool(affiliate and payload.get("affiliate_code") == affiliate.get("affiliate_code"))
        if not owned and str(user.get("email", "")).lower() != "kkchy15121996@gmail.com": raise HTTPException(403, "You cannot open a ticket against another account's receipt")
    if order_id:
        uid = str(user["id"])
        linked_order = await db.orders.find_one({"user_id": uid, "$or": [{"order_id": order_id}, {"id": order_id}]}, {"_id": 1})
        if not linked_order: linked_order = await db.print_publish_orders.find_one({"user_id": uid, "order_id": order_id}, {"_id": 1})
        if not linked_order: linked_order = await db.payments.find_one({"user_id": uid, "$or": [{"order_id": order_id}, {"batch_checkout_id": order_id}]}, {"_id": 1})
        if not linked_order and str(user.get("email", "")).lower() != "kkchy15121996@gmail.com": raise HTTPException(404, "Linked order was not found on your account")
    if reference_type == "payout" and reference_id:
        profile = await db.affiliate_profiles.find_one({"user_id": str(user["id"])}, {"_id": 0, "affiliate_code": 1})
        linked_payout = await db.affiliate_payouts.find_one({"id": reference_id, "affiliate_code": (profile or {}).get("affiliate_code", "__none__")}, {"_id": 1})
        if not linked_payout and user.get("partner_id"):
            linked_payout = await db.batch_settlements.find_one({"id": reference_id, "partner_id": str(user["partner_id"])}, {"_id": 1})
        if not linked_payout:
            linked_payout = await db.tax_statements.find_one({"id": reference_id, "user_id": str(user["id"])}, {"_id": 1})
        if not linked_payout and str(user.get("email", "")).lower() != "kkchy15121996@gmail.com": raise HTTPException(404, "Linked payout was not found on your account")
    now = datetime.now(timezone.utc)
    ticket = {"id": str(uuid.uuid4()), "user_id": str(user["id"]), "user_email": str(user.get("email", "")), "user_phone": str(user.get("mobile") or user.get("phone") or "")[:40], "role": _help_role_for_user(user), "subject": subject, "message": message, "issue_category": issue_category, "reference_type": reference_type, "reference_id": reference_id, "payout_id": reference_id if reference_type == "payout" else "", "screenshot_url": screenshot_url, "receipt_id": receipt_id, "order_id": order_id, "status": "Open", "replies": [], "source": "help_center" if body.get("source") == "help_center" else "support", "created_at": now, "updated_at": now}
    await db.support_tickets.insert_one(ticket)
    return jsonable_encoder({"ok": True, "ticket": {key: value for key, value in ticket.items() if key != "_id"}})


@app.get("/api/tickets")
async def list_support_tickets(admin: dict | None = Depends(_current_user_optional)):
    if not admin: raise HTTPException(401, "Sign in to view tickets")
    is_admin = str(admin.get("email", "")).lower() == "kkchy15121996@gmail.com"
    rows = await db.support_tickets.find({} if is_admin else {"user_id": str(admin["id"])}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return jsonable_encoder({"tickets": rows})


@app.put("/api/admin/tickets/{ticket_id}")
async def resolve_support_ticket(ticket_id: str, body: dict, admin: dict = Depends(_require_super_admin)):
    status = str(body.get("status", "Under Review"))
    if status not in {"Open", "Under Review", "Resolved"}: raise HTTPException(422, "Invalid ticket status")
    reply = str(body.get("reply", "")).strip()[:5000]
    update = {"status": status, "updated_at": datetime.now(timezone.utc), "resolved_by": str(admin["id"])}
    if reply: update["$unused"] = None
    if reply:
        await db.support_tickets.update_one({"id": ticket_id}, {"$set": {k: v for k, v in update.items() if k != "$unused"}, "$push": {"replies": {"by": str(admin["id"]), "message": reply, "created_at": datetime.now(timezone.utc)}}})
    else:
        await db.support_tickets.update_one({"id": ticket_id}, {"$set": update})
    row = await db.support_tickets.find_one({"id": ticket_id}, {"_id": 0})
    if not row: raise HTTPException(404, "Ticket not found")
    return jsonable_encoder({"ok": True, "ticket": row})


@app.get("/api/admin/receipts/{receipt_id}")
async def verify_attribution_receipt(receipt_id: str, admin: dict = Depends(_require_super_admin)):
    receipt = await db.attribution_receipts.find_one({"receipt_id": receipt_id}, {"_id": 0})
    if not receipt: raise HTTPException(404, "Receipt not found")
    canonical = _canonical_receipt_json({"receipt_id": receipt.get("receipt_id"), "event_type": receipt.get("event_type"), "event_id": receipt.get("event_id"), "user_id": receipt.get("user_id", ""), "payload": receipt.get("payload", {})})
    expected = hmac.new(_receipt_signing_secret(), canonical.encode("utf-8"), hashlib.sha256).hexdigest()
    return jsonable_encoder({**receipt, "verified": hmac.compare_digest(expected, str(receipt.get("signature", "")))})


@app.get("/api/receipts/me")
async def own_attribution_receipts(user: dict = Depends(_require_user)):
    user_id = str(user["id"])
    profile = await db.affiliate_profiles.find_one({"user_id": user_id}, {"_id": 0, "affiliate_code": 1})
    clauses = [{"user_id": user_id}]
    if user.get("partner_id"): clauses.append({"payload.partner_id": str(user["partner_id"])})
    if profile: clauses.append({"payload.affiliate_code": str(profile.get("affiliate_code", ""))})
    rows = await db.attribution_receipts.find({"$or": clauses}, {"_id": 0, "signature": 0, "payload_sha256": 0}).sort("created_at", -1).to_list(500)
    return jsonable_encoder({"receipts": rows})


@app.get("/api/admin/audit-logs")
async def admin_audit_logs(limit: int = 100, admin: dict = Depends(_require_super_admin)):
    rows = await db.audit_logs.find({}, {"_id": 0}).sort("created_at", -1).to_list(min(500, max(1, limit)))
    return jsonable_encoder({"logs": rows})


@app.get("/api/admin/abandoned-checkouts")
async def admin_abandoned_checkouts(admin: dict = Depends(_require_super_admin)):
    rows = await db.abandoned_checkouts.find({}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return jsonable_encoder({"leads": rows})


@app.get("/api/partner/abandoned-checkouts")
async def partner_abandoned_checkouts(user: dict = Depends(_require_partner)):
    rows = await db.abandoned_checkouts.find({"partner_id": str(user["partner_id"])}, {"_id": 0}).sort("created_at", -1).to_list(500)
    return jsonable_encoder({"leads": rows})


@app.get("/api/student/referral/me")
async def student_referral_dashboard(user: dict = Depends(_require_user)):
    code = str(user.get("student_referral_code") or f"KG{str(user['id']).replace('-', '')[:8].upper()}")
    if not user.get("student_referral_code"):
        await db.users.update_one({"id": str(user["id"]), "student_referral_code": {"$exists": False}}, {"$set": {"student_referral_code": code}})
    rewards = await db.student_referrals.find({"referrer_user_id": str(user["id"])}, {"_id": 0, "coins": 1}).to_list(10000)
    settings = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "tax_rules.referral_reward_coins": 1}) or {}
    reward = int(((settings.get("tax_rules") or {}).get("referral_reward_coins", 100)))
    return {"code": code, "invite_url": f"https://kapaglobal.in/login?ref_student={quote(code)}", "successful_referrals": len(rewards), "coins_earned": sum(int(row.get("coins", 0) or 0) for row in rewards), "coins_per_referral": reward}


def _receipt_signing_secret() -> bytes:
    value = os.environ.get("RECEIPT_SIGNING_SECRET", "").strip() or os.environ.get("JWT_SECRET", "").strip() or os.environ.get("PAYOUT_ENCRYPTION_KEY", "").strip()
    if len(value) < 16:
        raise HTTPException(503, "Receipt signing is not configured; set RECEIPT_SIGNING_SECRET")
    # Derive a fixed-size HMAC key; prefer the dedicated secret while retaining a
    # stable fallback for deployments that already configured JWT/payout secrets.
    return hashlib.sha256(f"kapaglobal-attribution-v1:{value}".encode("utf-8")).digest()


def _canonical_receipt_json(value: Any) -> str:
    def normalize(item: Any) -> Any:
        if isinstance(item, datetime):
            point = item.replace(tzinfo=timezone.utc) if item.tzinfo is None else item.astimezone(timezone.utc)
            return point.isoformat()
        if isinstance(item, dict):
            return {str(key): normalize(child) for key, child in item.items()}
        if isinstance(item, (list, tuple)):
            return [normalize(child) for child in item]
        return item
    return json.dumps(normalize(value), sort_keys=True, separators=(",", ":"), default=str)


def _signed_receipt(event_type: str, event_id: str, payload: dict, user_id: str = "") -> dict:
    receipt_id = f"KGR-{uuid.uuid4().hex.upper()}"
    canonical = _canonical_receipt_json({"receipt_id": receipt_id, "event_type": event_type, "event_id": event_id, "user_id": user_id, "payload": payload})
    signature = hmac.new(_receipt_signing_secret(), canonical.encode("utf-8"), hashlib.sha256).hexdigest()
    return {"receipt_id": receipt_id, "event_type": event_type, "event_id": event_id, "user_id": user_id, "payload": payload, "payload_sha256": hashlib.sha256(canonical.encode("utf-8")).hexdigest(), "signature": signature, "created_at": datetime.now(timezone.utc)}


def _record_signed_receipt(event_type: str, event_id: str, payload: dict, user_id: str = "") -> dict:
    receipt = _signed_receipt(event_type, event_id, payload, user_id)
    return receipt


def _affiliate_tier_for_count(count: int, rules: dict) -> tuple[str, float]:
    thresholds = rules.get("tier_conversion_thresholds") if isinstance(rules.get("tier_conversion_thresholds"), dict) else PUBLIC_SITE_SETTINGS_DEFAULTS["tax_rules"]["tier_conversion_thresholds"]
    boosts = rules.get("tier_boost_pct") if isinstance(rules.get("tier_boost_pct"), dict) else PUBLIC_SITE_SETTINGS_DEFAULTS["tax_rules"]["tier_boost_pct"]
    for tier in ("Diamond", "Platinum", "Gold", "Silver"):
        if count >= int(thresholds.get(tier, 0)):
            return tier, float(boosts.get(tier, 0))
    return "Silver", float(boosts.get("Silver", 0))


@app.get("/api/affiliates/leaderboard")
async def affiliate_leaderboard(limit: int = 20):
    profiles = await db.affiliate_profiles.find({"status": "active"}, {"_id": 0, "affiliate_code": 1, "name": 1, "handle": 1}).to_list(10000)
    conversions = await db.offer_conversions.find({"affiliate_code": {"$ne": ""}}, {"_id": 0, "affiliate_code": 1, "creator_commission_inr": 1}).to_list(100000)
    stats = {}
    for row in conversions:
        code = str(row.get("affiliate_code", "")).upper()
        slot = stats.setdefault(code, {"verified_conversions": 0, "commission_inr": 0.0})
        slot["verified_conversions"] += 1
        slot["commission_inr"] += float(row.get("creator_commission_inr", 0) or 0)
    settings = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "tax_rules": 1}) or {}
    rules = {**PUBLIC_SITE_SETTINGS_DEFAULTS["tax_rules"], **(settings.get("tax_rules") or {})}
    rows = []
    for profile in profiles:
        code = str(profile.get("affiliate_code", "")).upper()
        stat = stats.get(code, {"verified_conversions": 0, "commission_inr": 0.0})
        tier, boost = _affiliate_tier_for_count(stat["verified_conversions"], rules)
        rows.append({"name": profile.get("name", "Creator"), "handle": profile.get("handle", ""), "tier": tier, "verified_conversions": stat["verified_conversions"], "commission_boost_pct": boost})
    rows.sort(key=lambda row: row["verified_conversions"], reverse=True)
    return {"leaderboard": rows[:max(1, min(100, limit))]}


# Role-aware Help Center. Guide media is URL/YouTube-ID metadata only; no binary
# uploads or image proxying are performed by the backend.
HELP_ROLE_NAMES = {"student": "Student", "teacher": "Teacher / Partner", "youtuber": "YouTuber / Creator", "seller": "Seller / Vendor", "print_partner": "Print Partner", "affiliate": "Affiliate", "guest": "Guest"}
DEFAULT_HELP_GUIDES = [
    {"guide_id": "student-cbt-start", "role": "student", "category": "CBT Tests", "title": "Start and submit a CBT practice test", "summary": "Find a test, manage the timer, review answers, and submit safely.", "steps": ["Open Test Series and choose your exam folder.", "Check duration, marks, and instructions before starting.", "Use Save & Next or Mark for Review while moving through questions.", "Review the question palette and submit before the timer ends."], "checklist": ["Use a stable connection", "Confirm the test name and duration", "Wait for the result confirmation"], "image_url": "", "youtube_id": "", "keywords": ["cbt", "test", "exam", "timer", "submit"], "active": True, "order": 10},
    {"guide_id": "student-batches", "role": "student", "category": "Courses & Batches", "title": "Join a teacher batch and open lessons", "summary": "Complete checkout and find your enrolled batch from the dashboard.", "steps": ["Open a teacher storefront and select a batch.", "Review price, schedule, and included lessons.", "Complete checkout and wait for the enrollment confirmation.", "Open Dashboard or My Courses to continue your lessons."], "checklist": ["Keep your order or payment reference", "Refresh My Courses if payment just completed"], "image_url": "", "youtube_id": "", "keywords": ["batch", "course", "teacher", "enrollment", "lesson"], "active": True, "order": 20},
    {"guide_id": "student-wallet", "role": "student", "category": "KapaCoins", "title": "Understand wallet rewards and referrals", "summary": "Review your passbook, redeem rewards, and invite classmates.", "steps": ["Open Wallet to see the available KapaCoins balance.", "Check the passbook row for every earn or redemption.", "Use Student Referral Squad to share your invite link.", "Open a ticket with the relevant order or receipt if a reward is missing."], "checklist": ["Referral rewards are linked to a new signup", "Never share your password or OTP"], "image_url": "", "youtube_id": "", "keywords": ["wallet", "coins", "referral", "reward", "kapacoins"], "active": True, "order": 30},
    {"guide_id": "teacher-channel-sync", "role": "teacher", "category": "Creator Studio", "title": "Sync a YouTube channel and review content", "summary": "Connect external videos, verify quiz drafts, and publish channel updates.", "steps": ["Open Partner Portal and choose YouTube & Reels Sync.", "Paste a public channel, playlist, or video URL.", "Review imported metadata and quiz drafts before approval.", "Use Analytics to inspect audience actions and verified conversions."], "checklist": ["Use public HTTPS or YouTube links", "Do not upload video files to KapaGlobal"], "image_url": "", "youtube_id": "", "keywords": ["teacher", "youtube", "sync", "reel", "channel", "quiz"], "active": True, "order": 10},
    {"guide_id": "creator-payouts", "role": "youtuber", "category": "Creator & Affiliate", "title": "Set up creator links and understand payouts", "summary": "Use tracked links and review seller-verified conversions.", "steps": ["Complete your Creator Affiliate profile.", "Choose approved offers and create a tracked share link.", "Share the link on your connected social channels.", "Review verified orders and payout status in the Affiliate Hub."], "checklist": ["Clicks alone are not a verified commission", "Keep tax and bank details current in your vault"], "image_url": "", "youtube_id": "", "keywords": ["creator", "affiliate", "instagram", "youtube", "link", "payout"], "active": True, "order": 10},
    {"guide_id": "seller-marketplace-sync", "role": "seller", "category": "Amazon & Flipkart Sync", "title": "Sync marketplace offers and verify conversions", "summary": "Manage offer URLs, commission terms, and conversion records.", "steps": ["Open Partner Portal and select Seller Offer Sync Studio.", "Add a product URL and review the detected marketplace and offer details.", "Submit offers for moderation and wait for approval.", "Use verified order references to reconcile clicks, GMV, and commission."], "checklist": ["Use valid product URLs", "Keep PAN/GSTIN details current", "Ask your CA to validate filing treatment"], "image_url": "", "youtube_id": "", "keywords": ["seller", "amazon", "flipkart", "marketplace", "gst", "tds", "settlement"], "active": True, "order": 10},
    {"guide_id": "print-pod-orders", "role": "print_partner", "category": "Print & POD", "title": "Manage print services and order handoff", "summary": "Keep print files in your cloud drive and manage KapaGlobal order links.", "steps": ["Open Print & Publish Partner and review your approved profile.", "Keep service descriptions and catalog URLs up to date.", "Store print-ready files in your own Drive or cloud provider.", "Use order tracking and the Help Center with an order ID if a job needs attention."], "checklist": ["Only HTTPS cloud links are stored", "Do not send full Aadhaar details in support messages"], "image_url": "", "youtube_id": "", "keywords": ["print", "pod", "print publish", "order", "drive", "pdf"], "active": True, "order": 10},
    {"guide_id": "guest-account", "role": "guest", "category": "Account & Access", "title": "Sign in and choose the right portal", "summary": "Use your account to reach Student, Partner, Print, or Affiliate support.", "steps": ["Choose Sign in and use the email or mobile linked to your account.", "Use the portal selector or role-specific login link.", "After sign in, open Help & Support from your workspace header.", "If you cannot access the account, use the support WhatsApp link below."], "checklist": ["Never share OTPs or passwords", "Use the same email/mobile used for enrollment"], "image_url": "", "youtube_id": "", "keywords": ["login", "sign in", "account", "guest", "access"], "active": True, "order": 10},
]


def _help_role_for_user(user: dict | None) -> str:
    if not user: return "guest"
    role = str(user.get("portal_role") or user.get("partner_type") or "").lower().replace(" ", "_")
    if role in {"seller", "vendor"}: return "seller"
    if role in {"affiliate", "creator"}: return "affiliate"
    if role in {"print_partner", "print"}: return "print_partner"
    if role in {"youtuber", "youtube_creator", "creator_partner"}: return "youtuber"
    if role in {"teacher", "partner"} or user.get("partner_id"): return "teacher"
    user_role = str(user.get("role") or "").lower()
    return "student" if user_role != "admin" else "guest"


async def _ensure_help_guides():
    if await db.help_center_meta.find_one({"key": "default_guides_seeded"}, {"_id": 1}): return
    for guide in DEFAULT_HELP_GUIDES:
        await db.help_guides.update_one({"guide_id": guide["guide_id"]}, {"$setOnInsert": guide}, upsert=True)
    try:
        await db.help_center_meta.update_one({"key": "default_guides_seeded"}, {"$setOnInsert": {"key": "default_guides_seeded", "seeded_at": datetime.now(timezone.utc)}}, upsert=True)
    except DuplicateKeyError:
        pass


async def _help_settings() -> dict:
    row = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "help_settings": 1}) or {}
    return {**PUBLIC_SITE_SETTINGS_DEFAULTS["help_settings"], **(row.get("help_settings") or {})}


def _help_guide_public(row: dict) -> dict:
    row.pop("_id", None)
    return row


async def _help_reference_context(user: dict, reference_type: str, reference_id: str) -> dict:
    uid = str(user["id"])
    reference_id = reference_id.strip()[:120]
    if not reference_id or reference_type == "none": return {}
    if reference_type == "receipt":
        row = await db.attribution_receipts.find_one({"receipt_id": reference_id, "$or": [{"user_id": uid}, {"payload.partner_id": str(user.get("partner_id", "__none__"))}]}, {"_id": 0, "receipt_id": 1, "event_type": 1, "created_at": 1, "payload": 1})
        if not row:
            profile = await db.affiliate_profiles.find_one({"user_id": uid}, {"_id": 0, "affiliate_code": 1})
            if profile: row = await db.attribution_receipts.find_one({"receipt_id": reference_id, "payload.affiliate_code": profile.get("affiliate_code")}, {"_id": 0, "receipt_id": 1, "event_type": 1, "created_at": 1})
        return {"type": "receipt", "found": bool(row), "status": str((row or {}).get("event_type", "not found")), "reference_id": reference_id}
    if reference_type == "order":
        row = await db.orders.find_one({"user_id": uid, "$or": [{"order_id": reference_id}, {"id": reference_id}]}, {"_id": 0, "order_id": 1, "id": 1, "status": 1, "payment": 1, "created_at": 1})
        if not row: row = await db.print_publish_orders.find_one({"user_id": uid, "order_id": reference_id}, {"_id": 0, "order_id": 1, "status": 1, "created_at": 1})
        if not row: row = await db.payments.find_one({"user_id": uid, "$or": [{"order_id": reference_id}, {"batch_checkout_id": reference_id}]}, {"_id": 0, "order_id": 1, "status": 1, "kind": 1, "created_at": 1})
        return {"type": "order", "found": bool(row), "status": str((row or {}).get("status", "not found")), "reference_id": reference_id}
    if reference_type == "payout":
        profile = await db.affiliate_profiles.find_one({"user_id": uid}, {"_id": 0, "affiliate_code": 1})
        row = await db.affiliate_payouts.find_one({"id": reference_id, "affiliate_code": (profile or {}).get("affiliate_code", "__none__")}, {"_id": 0, "id": 1, "status": 1, "created_at": 1})
        if not row and user.get("partner_id"):
            row = await db.batch_settlements.find_one({"id": reference_id, "partner_id": str(user["partner_id"])}, {"_id": 0, "id": 1, "status": 1, "amount_inr": 1, "created_at": 1})
        if not row:
            row = await db.tax_statements.find_one({"id": reference_id, "user_id": uid}, {"_id": 0, "id": 1, "status": 1, "created_at": 1})
        return {"type": "payout", "found": bool(row), "status": str((row or {}).get("status", "not found")), "reference_id": reference_id}
    return {}


async def _help_generate_text(prompt: str, settings: dict) -> str | None:
    if not settings.get("ai_enabled"): return None
    provider = str(settings.get("ai_provider", "auto"))
    prompt = re.sub(r"[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}", "[email redacted]", prompt, flags=re.I)
    prompt = re.sub(r"(?<!\w)\+?[0-9][0-9 ()-]{8,}[0-9](?!\w)", "[phone or reference redacted]", prompt)
    prompt = re.sub(r"\b[A-Z]{5}[0-9]{4}[A-Z]\b", "[PAN redacted]", prompt, flags=re.I)
    prompt = re.sub(r"\b[0-9]{12}\b", "[Aadhaar redacted]", prompt)
    openai_key, gemini_key = os.getenv("OPENAI_API_KEY", "").strip(), os.getenv("GEMINI_API_KEY", "").strip()
    try:
        async with httpx.AsyncClient(timeout=25) as client:
            if provider in {"auto", "openai"} and openai_key:
                response = await client.post("https://api.openai.com/v1/chat/completions", headers={"Authorization": f"Bearer {openai_key}"}, json={"model": str(settings.get("ai_model") or "gpt-4o-mini"), "messages": [{"role": "system", "content": "You are KapaGlobal support. Use only provided policy and state. Give concise numbered steps; never promise refunds, payouts, statutory tax outcomes, or account changes."}, {"role": "user", "content": prompt}], "temperature": 0.2})
                response.raise_for_status()
                return str(response.json()["choices"][0]["message"]["content"]).strip()[:6000]
            if provider in {"auto", "gemini"} and gemini_key:
                model = str(settings.get("ai_model") or "gemini-2.0-flash") if provider == "gemini" else "gemini-2.0-flash"
                response = await client.post(f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={quote(gemini_key)}", json={"contents": [{"parts": [{"text": "You are KapaGlobal support. Use only provided policy and state. Give concise numbered steps; never promise refunds, payouts, statutory tax outcomes, or account changes.\n\n" + prompt}]}]})
                response.raise_for_status()
                return str(response.json()["candidates"][0]["content"]["parts"][0]["text"]).strip()[:6000]
    except Exception:
        logger.exception("Help Center AI provider request failed")
    return None


@app.get("/api/help/settings")
async def public_help_settings():
    settings = await _help_settings()
    return {key: settings[key] for key in ("support_whatsapp", "support_phone", "support_hours", "welcome_message", "ai_enabled")}


@app.get("/api/help/guides")
async def get_help_guides(role: str = "guest", search: str = ""):
    await _ensure_help_guides()
    role = role if role in HELP_ROLE_NAMES else "guest"
    rows = await db.help_guides.find({"active": True, "role": {"$in": [role, "all"]}}, {"_id": 0}).sort("order", 1).to_list(500)
    needle = search.strip().lower()
    if needle:
        rows = [row for row in rows if needle in " ".join([str(row.get("title", "")), str(row.get("summary", "")), str(row.get("category", "")), " ".join(row.get("keywords", []))]).lower()]
    return {"guides": rows, "role": role, "role_label": HELP_ROLE_NAMES[role]}


@app.post("/api/help/ai-resolve")
async def help_ai_resolve(body: dict, user: dict | None = Depends(_current_user_optional)):
    question = str(body.get("question", "")).strip()[:2000]
    if len(question) < 4: raise HTTPException(422, "Ask a question with at least four characters")
    requested_role = str(body.get("role", ""))
    role = requested_role if requested_role in HELP_ROLE_NAMES else (_help_role_for_user(user) if user else "guest")
    if role not in HELP_ROLE_NAMES: role = "guest"
    await _ensure_help_guides()
    guides = await db.help_guides.find({"active": True, "role": {"$in": [role, "all"]}}, {"_id": 0}).sort("order", 1).to_list(100)
    terms = set(re.findall(r"[a-z0-9]+", question.lower()))
    ranked = sorted(guides, key=lambda row: sum(1 for term in terms if term in " ".join([str(row.get("title", "")), str(row.get("summary", "")), " ".join(row.get("keywords", []))]).lower()), reverse=True)
    relevant = ranked[:3]
    reference_type = str(body.get("reference_type", "none"))
    reference_id = str(body.get("reference_id", ""))[:120]
    context = await _help_reference_context(user, reference_type, reference_id) if user and reference_type in {"order", "receipt", "payout"} else {}
    wallet_context = {}
    if user:
        wallet = await db.coin_wallets.find_one({"user_id": str(user["id"])}, {"_id": 0, "balance": 1})
        if wallet: wallet_context = {"wallet_balance": int(wallet.get("balance", 0) or 0)}
    settings = await _help_settings()
    guide_context = [{"title": row.get("title"), "summary": row.get("summary"), "steps": row.get("steps", []), "checklist": row.get("checklist", [])} for row in relevant]
    answer = await _help_generate_text(json.dumps({"role": role, "question": question, "verified_reference_state": context, "wallet_state": wallet_context, "guides": guide_context}, ensure_ascii=False), settings)
    if not answer:
        if context.get("found"):
            answer = f"I found this {context['type']} in your account. Its recorded status is **{context['status']}**. Check the linked guide below for the next step, or raise a ticket with this reference if the status looks wrong."
        elif relevant:
            answer = f"Here are the best matching {HELP_ROLE_NAMES[role]} steps. Follow the checklist, then choose **Yes, Problem Solved** or raise a ticket if the issue remains."
        else:
            answer = "I could not find a matching guide yet. Add an order, receipt, or payout reference if you have one, or raise a ticket so support can investigate."
    return {"answer": answer, "guides": relevant, "reference": context, "wallet": wallet_context, "ai_used": bool(settings.get("ai_enabled") and (os.getenv("OPENAI_API_KEY") or os.getenv("GEMINI_API_KEY")))}


@app.post("/api/help/callback")
async def request_help_callback(body: dict, user: dict | None = Depends(_current_user_optional)):
    if not user: raise HTTPException(401, "Sign in to request a callback")
    phone = re.sub(r"[^0-9+() -]", "", str(body.get("phone", ""))).strip()[:32]
    if len(re.sub(r"\D", "", phone)) < 10: raise HTTPException(422, "Enter a valid mobile number")
    slot = str(body.get("preferred_slot", ""))
    if slot not in {"10:00 AM – 1:00 PM", "2:00 PM – 5:00 PM", "5:00 PM – 8:00 PM"}: raise HTTPException(422, "Choose one of the available callback time slots")
    language = str(body.get("language", "English"))
    if language not in {"Hindi", "English"}: raise HTTPException(422, "Choose Hindi or English")
    topic = str(body.get("topic", "")).strip()[:1000]
    if len(topic) < 3: raise HTTPException(422, "Briefly describe what you need help with")
    settings = await _help_settings()
    now = datetime.now(timezone.utc)
    callback = {"id": str(uuid.uuid4()), "user_id": str(user["id"]), "role": _help_role_for_user(user), "user_email": str(user.get("email", "")), "phone": phone, "preferred_slot": slot, "language": language, "topic": topic, "status": "Scheduled", "sla_due_at": now + timedelta(minutes=int(settings["callback_sla_minutes"])), "created_at": now, "updated_at": now}
    await db.help_callbacks.insert_one(callback)
    return jsonable_encoder({"ok": True, "callback": {key: value for key, value in callback.items() if key != "_id"}})


@app.get("/api/help/requests")
async def own_help_requests(user: dict | None = Depends(_current_user_optional)):
    if not user: raise HTTPException(401, "Sign in to view your support history")
    uid = str(user["id"])
    tickets = await db.support_tickets.find({"user_id": uid}, {"_id": 0}).sort("created_at", -1).to_list(200)
    callbacks = await db.help_callbacks.find({"user_id": uid}, {"_id": 0}).sort("created_at", -1).to_list(200)
    return jsonable_encoder({"tickets": tickets, "callbacks": callbacks})


@app.get("/api/admin/help/guides")
async def admin_help_guides(admin: dict = Depends(_require_super_admin)):
    await _ensure_help_guides()
    rows = await db.help_guides.find({}, {"_id": 0}).sort("order", 1).to_list(1000)
    return {"guides": rows}


def _clean_help_guide(body: dict, existing: dict | None = None) -> dict:
    value = {**(existing or {}), **body}
    title = str(value.get("title", "")).strip()[:180]
    role = str(value.get("role", "student"))
    if not title or role not in {*HELP_ROLE_NAMES, "all"}: raise HTTPException(422, "Guide title and valid role are required")
    steps = value.get("steps", [])
    checklist = value.get("checklist", [])
    keywords = value.get("keywords", [])
    if not isinstance(steps, list) or len(steps) > 16 or any(not isinstance(step, str) for step in steps): raise HTTPException(422, "Guide steps must be a list of at most 16 text items")
    if not isinstance(checklist, list) or len(checklist) > 20 or any(not isinstance(step, str) for step in checklist): raise HTTPException(422, "Checklist must be a list of at most 20 text items")
    if not isinstance(keywords, list) or len(keywords) > 30: raise HTTPException(422, "Guide keywords must be a list")
    if not isinstance(value.get("active", True), bool): raise HTTPException(422, "Guide active must be a boolean")
    image_url = str(value.get("image_url", "")).strip()[:2000]
    if image_url and not _valid_https_url(image_url): raise HTTPException(422, "Guide illustration must be an HTTPS external URL")
    youtube_id = str(value.get("youtube_id", "")).strip()
    if youtube_id and not re.fullmatch(r"[A-Za-z0-9_-]{11}", youtube_id): raise HTTPException(422, "YouTube walkthrough ID must be 11 characters")
    try: order = max(0, min(100000, int(value.get("order", 100))))
    except (TypeError, ValueError): raise HTTPException(422, "Guide order must be an integer")
    return {"guide_id": str(value.get("guide_id") or uuid.uuid4().hex), "role": role, "category": str(value.get("category", "General"))[:100], "title": title, "summary": str(value.get("summary", "")).strip()[:1000], "steps": [step.strip()[:1000] for step in steps], "checklist": [step.strip()[:500] for step in checklist], "keywords": [str(word).strip().lower()[:60] for word in keywords if str(word).strip()], "image_url": image_url, "youtube_id": youtube_id, "active": bool(value.get("active", True)), "order": order}


@app.post("/api/admin/help/guides")
async def admin_create_help_guide(body: dict, admin: dict = Depends(_require_super_admin)):
    guide = _clean_help_guide(body)
    guide["created_at"] = datetime.now(timezone.utc)
    guide["updated_at"] = guide["created_at"]
    try: await db.help_guides.insert_one(guide)
    except DuplicateKeyError: raise HTTPException(409, "A guide with this ID already exists")
    return jsonable_encoder(guide)


@app.put("/api/admin/help/guides/{guide_id}")
async def admin_update_help_guide(guide_id: str, body: dict, admin: dict = Depends(_require_super_admin)):
    current = await db.help_guides.find_one({"guide_id": guide_id}, {"_id": 0})
    if not current: raise HTTPException(404, "Help guide not found")
    guide = _clean_help_guide(body, current)
    guide["guide_id"] = guide_id
    guide["updated_at"] = datetime.now(timezone.utc)
    await db.help_guides.update_one({"guide_id": guide_id}, {"$set": guide})
    return jsonable_encoder(guide)


@app.delete("/api/admin/help/guides/{guide_id}")
async def admin_delete_help_guide(guide_id: str, admin: dict = Depends(_require_super_admin)):
    result = await db.help_guides.delete_one({"guide_id": guide_id})
    if not result.deleted_count: raise HTTPException(404, "Help guide not found")
    return {"ok": True, "guide_id": guide_id}


@app.get("/api/admin/help/settings")
async def admin_get_help_settings(admin: dict = Depends(_require_super_admin)):
    return await _help_settings()


@app.put("/api/admin/help/settings")
async def admin_update_help_settings(body: dict, admin: dict = Depends(_require_super_admin)):
    settings = await _help_settings()
    if set(body) - set(settings): raise HTTPException(422, "Unsupported help settings")
    # Reuse the same strict site-settings validator for a single source of truth.
    update = PublicSiteSettingsUpdate(help_settings=body)
    await update_public_site_settings(update, admin)
    return await _help_settings()


@app.get("/api/admin/help/requests")
async def admin_help_requests(role: str = "all", kind: str = "all", admin: dict = Depends(_require_super_admin)):
    if role not in {*HELP_ROLE_NAMES, "all"}: raise HTTPException(422, "Invalid role filter")
    if kind not in {"all", "tickets", "callbacks"}: raise HTTPException(422, "Invalid request type filter")
    role_query = {} if role == "all" else {"role": role}
    tickets, callbacks = [], []
    if kind in {"all", "tickets"}: tickets = await db.support_tickets.find(role_query, {"_id": 0}).sort("created_at", -1).to_list(500)
    if kind in {"all", "callbacks"}: callbacks = await db.help_callbacks.find(role_query, {"_id": 0}).sort("created_at", -1).to_list(500)
    return jsonable_encoder({"tickets": tickets, "callbacks": callbacks})


@app.post("/api/admin/help/ai-draft/{ticket_id}")
async def admin_help_ai_draft(ticket_id: str, admin: dict = Depends(_require_super_admin)):
    ticket = await db.support_tickets.find_one({"id": ticket_id}, {"_id": 0})
    if not ticket: raise HTTPException(404, "Ticket not found")
    await _ensure_help_guides()
    guides = await db.help_guides.find({"active": True, "role": {"$in": [ticket.get("role", "guest"), "all"]}}, {"_id": 0, "title": 1, "steps": 1}).to_list(8)
    settings = await _help_settings()
    prompt = json.dumps({"task": "Draft a kind, concise support response for an admin to review. Do not promise refunds or financial outcomes. Include next actionable steps and ask for only information necessary.", "role": ticket.get("role", "guest"), "category": ticket.get("issue_category", "General"), "subject": ticket.get("subject", ""), "message": ticket.get("message", ""), "guides": guides}, ensure_ascii=False)
    draft = await _help_generate_text(prompt, settings)
    if not draft: draft = f"Hi, thanks for contacting KapaGlobal Support about {ticket.get('subject', 'your request')}. We’re reviewing the details. Please check the related Help Center guide and reply here if you can share any additional non-sensitive context. Never share your password or OTP."
    return {"draft_reply": draft, "ai_used": bool(settings.get("ai_enabled") and (os.getenv("OPENAI_API_KEY") or os.getenv("GEMINI_API_KEY")))}


@app.put("/api/admin/help/callbacks/{callback_id}")
async def admin_update_help_callback(callback_id: str, body: dict, admin: dict = Depends(_require_super_admin)):
    status = str(body.get("status", ""))
    if status not in {"Scheduled", "Calling", "Completed", "Cancelled"}: raise HTTPException(422, "Invalid callback status")
    row = await db.help_callbacks.find_one({"id": callback_id}, {"_id": 0})
    if not row: raise HTTPException(404, "Callback request not found")
    await db.help_callbacks.update_one({"id": callback_id}, {"$set": {"status": status, "updated_at": datetime.now(timezone.utc), "updated_by": str(admin["id"])}})
    return {"ok": True, "id": callback_id, "status": status}


@app.get("/api/tests/rule-presets")
async def get_test_rule_presets():
    from lib.exam_presets import EXAM_RULE_PRESETS
    return {"presets": EXAM_RULE_PRESETS}


@app.get("/api/partner/tests")
async def partner_list_tests(user: dict = Depends(_require_partner)):
    rows = await db.tests.find({"teacher_id": str(user.get("partner_id", ""))}, {"_id": 0}).sort("created_at", -1).to_list(500)
    return {"tests": [jsonable_encoder(row) for row in rows]}


@app.post("/api/partner/tests/generate")
async def partner_generate_test_draft(body: dict, user: dict = Depends(_require_partner)):
    from routers.admin import TestGenerationRequest, _generate_test_draft
    try:
        request_body = TestGenerationRequest(**body)
        draft = await _generate_test_draft(request_body)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(422, "Invalid partner test generation request") from exc
    return jsonable_encoder(draft.model_dump())


@app.post("/api/partner/tests")
async def partner_publish_test(body: dict, user: dict = Depends(_require_partner)):
    from routers.admin import BulkTestImport, _store_imported_test
    try:
        payload = BulkTestImport(**body)
    except Exception as exc:
        raise HTTPException(422, "Invalid test or question data") from exc
    if not payload.questions: raise HTTPException(422, "Add at least one question before publishing")
    partner_id = str(user.get("partner_id", ""))
    teacher = await db.partner_teachers.find_one({"id": partner_id}) or {}
    creator_name = str(teacher.get("teacher_name") or user.get("name", "Partner"))
    creator_slug = _creator_slug(creator_name, str(teacher.get("channel_url", "")))
    created = await _store_imported_test(payload, str(user["id"]))
    await db.tests.update_one({"id": created.id}, {"$set": {"teacher_id": partner_id, "creator_slug": creator_slug, "content_provenance": "partner_authored"}})
    result = await db.tests.find_one({"id": created.id}, {"_id": 0}) or {**created.model_dump(), "teacher_id": partner_id, "creator_slug": creator_slug}
    return jsonable_encoder(result)


@app.put("/api/partner/tests/{test_id}")
async def partner_update_test(test_id: str, body: dict, user: dict = Depends(_require_partner)):
    existing = await db.tests.find_one({"id": test_id, "teacher_id": str(user.get("partner_id", ""))}, {"_id": 0})
    if not existing: raise HTTPException(404, "Partner test not found")
    allowed = {"title", "description", "exam_category", "difficulty", "duration_mins", "marks_per_q", "negative", "exam_preset", "exam_template", "timer_mode", "sectional_timer_enabled", "sectional_lock", "sectional_switching_allowed", "sections", "section_durations", "allow_pause_test", "allow_early_submit", "cbt_enabled"}
    if set(body) - allowed: raise HTTPException(422, "Unsupported partner test fields")
    try:
        from models.content import TestSeries
        merged = TestSeries(**{**existing, **body}).model_dump()
    except Exception as exc:
        raise HTTPException(422, "Partner test rules are invalid") from exc
    await db.tests.update_one({"id": test_id, "teacher_id": str(user.get("partner_id", ""))}, {"$set": merged})
    return jsonable_encoder(merged)
