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
from typing import List, Any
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


class TestAnalyticsSubmit(BaseModel):
    answers: dict[str, str]
    time_taken_seconds: int = Field(default=0, ge=0, le=36000)
    question_time_seconds: dict[str, int] = Field(default_factory=dict)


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

    sections: dict[str, dict[str, Any]] = {}
    chapter_stats: dict[str, dict[str, Any]] = {}
    bubbles: list[dict[str, Any]] = []
    time_traps: list[dict[str, Any]] = []
    silly_mistakes: list[dict[str, Any]] = []
    quadrant: list[dict[str, Any]] = []
    for index, qid in enumerate(test.get("question_ids", []), 1):
        q = qmap.get(qid)
        item = review_by_id.get(qid) or {}
        if not q:
            continue
        status = _status_for_review(item)
        spent = int(question_times.get(qid, 0))
        subject = str(q.get("subject") or "Other")
        section = sections.setdefault(subject, {
            "name": subject, "score": 0.0, "max_score": 0.0, "attempted": 0,
            "total": 0, "correct": 0, "wrong": 0, "time_seconds": 0,
            "allocated_seconds": 0,
        })
        section["total"] += 1
        section["max_score"] += float(test.get("marks_per_q", 2.0))
        section["time_seconds"] += spent
        section["allocated_seconds"] += max_time / max(1, total_questions)
        if status != "skipped":
            section["attempted"] += 1
        if status == "correct":
            section["correct"] += 1
            section["score"] += float(test.get("marks_per_q", 2.0))
        elif status == "wrong":
            section["wrong"] += 1
            section["score"] -= float(test.get("negative", 0.66))
        chapter = str(q.get("chapter") or q.get("topic") or q.get("topic_tag") or "Uncategorized")
        stat = chapter_stats.setdefault(chapter, {
            "name": chapter, "correct": 0, "attempted": 0, "total": 0,
            "question_bubbles": [],
        })
        stat["total"] += 1
        if status != "skipped":
            stat["attempted"] += 1
        if status == "correct":
            stat["correct"] += 1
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

    sectional_summary = []
    for section in sections.values():
        section["score"] = round(section["score"], 2)
        section["max_score"] = round(section["max_score"], 2)
        section["accuracy"] = round(section["correct"] * 100 / max(1, section["attempted"]), 1)
        section["cutoff"] = round(section["max_score"] * 0.52, 2)
        section["time_seconds"] = int(section["time_seconds"])
        section["allocated_seconds"] = int(section["allocated_seconds"])
        sectional_summary.append(section)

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

    real_attempts = await db.test_attempts.find({"test_id": attempt["test_id"]}).to_list(5000)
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
async def submit_test_with_analytics(test_id: str, body: TestAnalyticsSubmit, user: dict = Depends(_require_user)):
    from routers.tests import submit_test
    from models.content import TestSubmit
    old_result = await submit_test(test_id, TestSubmit(answers=body.answers, time_taken_seconds=body.time_taken_seconds), user)
    if body.question_time_seconds:
        await db.test_attempts.update_one(
            {"id": old_result.id, "test_id": test_id, "user_id": user["id"]},
            {"$set": {"question_time_seconds": body.question_time_seconds}},
        )
    attempt = await db.test_attempts.find_one({"id": old_result.id, "test_id": test_id, "user_id": user["id"]})
    analytics = await _build_test_attempt_analytics(attempt or {}, user["id"])
    return {**old_result.model_dump(mode="json"), "analytics": analytics}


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