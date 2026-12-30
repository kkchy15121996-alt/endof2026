"""PYQ practice arena + AI Examiner (topic-to-MCQ generation)."""

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from lib.ai import generate_question
from lib.activity import record_activity
from lib.auth import add_xp, current_user, require_user, touch_activity
from lib.db import db
from lib.i18n import translate_docs
from models.content import (
    AttemptCreate,
    AttemptResult,
    ExaminerRequest,
    Option,
    Question,
    QuestionPublic,
)

router = APIRouter()


class QuestionReportRequest(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


@router.get("/questions", response_model=list[QuestionPublic])
async def list_questions(
    kind: str = "pyq",
    subject: str | None = None,
    year: int | None = None,
    difficulty: str | None = None,
    limit: int = Query(default=20, le=100),
    skip: int = 0,
):
    query: dict = {"kind": kind}
    if subject:
        query["subject"] = subject
    if year:
        query["year"] = year
    if difficulty:
        query["difficulty"] = difficulty
    docs = await db.questions.find(query).sort("year", -1).skip(skip).to_list(limit)
    return [QuestionPublic(**d) for d in docs]


@router.get("/questions/next", response_model=QuestionPublic)
async def next_question(
    subject: str | None = None,
    topic: str | None = None,
    year: int | None = None,
    difficulty: str | None = None,
    lang: str | None = None,
    user: dict | None = Depends(current_user),
):
    """Serve one unseen question, freshest PYQ first; seen questions only recycle after exhaustion."""
    query: dict = {"kind": "pyq"}
    if subject:
        query["subject"] = subject
    if topic:
        query["$or"] = [{"topic": topic}, {"topic_tag": topic}, {"chapter": topic}]
    if year:
        query["year"] = year
    if difficulty:
        query["difficulty"] = difficulty

    if user:
        attempted = await db.attempts.find({"user_id": user["id"]}, {"question_id": 1}).to_list(2000)
        seen = [a["question_id"] for a in attempted]
        query["id"] = {"$nin": seen}
        docs = await db.questions.find(query).sort("year", -1).to_list(1000)
        if not docs:  # exhausted this filter — recycle any question under it
            query.pop("id")
            docs = await db.questions.find(query).sort("year", -1).to_list(1000)
    else:
        docs = await db.questions.find(query).sort("year", -1).to_list(1000)
    if not docs:
        raise HTTPException(status_code=404, detail="no questions match this filter")
    first = docs[0]
    await translate_docs([first], ["question_text", "options", "topic"], lang)
    return QuestionPublic(**first)


@router.post("/questions/{question_id}/attempt", response_model=AttemptResult)
async def attempt_question(question_id: str, input: AttemptCreate, lang: str | None = None, user: dict = Depends(require_user)):
    question = await db.questions.find_one({"id": question_id})
    if not question:
        raise HTTPException(status_code=404, detail="question not found")
    selected = input.selected.strip().upper()
    if selected not in {opt["key"] for opt in question["options"]}:
        raise HTTPException(status_code=422, detail=f"selected must be one of {[o['key'] for o in question['options']]}")

    correct = selected == question["answer_key"]
    await db.attempts.insert_one(
        {
            "id": str(uuid.uuid4()),
            "user_id": user["id"],
            "question_id": question_id,
            "selected": selected,
            "is_correct": correct,
            "created_at": datetime.now(timezone.utc),
        }
    )
    await record_activity(user["id"], "question_attempted", f"/pyq-practice/{question_id}", {"is_correct": correct})
    user = await touch_activity(user)
    xp = 5 if correct else 1
    await add_xp(user, xp)

    # Community distribution: % of all attempts per option key.
    counts: dict[str, int] = {opt["key"]: 0 for opt in question["options"]}
    total = 0
    async for a in db.attempts.find({"question_id": question_id}):
        sel = a.get("selected")
        if sel in counts:
            counts[sel] += 1
            total += 1
    community = {k: round(v * 100 / total) if total else 0 for k, v in counts.items()}

    await translate_docs([question], ["explanation", "trap_note"], lang)
    return AttemptResult(
        correct=correct,
        answer_key=question["answer_key"],
        explanation=question["explanation"],
        source=question.get("source"),
        trap_note=question.get("trap_note"),
        community=community,
        xp_gained=xp,
        streak_count=user.get("streak_count", 0),
    )


@router.post("/questions/{question_id}/report")
async def report_question(question_id: str, body: QuestionReportRequest, user: dict = Depends(require_user)):
    if not await db.questions.find_one({"id": question_id}, {"id": 1}):
        raise HTTPException(status_code=404, detail="question not found")
    await db.question_reports.insert_one({
        "id": str(uuid.uuid4()),
        "question_id": question_id,
        "user_id": user["id"],
        "reason": body.reason.strip(),
        "created_at": datetime.now(timezone.utc),
        "status": "open",
    })
    return {"ok": True}


# --- AI Examiner ---

@router.post("/examiner/generate", response_model=Question)
async def examiner_generate(input: ExaminerRequest, user: dict = Depends(require_user)):
    if not input.topic.strip():
        raise HTTPException(status_code=422, detail="topic is required")
    try:
        raw = await generate_question(input.topic.strip(), input.style)
    except Exception as exc:  # provider/budget errors surface as a clean 502
        raise HTTPException(status_code=502, detail=f"examiner AI unavailable: {exc}") from exc

    options = [
        Option(key=o["key"].upper(), text=o["text"])
        for o in raw.get("options", [])
        if o.get("key") and o.get("text")
    ][:4]
    if len(options) != 4:
        raise HTTPException(status_code=502, detail="examiner AI returned a malformed question")
    answer_key = (raw.get("answer_key") or "").upper()
    if answer_key not in {o.key for o in options}:
        raise HTTPException(status_code=502, detail="examiner AI returned an invalid answer key")

    doc = {
        "id": str(uuid.uuid4()),
        "kind": "ai",
        "year": None,
        "exam": "AI Examiner",
        "subject": raw.get("subject", "Polity"),
        "topic": input.topic.strip()[:120],
        "question_text": raw["question_text"],
        "options": [o.model_dump() for o in options],
        "answer_key": answer_key,
        "explanation": raw.get("explanation", ""),
        "source": "Generated by AI Examiner",
        "trap_note": raw.get("trap_note"),
        "difficulty": raw.get("difficulty", "medium"),
        "ca_id": None,
        "created_by": user["id"],
        "created_at": __import__("datetime").datetime.now(__import__("datetime").timezone.utc),
    }
    await db.questions.insert_one(doc)
    await record_activity(user["id"], "ai_examiner_used", "/ai-examiner", {"topic": doc["topic"]})
    return Question(**doc)


@router.get("/examiner/my-questions", response_model=list[Question])
async def my_generated(user: dict = Depends(require_user)):
    docs = await db.questions.find({"created_by": user["id"]}).sort("created_at", -1).to_list(20)
    return [Question(**d) for d in docs]


# --- One-tap weak-topic revision test ---

@router.post("/revision/start")
async def start_revision(size: int = 10, user: dict = Depends(require_user)):
    """Build a personal test from the student's weakest subjects: wrong answers first, then unseen."""
    from models.content import TestSeries
    attempts = await db.attempts.find({"user_id": user["id"]}).to_list(5000)
    if not attempts:
        raise HTTPException(422, "attempt a few PYQs first so we can find your weak topics")
    qmap = {q["id"]: q async for q in db.questions.find({"id": {"$in": list({a["question_id"] for a in attempts})}}, {"id": 1, "subject": 1, "topic": 1})}
    stat: dict[str, list[int]] = {}
    wrong_ids: list[str] = []
    for a in sorted(attempts, key=lambda x: x["created_at"], reverse=True):
        q = qmap.get(a["question_id"])
        if not q:
            continue
        s_ = stat.setdefault(q["subject"], [0, 0])
        s_[0] += 1
        s_[1] += 1 if a["is_correct"] else 0
        if not a["is_correct"] and a["question_id"] not in wrong_ids:
            wrong_ids.append(a["question_id"])
    weak = [k for k, v in sorted(stat.items(), key=lambda kv: kv[1][1] / kv[1][0])][:3]
    seen = {a["question_id"] for a in attempts}
    picked = wrong_ids[:size]
    if len(picked) < size:
        fresh = await db.questions.find({"subject": {"$in": weak}, "id": {"$nin": list(seen) + picked}, "kind": {"$in": ["pyq", "ca"]}}, {"id": 1}).to_list(size)
        picked += [q["id"] for q in fresh][: size - len(picked)]
    if len(picked) < size:
        more = await db.questions.find({"subject": {"$in": weak}, "id": {"$nin": picked}, "kind": {"$in": ["pyq", "ca"]}}, {"id": 1}).to_list(size)
        picked += [q["id"] for q in more][: size - len(picked)]
    if not picked:
        raise HTTPException(422, "no revision questions available yet")
    test = TestSeries(
        title=f"Revision: {', '.join(weak)}", description="Auto-built from your weakest topics — previously missed questions first.",
        subject=weak[0] if weak else "Mixed", kind="revision", duration_mins=max(5, round(len(picked) * 1.2)),
        question_ids=picked, owner_id=user["id"],
    )
    await db.tests.insert_one(test.model_dump())
    return {"test_id": test.id, "question_count": len(picked), "subjects": weak}
