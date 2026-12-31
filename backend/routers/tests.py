"""Reinforcement test series: catalog, paper, timed submission with negative marking."""

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Request
from pymongo.errors import DuplicateKeyError

from lib.access import active_course_ids
from lib.auth import add_xp, current_user, require_user, touch_activity
from lib.activity import record_activity
from lib.db import db
from lib.exam_presets import EXAM_RULE_PRESETS
from lib.tenant import content_scope
from lib.i18n import translate_docs
from models.content import (
    Question,
    QuestionPublic,
    Leaderboard,
    LeaderRow,
    ReviewItem,
    TestAttemptOut,
    TestAnalyticsOut,
    TestAnalyticsSubject,
    TestDetail,
    TestResult,
    TestSeriesOut,
    TestSubjectResult,
    TestSubmit,
)

router = APIRouter(prefix="/tests")


def _resolve_answer_key(selected: str | None, answer_key_map: dict[str, str]) -> str | None:
    if selected is None:
        return None
    return answer_key_map.get(selected, selected)


@router.get("/rule-presets")
async def rule_presets():
    return {"presets": EXAM_RULE_PRESETS}


def _out(doc: dict) -> TestSeriesOut:
    return TestSeriesOut(
        id=doc["id"], title=doc["title"], description=doc.get("description", ""),
        subject=doc["subject"], kind=doc["kind"],
        subjects=doc.get("subjects") or [doc["subject"]],
        exam_category=doc.get("exam_category", "UPSC CSE (IAS/IPS)"),
        difficulty=doc.get("difficulty", "medium"),
        coverage_year_start=doc.get("coverage_year_start"),
        coverage_year_end=doc.get("coverage_year_end"),
        content_provenance=doc.get("content_provenance", "legacy"),
        duration_mins=doc["duration_mins"],
        marks_per_q=doc.get("marks_per_q", 2.0), negative=doc.get("negative", 0.66),
        question_count=len(doc.get("question_ids", [])),
        course_id=doc.get("course_id", ""),
        category_id=doc.get("category_id", ""),
        exam_id=doc.get("exam_id", ""),
        subfolder_id=doc.get("subfolder_id", ""),
        node_id=doc.get("node_id", ""),
        sections=doc.get("sections", []),
        exam_template=doc.get("exam_template", "NTA_JEE_NEET"),
        exam_preset=doc.get("exam_preset", "custom"),
        timer_mode=doc.get("timer_mode", "overall"),
        sectional_lock=doc.get("sectional_lock", False),
        teacher_id=doc.get("teacher_id", ""),
        creator_slug=doc.get("creator_slug", ""),
        marks_correct=doc.get("marks_correct", doc.get("marks_per_q", 2.0)),
        marks_wrong=doc.get("marks_wrong", doc.get("negative", 0.5)),
        sectional_timer_enabled=doc.get("sectional_timer_enabled", False),
        section_durations=doc.get("section_durations", {}),
        sectional_switching_allowed=doc.get("sectional_switching_allowed", True),
        shuffle_sections=doc.get("shuffle_sections", False),
        shuffle_questions=doc.get("shuffle_questions", False),
        shuffle_options=doc.get("shuffle_options", False),
        enable_onscreen_calculator=doc.get("enable_onscreen_calculator", False),
        enforce_fullscreen=doc.get("enforce_fullscreen", True),
        cbt_enabled=doc.get("cbt_enabled", True),
        allow_pause_test=doc.get("allow_pause_test", True),
        allow_early_submit=doc.get("allow_early_submit", True),
        source_url=doc.get("source_url", ""),
        pyq_source=doc.get("pyq_source", ""),
    )


@router.get("", response_model=list[TestSeriesOut])
async def list_tests(request: Request, user: dict | None = Depends(current_user)):
    scope = await content_scope(request.headers.get("origin") or request.headers.get("x-tenant-host") or request.headers.get("host"))
    query = {"owner_id": None, "kind": {"$ne": "daily_quiz"}}
    if scope: query = {"$and": [query, scope]}
    docs = await db.tests.find(query).sort("created_at", -1).to_list(100)
    owned = await active_course_ids(user)
    out = [_out(d) for d in docs]
    for t in out:
        t.locked = bool(t.course_id) and t.course_id not in owned
    return out


async def _require_unlocked(doc: dict, user: dict | None) -> None:
    if doc.get("course_id") and doc["course_id"] not in await active_course_ids(user):
        raise HTTPException(status_code=402, detail="This test is part of a paid course — buy the course to unlock it")


@router.get("/my-attempts", response_model=list[TestAttemptOut])
async def my_attempts(user: dict = Depends(require_user)):
    docs = await db.test_attempts.find({"user_id": user["id"]}).sort("submitted_at", -1).to_list(50)
    out = []
    for d in docs:
        test = await db.tests.find_one({"id": d["test_id"]})
        out.append(TestAttemptOut(
            id=d["id"], test_id=d["test_id"], test_title=test["title"] if test else "Test",
            score=d["score"], max_score=d["max_score"], correct=d["correct"],
            wrong=d["wrong"], unattempted=d["unattempted"], submitted_at=d["submitted_at"],
            accuracy=d.get("accuracy", round(d["correct"] * 100 / max(1, d["correct"] + d["wrong"]), 1)),
            time_taken_seconds=d.get("time_taken_seconds", 0),
            has_analysis=bool(d.get("review")),
        ))
    return out


