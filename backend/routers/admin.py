"""Admin control panel API — every route requires the admin role (ADMIN_EMAILS)."""

import asyncio
import io
import uuid
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel, Field, ValidationError, model_validator
from starlette.concurrency import run_in_threadpool

from lib.ai import extract_questions_from_file, extract_questions_from_text, generate_test_questions
from lib.auth import require_admin
from lib.dates import today_iso
from lib.db import db
from lib.notify import notify_followers
from lib.site_config import load_site_settings, save_site_settings
from models.content import (
    AdminOverview,
    Bucket,
    CurrentAffair,
    MainsQuestion,
    Material,
    MediaFile,
    Option,
    PdfDraft,
    PdfDraftQuestion,
    PdfSaveRequest,
    Question,
    SiteSettings,
    TestSeries,
    TrendPoint,
    Board,
    BoardPost,
    Course,
    LiveUpdate,
)
from models.store import Product
from storage import APP_NAME, MIME_TYPES, put_object

router = APIRouter(prefix="/admin", dependencies=[Depends(require_admin)])

# Collections the panel edits, each validated by its Pydantic model on every write.
COLLECTIONS: dict[str, type[BaseModel]] = {
    "current_affairs": CurrentAffair,
    "questions": Question,
    "tests": TestSeries,
    "mains_questions": MainsQuestion,
    "materials": Material,
    "boards": Board,
    "board_posts": BoardPost,
    "courses": Course,
    "products": Product,
}
SORT = {"current_affairs": "date", "mains_questions": "date"}
MAX_UPLOAD = 50 * 1024 * 1024


class BulkTestQuestion(BaseModel):
    question_text: str = Field(min_length=1)
    statements: list[str] = []
    options: list[Option] = Field(min_length=4, max_length=4)
    answer_key: str
    explanation: str = Field(min_length=12)
    heavy_explanation: str | None = None
    trap_note: str | None = None
    trap_analysis: str | None = None
    subject: str | None = None
    topic: str | None = None
    topic_tag: str | None = None
    difficulty: str = "medium"
    year: int | None = None
    exam: str | None = None
    source: str | None = None
    pyq_source: str | None = None
    source_url: str | None = None
    kind: str = "pyq"

    @model_validator(mode="before")
    @classmethod
    def populate_import_aliases(cls, value: object) -> object:
        if not isinstance(value, dict):
            return value
        data = value.copy()
        data["explanation"] = data.get("explanation") or data.get("heavy_explanation")
        data["heavy_explanation"] = data.get("heavy_explanation") or data.get("explanation")
        data["trap_note"] = data.get("trap_note") or data.get("trap_analysis")
        data["trap_analysis"] = data.get("trap_analysis") or data.get("trap_note")
        data["topic"] = data.get("topic") or data.get("topic_tag")
        data["topic_tag"] = data.get("topic_tag") or data.get("topic")
        data["source"] = data.get("source") or data.get("pyq_source")
        data["pyq_source"] = data.get("pyq_source") or data.get("source")
        return data


class BulkTestImport(BaseModel):
    title: str = Field(min_length=2, max_length=160)
    description: str = ""
    subject: str = "Mixed"
    exam_category: str = "UPSC CSE (IAS/IPS)"
    kind: str = "sectional"
    difficulty: str = "medium"
    duration_mins: int = Field(default=30, ge=0, le=600)
    marks_per_q: float = Field(default=2.0, ge=0, le=100)
    negative: float = Field(default=0.66, ge=0, le=100)
    coverage_year_start: int | None = Field(default=None, ge=2011, le=2025)
    coverage_year_end: int | None = Field(default=None, ge=2011, le=2025)
    exam_preset: str = "custom"
    exam_template: str = "NTA_JEE_NEET"
    timer_mode: str = "overall"
    sectional_timer_enabled: bool = False
    sectional_lock: bool = False
    sectional_switching_allowed: bool = True
    sections: list[str] = Field(default_factory=lambda: ["PART-A", "PART-B", "PART-C", "PART-D"])
    section_durations: dict[str, int] = Field(default_factory=dict)
    allow_pause_test: bool = True
    questions: list[BulkTestQuestion] = Field(min_length=1, max_length=100)


