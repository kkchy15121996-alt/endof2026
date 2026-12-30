"""Current affairs newsroom: section / GS / priority / date filters, Hindi mode, linked MCQs."""

from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException, Request

from lib.auth import add_xp, current_user, require_user, touch_activity, utcnow
from lib.activity import record_activity
from lib.dates import today_iso
from lib.db import db
from lib.tenant import content_scope
from lib.i18n import translate_docs
from models.content import CurrentAffairDetail, CurrentAffairOut, QuestionPublic, SectionCount

router = APIRouter(prefix="/current-affairs")

SECTIONS = ["National", "International", "Economy", "Polity & Governance", "Environment", "Science & Tech", "Sports & Awards", "Editorial"]
Q_FIELDS = ["question_text", "options", "topic"]


@router.get("", response_model=list[CurrentAffairOut])
async def list_affairs(
    request: Request,
    priority: str | None = None, section: str | None = None, gs: str | None = None,
    days: int | None = None, q: str | None = None, lang: str | None = None, limit: int = 60,
    user: dict | None = Depends(current_user),
):
    query: dict = {}
    if priority:
        query["priority"] = priority
    if section:
        query["section"] = section
    if gs:
        query["gs_tags"] = gs
    if days is not None:
        query["date"] = {"$gte": (date.fromisoformat(today_iso()) - timedelta(days=days)).isoformat()}
    if q:
        query["$or"] = [{"title": {"$regex": q, "$options": "i"}}, {"summary": {"$regex": q, "$options": "i"}}]
    scope = await content_scope(request.headers.get("origin") or request.headers.get("x-tenant-host") or request.headers.get("host"))
    if scope: query = {"$and": [query, scope]}
    docs = await db.current_affairs.find(query, {"_id": 0}).sort("date", -1).to_list(limit)
    read_ids: set[str] = set()
    if user:
        read_ids = {r["ca_id"] async for r in db.ca_reads.find({"user_id": user["id"]})}
    await translate_docs(docs, ["title", "summary"], lang)
    return [CurrentAffairOut(**{**d, "read": d["id"] in read_ids}) for d in docs]


@router.get("/sections", response_model=list[SectionCount])
async def sections():
    counts = {r["_id"]: r["n"] async for r in db.current_affairs.aggregate([{"$group": {"_id": "$section", "n": {"$sum": 1}}}])}
    return [SectionCount(section=s, count=counts.get(s, 0)) for s in SECTIONS]


@router.get("/{ca_id}", response_model=CurrentAffairDetail)
async def get_affair(ca_id: str, request: Request, lang: str | None = None, user: dict | None = Depends(current_user)):
    scope = await content_scope(request.headers.get("origin") or request.headers.get("x-tenant-host") or request.headers.get("host"))
    query = {"id": ca_id} if not scope else {"$and": [{"id": ca_id}, scope]}
    doc = await db.current_affairs.find_one(query, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="current affair not found")
    read = False
    if user:
        read = await db.ca_reads.find_one({"user_id": user["id"], "ca_id": ca_id}) is not None
    questions = await db.questions.find({"ca_id": ca_id}, {"_id": 0}).sort("created_at", 1).to_list(10)
    await translate_docs([doc], ["title", "summary", "body", "key_points"], lang)
    await translate_docs(questions, Q_FIELDS, lang)
    return CurrentAffairDetail(
        affair=CurrentAffairOut(**{**doc, "read": read}),
        questions=[QuestionPublic(**q) for q in questions],
    )


@router.post("/{ca_id}/read")
async def mark_read(ca_id: str, user: dict = Depends(require_user)):
    affair = await db.current_affairs.find_one({"id": ca_id})
    if not affair:
        raise HTTPException(status_code=404, detail="current affair not found")
    # Atomic upsert: concurrent duplicate requests can't race into a duplicate-key error.
    res = await db.ca_reads.update_one(
        {"user_id": user["id"], "ca_id": ca_id},
        {"$setOnInsert": {"user_id": user["id"], "ca_id": ca_id, "read_at": utcnow()}},
        upsert=True,
    )
    if res.upserted_id is not None:
        user = await touch_activity(user)
        await add_xp(user, 2)
        await record_activity(user["id"], "news_read", f"/current-affairs/{ca_id}", {"title": affair.get("title", "")})
    return {"ok": True, "read": True}