@router.get("/my-analytics", response_model=TestAnalyticsOut)
async def my_test_analytics(user: dict = Depends(require_user)):
    docs = await db.test_attempts.find({"user_id": user["id"]}).sort("submitted_at", -1).to_list(500)
    if not docs:
        return TestAnalyticsOut(
            attempts=0, average_accuracy=0, average_score_percent=0, best_score_percent=0,
            average_time_seconds=0, total_time_seconds=0, subjects=[], score_trend=[],
        )

    score_rates = [round(100 * d["score"] / max(1, d["max_score"]), 1) for d in docs]
    subject_stats: dict[str, list[int]] = {}
    for doc in docs:
        for item in doc.get("subject_analysis", []):
            stat = subject_stats.setdefault(item["subject"], [0, 0])
            stat[0] += item.get("attempted", 0)
            stat[1] += item.get("correct", 0)

    subjects = [
        TestAnalyticsSubject(
            subject=subject, attempts=values[0], correct=values[1],
            accuracy=round(values[1] * 100 / max(1, values[0]), 1),
        )
        for subject, values in sorted(subject_stats.items(), key=lambda item: -item[1][0])
    ]
    recent = list(reversed(docs[:10]))
    return TestAnalyticsOut(
        attempts=len(docs),
        average_accuracy=round(sum(d.get("accuracy", 0) for d in docs) / len(docs), 1),
        average_score_percent=round(sum(score_rates) / len(score_rates), 1),
        best_score_percent=max(score_rates),
        average_time_seconds=round(sum(d.get("time_taken_seconds", 0) for d in docs) / len(docs)),
        total_time_seconds=sum(d.get("time_taken_seconds", 0) for d in docs),
        subjects=subjects,
        score_trend=[
            {
                "label": d["submitted_at"].strftime("%d %b"),
                "value": d["score"],
                "max": d["max_score"],
            }
            for d in recent
        ],
    )


@router.get("/{test_id}/attempts/{attempt_id}", response_model=TestResult)
async def get_attempt_analysis(test_id: str, attempt_id: str, user: dict = Depends(require_user)):
    attempt = await db.test_attempts.find_one({
        "id": attempt_id, "test_id": test_id, "user_id": user["id"],
    })
    if not attempt:
        raise HTTPException(status_code=404, detail="attempt not found")
    test = await db.tests.find_one({"id": test_id})
    review = [ReviewItem(**item) for item in attempt.get("review", [])]
    result = TestResult(
        id=attempt["id"], test_id=test_id,
        test_title=test["title"] if test else "Test",
        score=attempt["score"], max_score=attempt["max_score"],
        correct=attempt["correct"], wrong=attempt["wrong"],
        unattempted=attempt["unattempted"],
        accuracy=attempt.get("accuracy", round(attempt["correct"] * 100 / max(1, attempt["correct"] + attempt["wrong"]), 1)),
        time_taken_seconds=attempt.get("time_taken_seconds", 0),
        subject_analysis=[TestSubjectResult(**item) for item in attempt.get("subject_analysis", [])],
        review=review, submitted_at=attempt["submitted_at"],
    )
    board = await _board(test_id, user["id"])
    result.rank = board.my_rank or 1
    result.participants = board.participants
    result.percentile = board.my_percentile or 100
    return result


@router.get("/{test_id}", response_model=TestDetail)
async def get_test(test_id: str, request: Request, lang: str | None = None, user: dict | None = Depends(current_user)):
    scope = await content_scope(request.headers.get("origin") or request.headers.get("x-tenant-host") or request.headers.get("host"))
    query = {"id": test_id, **scope} if not scope else {"$and": [{"id": test_id}, scope]}
    doc = await db.tests.find_one(query)
    if not doc:
        raise HTTPException(status_code=404, detail="test not found")
    await _require_unlocked(doc, user)
    questions = await db.questions.find({"id": {"$in": doc["question_ids"]}}).to_list(200)
    by_id = {q["id"]: q for q in questions}
    ordered = [by_id[qid] for qid in doc["question_ids"] if qid in by_id]
    await translate_docs(ordered, ["question_text", "options"], lang)
    return TestDetail(test=_out(doc), questions=[QuestionPublic(**q) for q in ordered])