class TestGenerationRequest(BaseModel):
    topic: str = Field(min_length=3, max_length=160)
    title: str = Field(min_length=2, max_length=160)
    exam_category: str = "UPSC CSE (IAS/IPS)"
    subject: str = "Mixed"
    difficulty: str = "medium"
    question_count: int = Field(default=25, ge=25, le=100)
    duration_mins: int = Field(default=30, ge=0, le=600)
    marks_per_q: float = Field(default=2.0, ge=0, le=100)
    negative: float = Field(default=0.66, ge=0, le=100)
    year_from: int = Field(default=2011, ge=2011, le=2025)
    year_to: int = Field(default=2025, ge=2011, le=2025)
    exam_preset: str = "custom"
    exam_template: str = "NTA_JEE_NEET"
    timer_mode: str = "overall"
    sectional_timer_enabled: bool = False
    sectional_lock: bool = False
    sectional_switching_allowed: bool = True
    sections: list[str] = Field(default_factory=lambda: ["PART-A", "PART-B", "PART-C", "PART-D"])
    section_durations: dict[str, int] = Field(default_factory=dict)
    allow_pause_test: bool = True

    @model_validator(mode="after")
    def validate_year_range(self) -> "TestGenerationRequest":
        if self.year_from > self.year_to:
            raise ValueError("year_from must be less than or equal to year_to")
        return self


def _model(name: str) -> type[BaseModel]:
    if name not in COLLECTIONS:
        raise HTTPException(404, "unknown collection")
    return COLLECTIONS[name]


def _validate(model: type[BaseModel], body: dict) -> dict:
    try:
        return model(**body).model_dump()
    except ValidationError as exc:
        raise HTTPException(422, exc.errors(include_url=False, include_context=False)) from exc


@router.get("/content/{name}")
async def list_content(name: str, q: str | None = None, limit: int = 500):
    model = _model(name)
    query = {"$or": [{"title": {"$regex": q, "$options": "i"}}, {"question_text": {"$regex": q, "$options": "i"}}]} if q else {}
    docs = await db[name].find(query, {"_id": 0}).sort(SORT.get(name, "created_at"), -1).to_list(limit)
    out = []
    for d in docs:
        try:
            out.append(model(**d).model_dump(mode="json"))
        except ValidationError:
            continue
    return out


@router.post("/content/{name}")
async def create_content(name: str, body: dict):
    doc = _validate(_model(name), {k: v for k, v in body.items() if k not in ("_id", "id", "created_at")})
    await db[name].insert_one(doc.copy())
    if name == "board_posts":  # email students following this exam (background; never blocks the save)
        asyncio.create_task(notify_followers(doc))
    return doc


@router.put("/content/{name}/{item_id}")
async def update_content(name: str, item_id: str, body: dict):
    existing = await db[name].find_one({"id": item_id}, {"_id": 0})
    if not existing:
        raise HTTPException(404, "item not found")
    merged = {**existing, **{k: v for k, v in body.items() if k not in ("_id", "id", "created_at")}}
    doc = _validate(_model(name), merged)
    await db[name].replace_one({"id": item_id}, doc)
    return doc


@router.delete("/content/{name}/{item_id}")
async def delete_content(name: str, item_id: str):
    _model(name)
    # Explicit admin action, narrowly filtered by id.
    res = await db[name].delete_one({"id": item_id})
    if res.deleted_count == 0:
        raise HTTPException(404, "item not found")
    if name == "tests":
        await db.test_attempts.update_many({"test_id": item_id}, {"$set": {"test_deleted": True}})
    return {"ok": True}


