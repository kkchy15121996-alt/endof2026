import asyncio
import importlib
import inspect
import logging
from contextlib import asynccontextmanager
from fastapi import FastAPI, APIRouter, Depends, Request
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
import os
from pathlib import Path
from pydantic import BaseModel, Field
from typing import List
import uuid
from datetime import datetime, timezone
from urllib.parse import urlparse


logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(name)s - %(levelname)s - %(message)s",
)
logger = logging.getLogger(__name__)

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
from lib.db import client, db, ensure_indexes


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


# Startup runs before the yield, shutdown after it. Add your own setup/teardown here.
@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.startup_tasks = []
    app.state.index_task = _start_background_task(
        app, "database indexes", ensure_indexes()
    )
    await _run_startup_function("routers.notifications", "ensure_defaults")
    await _run_startup_function("lib.auth", "seed_admin")
    await _run_startup_function("lib.orders", "seed_store_samples")
    await _run_startup_function("exam_rules", "ensure_exam_rule_catalog")
    await _run_startup_action(_auto_seed_all)

    async def start_notification_sync():
        from lib.notif import sync_loop

        app.state.sync_task = _start_background_task(
            app, "notification sync", sync_loop()
        )

    await _run_startup_action(start_notification_sync)
    app.state.sarkari_result_sync_task = _start_background_task(
        app, "SarkariResult sync", _sarkari_result_sync_loop()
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

# --- LOCAL_UPLOAD_FIX_START ---
import uuid as _uuid, shutil as _shutil
from pathlib import Path as _Path
from fastapi import UploadFile as _UploadFile, File as _File, Form as _Form, Depends as _Depends
from fastapi.responses import FileResponse as _FileResponse
from lib.auth import require_admin as _require_admin, require_user as _require_user

_UPLOAD_DIR = _Path(__file__).resolve().parent / "uploads"

@app.post("/api/admin/media/upload")
@app.post("/api/admin/upload")
@app.post("/api/upload")
async def _local_upload_handler(file: _UploadFile = _File(...), kind: str = _Form("file"), admin: dict = _Depends(_require_admin)):
    ext = _Path(file.filename or "file.bin").suffix
    fname = f"{_uuid.uuid4().hex}{ext}"
    dest = _UPLOAD_DIR / fname
    dest.parent.mkdir(parents=True, exist_ok=True)
    with dest.open("wb") as buf:
        _shutil.copyfileobj(file.file, buf)
    url = f"/api/files/{fname}"
    record = {
        "id": _uuid.uuid4().hex, "owner_id": admin["id"], "url": url, "storage_path": fname,
        "original_filename": file.filename or fname, "content_type": file.content_type or "application/octet-stream",
        "size": dest.stat().st_size, "is_deleted": False, "created_at": datetime.now(timezone.utc),
    }
    await db.media.insert_one(dict(record))
    return record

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


PUBLIC_SITE_SETTINGS_DEFAULTS = {
    "brand_name": "KapaGlobal",
    "footer_watermark": "KAPAGLOBAL",
    "tagline": "",
    "logo_url": "",
    "support_email": "citcbhiwadi@gmail.com",
    "android_apk_url": "/downloads/kapaglobal.apk",
    "play_store_url": "",
}


def _public_site_settings_response(values: dict, download_count: int = 0) -> dict:
    out = dict(PUBLIC_SITE_SETTINGS_DEFAULTS)
    out.update({key: values[key] for key in PUBLIC_SITE_SETTINGS_DEFAULTS if key in values})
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


@app.get("/api/site-settings")
async def get_public_site_settings():
    from fastapi.responses import JSONResponse
    doc = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "key": 0}) or {}
    return JSONResponse(
        content=_public_site_settings_response(doc, await _apk_download_count()),
        headers={"Cache-Control": "no-store"},
    )


@app.put("/api/admin/site-settings")
async def update_public_site_settings(
    body: PublicSiteSettingsUpdate,
    admin: dict = Depends(_require_site_settings_admin),
):
    updates = body.model_dump(exclude_unset=True)
    if not updates:
        doc = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "key": 0}) or {}
        return _public_site_settings_response(doc, await _apk_download_count())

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
    return _public_site_settings_response(doc, await _apk_download_count())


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

for resource_router in (
    auth_router, content_router, questions_router,
    tests_router, mains_router, mentor_router, dashboard_router,
    site_router, admin_router, news_quiz_router,
    billing_router, webhook_router, alerts_router, notif_public_router, notif_admin_router,
    payments_admin_router, payments_public_router, shipping_admin_router, shipping_public_router,
    store_router, orders_admin_router,
    sarkari_result_router, enterprise_admin_router, invoice_router, track_router,
    eligibility_router, eligibility_admin_router,
):
    api_router.include_router(resource_router)

# Include the router in the main app
app.include_router(api_router)

app.add_middleware(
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
            *os.environ.get("CORS_ORIGINS", "").split(","),
        ]
        if origin.strip() and origin.strip() != "*"
    ],
    allow_origin_regex=r"https://[a-zA-Z0-9-]+\.vercel\.app",
    allow_methods=["*"],
    allow_headers=["*"],
)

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