@router.post("/{test_id}/submit", response_model=TestResult)
async def submit_test(test_id: str, input: TestSubmit, request: Request, user: dict = Depends(require_user)):
    scope = await content_scope(request.headers.get("origin") or request.headers.get("x-tenant-host") or request.headers.get("host"))
    query = {"id": test_id} if not scope else {"$and": [{"id": test_id}, scope]}
    test = await db.tests.find_one(query)
    if not test:
        raise HTTPException(status_code=404, detail="test not found")
    await _require_unlocked(test, user)
    idempotency_key = f"{user['id']}:{test_id}:{input.client_attempt_id}" if input.client_attempt_id else ""
    if idempotency_key:
        existing = await db.test_attempts.find_one({"idempotency_key": idempotency_key}, {"_id": 0, "id": 1})
        if existing:
            return await get_attempt_analysis(test_id, existing["id"], user)
    questions = await db.questions.find({"id": {"$in": test["question_ids"]}}).to_list(200)
    by_id = {q["id"]: q for q in questions}

    correct = wrong = unattempted = 0
    score = 0.0
    review = []
    subjects: dict[str, list[int]] = {}
    for qid in test["question_ids"]:
        q = by_id.get(qid)
        if not q:
            continue
        subject_stats = subjects.setdefault(q.get("subject", "Other"), [0, 0])
        selected = (input.answers.get(qid) or "").strip().upper() or None
        original_selected = _resolve_answer_key(selected, input.answer_key_map.get(qid, {}))
        if selected is None:
            unattempted += 1
            is_correct = False
        elif original_selected == q["answer_key"]:
            correct += 1
            subject_stats[0] += 1
            subject_stats[1] += 1
            is_correct = True
            score += test.get("marks_correct", test.get("marks_per_q", 2.0))
        else:
            wrong += 1
            subject_stats[0] += 1
            is_correct = False
            score -= test.get("marks_wrong", test.get("negative", 0.66))
        review.append(ReviewItem(question=Question(**q), selected=original_selected, correct=is_correct))

    subject_analysis = [
        TestSubjectResult(
            subject=subject, attempted=values[0], correct=values[1],
            accuracy=round(values[1] * 100 / max(1, values[0]), 1),
        )
        for subject, values in sorted(subjects.items(), key=lambda item: -item[1][0])
    ]
    result = TestResult(
        test_id=test_id,
        test_title=test["title"],
        score=round(score, 2),
        max_score=round(test.get("marks_correct", test.get("marks_per_q", 2.0)) * len(test["question_ids"]), 2),
        correct=correct, wrong=wrong, unattempted=unattempted,
        accuracy=round(correct * 100 / max(1, correct + wrong), 1),
        time_taken_seconds=input.time_taken_seconds,
        subject_analysis=subject_analysis,
        review=review,
        submitted_at=datetime.now(timezone.utc),
    )
    try:
        await db.test_attempts.insert_one({
        "id": result.id, "user_id": user["id"], "test_id": test_id,
        **({"idempotency_key": idempotency_key} if idempotency_key else {}),
        "score": result.score, "max_score": result.max_score,
        "correct": correct, "wrong": wrong, "unattempted": unattempted,
        "accuracy": result.accuracy,
        "time_taken_seconds": result.time_taken_seconds,
        "subject_analysis": [item.model_dump() for item in subject_analysis],
        "review": [item.model_dump(mode="json") for item in review],
            "submitted_at": result.submitted_at,
        })
    except DuplicateKeyError:
        if idempotency_key:
            existing = await db.test_attempts.find_one({"idempotency_key": idempotency_key}, {"_id": 0, "id": 1})
            if existing:
                return await get_attempt_analysis(test_id, existing["id"], user)
        raise
    await record_activity(user["id"], "test_completed", f"/test-series/{test_id}", {
        "score": result.score, "max_score": result.max_score, "correct": correct,
    })
    user = await touch_activity(user)
    await add_xp(user, correct * 4)
    board = await _board(test_id, user["id"])
    result.rank, result.participants, result.percentile = board.my_rank or 1, board.participants, board.my_percentile or 100
    return result


async def _board(test_id: str, user_id: str | None) -> Leaderboard:
    # Best score per student for this test, ranked desc.
    best: dict[str, dict] = {}
    async for a in db.test_attempts.find({"test_id": test_id}):
        cur = best.get(a["user_id"])
        if cur is None or a["score"] > cur["score"]:
            best[a["user_id"]] = a
    ranked = sorted(best.values(), key=lambda a: -a["score"])
    names = {u["id"]: u["name"] async for u in db.users.find({"id": {"$in": list(best)}}, {"id": 1, "name": 1})}
    rows, my_rank = [], None
    for i, a in enumerate(ranked):
        rank = 1 + sum(1 for b in ranked if b["score"] > a["score"])
        if a["user_id"] == user_id:
            my_rank = rank
        if i < 20:
            rows.append(LeaderRow(rank=rank, name=names.get(a["user_id"], "Aspirant"), score=a["score"], max_score=a["max_score"], is_me=a["user_id"] == user_id))
    n = len(ranked)
    pct = None
    if my_rank is not None:
        below = sum(1 for b in ranked if b["score"] < best[user_id]["score"])
        pct = 100 if n <= 1 else round(below * 100 / (n - 1))
    return Leaderboard(test_id=test_id, participants=n, rows=rows, my_rank=my_rank, my_percentile=pct)


@router.get("/{test_id}/leaderboard", response_model=Leaderboard)
async def leaderboard(test_id: str, user: dict = Depends(require_user)):
    if not await db.tests.find_one({"id": test_id}):
        raise HTTPException(status_code=404, detail="test not found")
    return await _board(test_id, user["id"])