# --- Site settings ---

@router.put("/site", response_model=SiteSettings)
async def update_site(body: SiteSettings):
    return await save_site_settings(body)


@router.get("/site-config", response_model=SiteSettings)
async def get_site_config():
    from routers.site import DEFAULT_SITE
    return await load_site_settings(DEFAULT_SITE)


@router.put("/site-config", response_model=SiteSettings)
async def update_site_config(body: SiteSettings):
    return await save_site_settings(body)


@router.get("/auth-config")
async def get_auth_config():
    from auth_providers import get_auth_config as load
    config = await load(db)
    return {
        "email_password": bool(config.get("email_password", True)),
        "welcome_email": bool(config.get("welcome_email", True)),
        "welcome_whatsapp": bool(config.get("welcome_whatsapp", False)),
    }


@router.post("/auth-config")
async def update_auth_config(body: dict):
    allowed = {"email_password", "welcome_email", "welcome_whatsapp"}
    if set(body) - allowed or any(not isinstance(value, bool) for value in body.values()):
        raise HTTPException(422, "auth preferences must contain only boolean email_password, welcome_email, or welcome_whatsapp values")
    from auth_providers import save_auth_config
    await save_auth_config(db, body)
    from auth_providers import get_auth_config as load
    config = await load(db)
    return {
        "email_password": bool(config.get("email_password", True)),
        "welcome_email": bool(config.get("welcome_email", True)),
        "welcome_whatsapp": bool(config.get("welcome_whatsapp", False)),
    }


# --- Media upload (images, video, audio, pdf) ---

@router.post("/media/upload", response_model=MediaFile)
async def upload_media(file: UploadFile = File(...), admin: dict = Depends(require_admin)):
    data = await file.read()
    if len(data) > MAX_UPLOAD:
        raise HTTPException(413, "File is too large (50 MB max) — paste a YouTube link for long videos")
    ext = file.filename.rsplit(".", 1)[-1].lower() if "." in (file.filename or "") else ""
    if ext not in MIME_TYPES:
        raise HTTPException(415, f"Unsupported file type .{ext or '?'}")
    content_type = MIME_TYPES[ext]
    if ext in ("jpg", "jpeg", "png", "webp"):
        data = await run_in_threadpool(_optimize_image, data, ext)
    path = f"{APP_NAME}/uploads/{admin['id']}/{uuid.uuid4()}.{ext}"
    try:
        result = await run_in_threadpool(put_object, path, data, content_type)
    except Exception as exc:
        raise HTTPException(502, f"storage upload failed: {exc}") from exc
    record = {
        "id": str(uuid.uuid4()), "owner_id": admin["id"], "storage_path": result["path"],
        "url": f"/api/files/{result['path']}", "original_filename": file.filename or "file",
        "content_type": content_type, "size": result.get("size", len(data)), "is_deleted": False,
        "created_at": datetime.now(timezone.utc),
    }
    await db.media.insert_one(record.copy())
    return MediaFile(**record)


def _optimize_image(data: bytes, ext: str) -> bytes:
    """Downscale to ≤1920px and recompress; returns the original bytes if Pillow can't read it or it grows."""
    try:
        from PIL import Image
        img = Image.open(io.BytesIO(data))
        img.thumbnail((1920, 1920))
        out = io.BytesIO()
        fmt = {"jpg": "JPEG", "jpeg": "JPEG", "png": "PNG", "webp": "WEBP"}[ext]
        if fmt == "JPEG" and img.mode not in ("RGB", "L"):
            img = img.convert("RGB")
        img.save(out, format=fmt, optimize=True, **({"quality": 82} if fmt != "PNG" else {}))
        return out.getvalue() if out.tell() < len(data) else data
    except Exception:
        return data


@router.get("/media", response_model=list[MediaFile])
async def list_media():
    docs = await db.media.find({"is_deleted": False}).sort("created_at", -1).to_list(500)
    return [MediaFile(**d) for d in docs]


