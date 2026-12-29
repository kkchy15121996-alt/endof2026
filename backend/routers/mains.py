"""Mains answer writing + 60-second AI evaluation (7-point rubric, band, upgrade plan)."""

import uuid

from fastapi import APIRouter, Depends, HTTPException

from lib.access import require_ai_quota
from lib.activity import record_activity
from lib.ai import evaluate_mains_answer
from lib.auth import add_xp, require_user, touch_activity, utcnow
from lib.db import db
from models.content import MainsAnswerOut, MainsEvaluation, MainsQuestion, MainsSubmit, RubricItem, UpgradeItem

router = APIRouter(prefix="/mains")

EXPECTED_CRITERIA = [
    "Hook & Intro",
    "Core Thesis & Direct Answer",
    "Institutional & Constitutional Backing",
    "Current Affairs & Case Examples",
    "Structural Flow & Headings",
    "Language & Tone",
    "Forward-looking Conclusion",
]

VALID_BAND_LABELS = {"Needs Foundation", "Approaching Clearing Zone", "Interview Level", "Topper Zone"}


def _normalize(raw: dict) -> MainsEvaluation:
    rubric_raw = raw.get("rubric") if isinstance(raw.get("rubric"), list) else []
    rubric: list[RubricItem] = []
    for i, criterion in enumerate(EXPECTED_CRITERIA):
        item = rubric_raw[i] if i < len(rubric_raw) and isinstance(rubric_raw[i], dict) else {}
        try:
            score = max(0, min(10, int(item.get("score", 5))))
        except (TypeError, ValueError):
            score = 5
        rubric.append(RubricItem(criterion=criterion, score=score, max=10, comment=str(item.get("comment", ""))[:400]))

    try:
        band = max(0.0, min(10.0, float(raw.get("band", 5.0))))
    except (TypeError, ValueError):
        band = 5.0
    band_label = raw.get("band_label") if raw.get("band_label") in VALID_BAND_LABELS else (
        "Needs Foundation" if band < 4 else
        "Approaching Clearing Zone" if band <= 5.5 else
        "Interview Level" if band <= 7 else "Topper Zone"
    )

    findings = [str(f)[:300] for f in raw.get("key_findings", []) if f][:5]
    plan = []
    for p in (raw.get("upgrade_plan") or [])[:4]:
        if isinstance(p, dict) and p.get("title"):
            plan.append(UpgradeItem(
                impact=p.get("impact") if p.get("impact") in ("high", "medium") else "medium",
                title=str(p["title"])[:160],
                detail=str(p.get("detail", ""))[:400],
                example=str(p.get("example", ""))[:300],
            ))
    if not findings:
        findings = ["Evaluation summary unavailable — try again."]
    if not plan:
        plan = [UpgradeItem(impact="medium", title="Re-attempt with more current-affair examples", detail="Add at least one post-2022 policy example tied to the theme.", example="")]
    return MainsEvaluation(
        band=band, band_label=band_label, rubric=rubric,
        key_findings=findings, upgrade_plan=plan, summary=str(raw.get("summary", ""))[:800],
    )


@router.get("/questions", response_model=list[MainsQuestion])
async def list_mains(limit: int = 10, lang: str | None = None):
    from lib.i18n import translate_docs
    docs = await db.mains_questions.find({}, {"_id": 0}).sort("date", -1).to_list(limit)
    await translate_docs(docs, ["question_text", "topic", "directive"], lang)
    return [MainsQuestion(**d) for d in docs]


@router.get("/today", response_model=MainsQuestion)
async def todays_question():
    from lib.dates import today_iso
    doc = await db.mains_questions.find_one({"date": today_iso()})
    if not doc:
        doc = await db.mains_questions.find_one({}, sort=[("date", -1)])
    if not doc:
        raise HTTPException(status_code=404, detail="no mains question available")
    return MainsQuestion(**doc)


@router.get("/my-answers", response_model=list[MainsAnswerOut])
async def my_answers(user: dict = Depends(require_user)):
    docs = await db.mains_answers.find({"user_id": user["id"]}).sort("submitted_at", -1).to_list(20)
    out = []
    for d in docs:
        q = await db.mains_questions.find_one({"id": d["question_id"]})
        if not q:
            continue
        out.append(MainsAnswerOut(
            id=d["id"], question=MainsQuestion(**q), answer_text=d["answer_text"],
            word_count=d["word_count"], submitted_at=d["submitted_at"], evaluation=MainsEvaluation(**d["evaluation"]),
        ))
    return out


@router.post("/questions/{question_id}/submit", response_model=MainsAnswerOut)
async def submit_answer(question_id: str, input: MainsSubmit, user: dict = Depends(require_user)):
    question = await db.mains_questions.find_one({"id": question_id})
    if not question:
        raise HTTPException(status_code=404, detail="mains question not found")
    answer_text = input.answer_text.strip()
    if len(answer_text.split()) < 30:
        raise HTTPException(status_code=422, detail="write at least 30 words before submitting for evaluation")
    word_count = len(answer_text.split())
    await require_ai_quota(user, "mains")

    try:
        raw = await evaluate_mains_answer(question["question_text"], question["marks"], question["word_limit"], answer_text, input.lang)
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"evaluation AI unavailable: {exc}") from exc

    evaluation = _normalize(raw)
    doc = {
        "id": str(uuid.uuid4()),
        "user_id": user["id"],
        "question_id": question_id,
        "answer_text": answer_text,
        "word_count": word_count,
        "submitted_at": utcnow(),
        "evaluation": evaluation.model_dump(),
        "lang": input.lang,
    }
    await db.mains_answers.insert_one(doc)
    await record_activity(user["id"], "mains_answer_evaluated", f"/mains-evaluator/{question_id}", {
        "question_id": question_id, "word_count": word_count, "score": evaluation.band,
    })
    user = await touch_activity(user)
    await add_xp(user, 15)
    return MainsAnswerOut(
        question=MainsQuestion(**question), answer_text=answer_text, word_count=word_count,
        submitted_at=doc["submitted_at"], evaluation=evaluation,
    )
