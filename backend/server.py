import asyncio
from contextlib import asynccontextmanager, suppress
from fastapi import FastAPI, APIRouter
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field
from typing import List
import uuid
from datetime import datetime, timezone


ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
from lib.db import client, db, ensure_indexes


async def _sarkari_sync_loop(db, runner):
    while True:
        await asyncio.sleep(120)
        try:
            await runner(db)
        except Exception:
            pass


# Startup runs before the yield, shutdown after it. Add your own setup/teardown here.
@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.index_task = asyncio.create_task(ensure_indexes())  # background: a big index build must not block boot
    from routers.notifications import ensure_defaults as _defaults
    from lib.notif import sync_loop as _sync
    await _defaults()
    from lib.auth import seed_admin as _seed_admin
    await _seed_admin()  # owner's admin account, created only if missing
    from lib.orders import seed_store_samples as _seed_store
    await _seed_store()  # sample delivery products, once
    from exam_rules import ensure_exam_rule_catalog
    await ensure_exam_rule_catalog()
    app.state.sync_task = asyncio.create_task(_sync())  # exam-notification source sync (every 30 min by default)
    from routers.sarkari_result import start_sync as _start_sarkari_result_sync
    app.state.sarkari_result_sync_task = _start_sarkari_result_sync()
    # --- LIFESPAN_SEEDS_AND_SYNCS ---
    if "_auto_seed_all" in globals():
        await _auto_seed_all()
    if "_g_loop" in globals():
        await _g_loop()
    from sarkari_sync import run_sarkari_sync as _run_sarkari_sync

    await _run_sarkari_sync(db)
    app.state.sarkari_sync_task = asyncio.create_task(_sarkari_sync_loop(db, _run_sarkari_sync))
    yield
    from routers.sarkari_result import stop_sync as _stop_sarkari_result_sync
    await _stop_sarkari_result_sync()
    if getattr(app.state, "sarkari_sync_task", None):
        app.state.sarkari_sync_task.cancel()
    app.state.sync_task.cancel()
    app.state.index_task.cancel()  # stop a build still running before its client closes
    with suppress(asyncio.CancelledError):
        await app.state.index_task
    client.close()


# Create the main app without a prefix
app = FastAPI(lifespan=lifespan)

# --- LOCAL_UPLOAD_FIX_START ---
import uuid as _uuid, shutil as _shutil
from pathlib import Path as _Path
from fastapi import UploadFile as _UploadFile, File as _File, Form as _Form, Depends as _Depends
from fastapi.responses import FileResponse as _FileResponse
from lib.auth import require_admin as _require_admin

_UPLOAD_DIR = _Path(__file__).resolve().parent / "uploads"
_UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

@app.post("/api/admin/media/upload")
@app.post("/api/admin/upload")
@app.post("/api/upload")
async def _local_upload_handler(file: _UploadFile = _File(...), kind: str = _Form("file"), admin: dict = _Depends(_require_admin)):
    ext = _Path(file.filename or "file.bin").suffix
    fname = f"{_uuid.uuid4().hex}{ext}"
    dest = _UPLOAD_DIR / fname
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

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

@app.on_event("startup")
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
        except Exception as e:
            print(f"Seed {mod_name} skipped:", e)

# --- GUARDIAN_SYNC ---
import asyncio as _ga
from guardian_sync import run_guardian_sync as _rgs

@app.api_route("/api/admin/sync-guardian", methods=["GET", "POST"])
async def _sync_g(admin: dict = _Depends(_require_admin)):
    return {"ok": True, "synced": await _rgs(db)}

@app.on_event("startup")
async def _g_loop():
    async def _t():
        while True:
            try:
                await _rgs(db)
            except Exception:
                pass
            await _ga.sleep(900)
    _ga.create_task(_t())

# --- SARKARI_AUTO_SYNC ---
import asyncio as _sa
from sarkari_sync import run_sarkari_sync as _rss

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
    return {"ok": True, "cleaned": len(ids), "synced": await _rss(db)}