@router.delete("/media/{media_id}")
async def delete_media(media_id: str):
    await db.media.update_one({"id": media_id}, {"$set": {"is_deleted": True}})  # soft delete
    return {"ok": True}


# --- PDF → test converter ---

def _pdf_text(data: bytes) -> tuple[str, int]:
    from pypdf import PdfReader
    reader = PdfReader(io.BytesIO(data))
    return "\n".join((p.extract_text() or "") for p in reader.pages), len(reader.pages)


@router.post("/pdf-import", response_model=PdfDraft)
async def pdf_import(file: UploadFile = File(...)):
    """Text PDFs → fast text extraction; scanned PDFs and photos (jpg/png/webp) → Gemini OCR."""
    import os as _os
    import tempfile
    data = await file.read()
    name = (file.filename or "upload").lower()
    ext = name.rsplit(".", 1)[-1] if "." in name else ""
    if ext not in ("pdf", "jpg", "jpeg", "png", "webp"):
        raise HTTPException(415, "upload a PDF or a photo (jpg / png / webp) of the question paper")
    if len(data) > 20 * 1024 * 1024:
        raise HTTPException(413, "file too large (20 MB max)")
    text, pages = "", 1
    if ext == "pdf":
        try:
            text, pages = await run_in_threadpool(_pdf_text, data)
        except Exception as exc:
            raise HTTPException(422, f"could not read this PDF: {exc}") from exc
    try:
        if len(text.strip()) >= 200:
            raw = await extract_questions_from_text(text[:24000])
        else:  # scanned PDF or photo — OCR with Gemini
            with tempfile.NamedTemporaryFile(suffix=f".{ext}", delete=False) as tmp:
                tmp.write(data)
                tmp_path = tmp.name
            try:
                raw = await extract_questions_from_file(tmp_path, MIME_TYPES[ext])
            finally:
                _os.unlink(tmp_path)
    except Exception as exc:
        raise HTTPException(502, f"AI extraction failed: {exc}") from exc
    questions: list[PdfDraftQuestion] = []
    for item in raw:
        try:
            opts = [Option(key=o["key"].upper(), text=o["text"]) for o in item.get("options", [])][:4]
            if len(opts) == 4 and str(item.get("answer_key", "")).upper() in {o.key for o in opts}:
                questions.append(PdfDraftQuestion(**{**item, "options": opts, "answer_key": item["answer_key"].upper()}))
        except (KeyError, TypeError, ValidationError, AttributeError):
            continue
    if not questions:
        raise HTTPException(422, "no MCQs could be extracted from this PDF")
    return PdfDraft(filename=file.filename or "upload.pdf", pages=pages, questions=questions)


@router.post("/pdf-import/save", response_model=TestSeries)
async def pdf_save(body: PdfSaveRequest, admin: dict = Depends(require_admin)):
    if not body.questions:
        raise HTTPException(422, "no questions to save")
    qids = []
    for dq in body.questions:
        q = Question(kind="pyq", exam=body.title[:60], source=f"Imported PDF: {body.title}", created_by=admin["id"], **dq.model_dump())
        await db.questions.insert_one(q.model_dump())
        qids.append(q.id)
    test = TestSeries(
        title=body.title, description=body.description or f"{len(qids)} questions imported from PDF",
        subject=body.subject, kind=body.kind, duration_mins=body.duration_mins,
        exam_category=body.exam_category, difficulty=body.difficulty,
        marks_per_q=body.marks_per_q, negative=body.negative, question_ids=qids,
    )
    await db.tests.insert_one(test.model_dump())
    return test


async def _store_imported_test(body: BulkTestImport, admin_id: str) -> TestSeries:
    question_docs = []
    for item in body.questions:
        options = [option.model_dump() for option in item.options]
        keys = {option["key"].upper() for option in options}
        answer_key = item.answer_key.strip().upper()
        if len(keys) != 4 or keys != {"A", "B", "C", "D"} or answer_key not in keys:
            raise HTTPException(422, "Each question needs four A-D options and a matching answer_key")
        if body.kind == "pyq" and not item.pyq_source:
            raise HTTPException(
                422,
                "Official PYQ imports require pyq_source for every question; import only content you are authorized to use",
            )
        question_data = item.model_dump(exclude={"answer_key"})
        question_data["options"] = item.options
        question_data["subject"] = item.subject or body.subject
        question = Question(**question_data, answer_key=answer_key, created_by=admin_id)
        question_docs.append(question)

    await db.questions.insert_many([question.model_dump() for question in question_docs])
    test = TestSeries(
        title=body.title,
        description=body.description or f"{len(question_docs)} questions",
        subject=body.subject,
        subjects=sorted({question.subject for question in question_docs}),
        exam_category=body.exam_category,
        difficulty=body.difficulty,
        kind=body.kind,
        duration_mins=body.duration_mins,
        marks_per_q=body.marks_per_q,
        negative=body.negative,
        exam_preset=body.exam_preset,
        exam_template=body.exam_template,
        timer_mode=body.timer_mode,
        sectional_timer_enabled=body.sectional_timer_enabled,
        sectional_lock=body.sectional_lock,
        sectional_switching_allowed=body.sectional_switching_allowed,
        sections=body.sections,
        section_durations=body.section_durations,
        allow_pause_test=body.allow_pause_test,
        marks_correct=body.marks_per_q,
        marks_wrong=body.negative,
        coverage_year_start=body.coverage_year_start,
        coverage_year_end=body.coverage_year_end,
        content_provenance="authorized_import" if body.kind == "pyq" else "original_practice",
        question_ids=[question.id for question in question_docs],
    )
    await db.tests.insert_one(test.model_dump())
    return test


@router.post("/tests/bulk-import", response_model=TestSeries)
async def bulk_import_test(body: BulkTestImport, admin: dict = Depends(require_admin)):
    return await _store_imported_test(body, admin["id"])


@router.post("/tests/generate", response_model=BulkTestImport)
async def generate_test(body: TestGenerationRequest):
    return await _generate_test_draft(body)


@router.post("/tests/generate-and-publish", response_model=TestSeries)
async def generate_and_publish_test(body: TestGenerationRequest, admin: dict = Depends(require_admin)):
    draft = await _generate_test_draft(body)
    return await _store_imported_test(draft, admin["id"])


async def _generate_test_draft(body: TestGenerationRequest) -> BulkTestImport:
    try:
        raw_questions = await generate_test_questions(
            topic=(
                f"{body.topic.strip()}; curriculum review window {body.year_from}-{body.year_to}. "
                "Use the years only as broad topic coverage context; never claim an item appeared in a specific year or shift."
            ),
            exam_category=body.exam_category,
            subject=body.subject,
            difficulty=body.difficulty,
            count=body.question_count,
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"AI test generation failed: {exc}") from exc
    if len(raw_questions) != body.question_count:
        raise HTTPException(status_code=502, detail="AI returned an incomplete test; no content was published")

    source = "Original AI-generated PYQ-style practice; not an official past-paper question. No year/shift attribution."
    try:
        questions = [
            BulkTestQuestion(
                **{
                    **raw,
                    "statements": raw.get("statements") if isinstance(raw.get("statements"), list) else [],
                    "kind": "ai",
                    "exam": f"{body.exam_category} original practice",
                    "source": source,
                    "pyq_source": source,
                    "subject": raw.get("subject") or body.subject,
                    "topic": raw.get("topic") or body.topic,
                    "topic_tag": raw.get("topic_tag") or raw.get("topic") or body.topic,
                    "difficulty": raw.get("difficulty") or body.difficulty,
                    "year": None,
                    "explanation": raw.get("explanation") or raw.get("heavy_explanation") or "",
                    "heavy_explanation": raw.get("heavy_explanation") or raw.get("explanation") or "",
                    "trap_note": raw.get("trap_note") or raw.get("trap_analysis") or "",
                    "trap_analysis": raw.get("trap_analysis") or raw.get("trap_note") or "",
                }
            )
            for raw in raw_questions
        ]
    except (ValidationError, TypeError) as exc:
        raise HTTPException(status_code=502, detail="AI returned malformed questions; no content was published") from exc

    payload = BulkTestImport(
        title=body.title,
        description=(
            f"Original AI-generated PYQ-style practice on {body.topic}, with broad syllabus coverage "
            f"for {body.year_from}-{body.year_to}. These are not official past-paper questions and "
            "have no official year/shift attribution."
        ),
        subject=body.subject,
        exam_category=body.exam_category,
        kind="sectional",
        difficulty=body.difficulty,
        duration_mins=body.duration_mins,
        marks_per_q=body.marks_per_q,
        negative=body.negative,
        exam_preset=body.exam_preset,
        exam_template=body.exam_template,
        timer_mode=body.timer_mode,
        sectional_timer_enabled=body.sectional_timer_enabled,
        sectional_lock=body.sectional_lock,
        sectional_switching_allowed=body.sectional_switching_allowed,
        sections=body.sections,
        section_durations=body.section_durations,
        allow_pause_test=body.allow_pause_test,
        marks_correct=body.marks_per_q,
        marks_wrong=body.negative,
        coverage_year_start=body.year_from,
        coverage_year_end=body.year_to,
        questions=questions,
    )
    return payload


# --- Admin analytics ---

@router.get("/overview", response_model=AdminOverview)
async def overview():
    today = date.fromisoformat(today_iso())
    week_ago = datetime.combine(today - timedelta(days=6), datetime.min.time(), tzinfo=timezone.utc)
    users = await db.users.find({"role": {"$nin": ["admin", "manager", "partner"]}}, {"created_at": 1}).to_list(100000)
    signups = []
    for off in range(13, -1, -1):
        d = (today - timedelta(days=off)).isoformat()
        signups.append(TrendPoint(label=d[5:], value=sum(1 for u in users if u.get("created_at") and u["created_at"].date().isoformat() == d)))
    pipeline = [
        {"$group": {"_id": "$question_id", "n": {"$sum": 1}, "c": {"$sum": {"$cond": ["$is_correct", 1, 0]}}}},
        {"$match": {"n": {"$gte": 1}}},
        {"$addFields": {"acc": {"$divide": ["$c", "$n"]}}},
        {"$sort": {"acc": 1, "n": -1}},
        {"$limit": 8},
    ]
    missed = []
    async for row in db.attempts.aggregate(pipeline):
        q = await db.questions.find_one({"id": row["_id"]}, {"question_text": 1})
        if q:
            missed.append(Bucket(label=q["question_text"][:90], attempted=row["n"], correct=row["c"], accuracy=round(row["acc"] * 100)))
    content_counts = {name: await db[name].count_documents({}) for name in COLLECTIONS}
    for label, collection in {
        "reels": "exam_reels", "partner_vendors": "partner_teachers", "saas_tenants": "saas_tenants",
    }.items():
        content_counts[label] = await db[collection].count_documents({})
    return AdminOverview(
        users=len(users),
        new_users_7d=await db.users.count_documents({"role": {"$nin": ["admin", "manager", "partner"]}, "created_at": {"$gte": week_ago}}),
        attempts=await db.attempts.count_documents({}),
        tests_taken=await db.test_attempts.count_documents({}),
        mains_answers=await db.mains_answers.count_documents({}),
        content=content_counts,
        most_missed=missed,
        signups=signups,
    )


# --- AI cover image for a news story ---

@router.post("/current-affairs/{ca_id}/cover")
async def generate_cover(ca_id: str, admin: dict = Depends(require_admin)):
    from lib.ai import generate_cover_image
    ca = await db.current_affairs.find_one({"id": ca_id})
    if not ca:
        raise HTTPException(404, "story not found")
    try:
        data, mime = await generate_cover_image(ca["title"], ca.get("summary", ""), ca.get("section", "National"))
    except Exception as exc:
        raise HTTPException(502, f"image generation failed: {exc}") from exc
    ext = {"image/png": "png", "image/jpeg": "jpg", "image/webp": "webp"}.get(mime, "png")
    path = f"{APP_NAME}/uploads/{admin['id']}/cover-{uuid.uuid4()}.{ext}"
    try:
        result = await run_in_threadpool(put_object, path, data, mime)
    except Exception as exc:
        raise HTTPException(502, f"storage upload failed: {exc}") from exc
    url = f"/api/files/{result['path']}"
    await db.media.insert_one({
        "id": str(uuid.uuid4()), "owner_id": admin["id"], "storage_path": result["path"], "url": url,
        "original_filename": f"ai-cover-{ca_id}.{ext}", "content_type": mime, "size": result.get("size", len(data)),
        "is_deleted": False, "created_at": datetime.now(timezone.utc),
    })
    media = [{"kind": "image", "url": url, "caption": "AI-generated illustration"}] + [m for m in ca.get("media", []) if m.get("caption") != "AI-generated illustration"]
    await db.current_affairs.update_one({"id": ca_id}, {"$set": {"media": media}})
    return {"url": url, "media": media}


@router.post("/news-quiz/regenerate")
async def regenerate_news_quiz():
    from routers.news_quiz import build_quiz
    quiz = await build_quiz(today_iso(), replace=True)
    return {"test_id": quiz["test_id"], "stories": quiz["stories"]}



# --- Live story timeline ---

class UpdateIn(BaseModel):
    text: str
    media_url: str = ""


@router.post("/current-affairs/{ca_id}/updates")
async def post_update(ca_id: str, body: UpdateIn):
    if not body.text.strip():
        raise HTTPException(422, "update text is required")
    upd = LiveUpdate(text=body.text.strip(), media_url=body.media_url).model_dump()
    res = await db.current_affairs.update_one({"id": ca_id}, {"$push": {"updates": {"$each": [upd], "$position": 0}}, "$set": {"is_live": True}})
    if res.matched_count == 0:
        raise HTTPException(404, "story not found")
    return upd


@router.delete("/current-affairs/{ca_id}/updates/{index}")
async def delete_update(ca_id: str, index: int):
    ca = await db.current_affairs.find_one({"id": ca_id}, {"updates": 1})
    if not ca or index >= len(ca.get("updates", [])):
        raise HTTPException(404, "update not found")
    ups = ca["updates"]
    ups.pop(index)
    await db.current_affairs.update_one({"id": ca_id}, {"$set": {"updates": ups}})
    return {"ok": True}


# --- Duplicate a desk (structure + optionally posts) ---

@router.post("/boards/{board_id}/duplicate")
async def duplicate_board(board_id: str, with_posts: bool = False):
    src = await db.boards.find_one({"id": board_id}, {"_id": 0})
    if not src:
        raise HTTPException(404, "board not found")
    n = await db.boards.count_documents({"slug": {"$regex": f"^{src['slug']}"}})
    copy = Board(**{**src, "id": str(uuid.uuid4()), "name": f"{src['name']} (copy)", "slug": f"{src['slug']}-{n + 1}", "created_at": datetime.now(timezone.utc)})
    await db.boards.insert_one(copy.model_dump())
    if with_posts:
        async for p in db.board_posts.find({"board_id": board_id}, {"_id": 0}):
            await db.board_posts.insert_one(BoardPost(**{**p, "id": str(uuid.uuid4()), "board_id": copy.id}).model_dump())
    return copy
