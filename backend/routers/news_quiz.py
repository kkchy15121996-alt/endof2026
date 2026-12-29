"""Daily News Quiz: 10 AI-framed MCQs from the latest top stories, built once per day (lazily)."""

import asyncio
import uuid
from datetime import date, timedelta

from fastapi import APIRouter, HTTPException

from lib.ai import generate_news_quiz
from lib.dates import today_iso
from lib.db import db
from models.content import NewsQuizOut, Option, Question, TestSeries
from routers.tests import _out

router = APIRouter(prefix="/news-quiz")
_lock = asyncio.Lock()
PRIORITY_RANK = {"must_read": 0, "important": 1, "useful": 2, "low": 3}


async def build_quiz(day: str, replace: bool = False) -> dict:
    """Create (or rebuild) the quiz for `day`. Idempotent: one quiz doc per date."""
    async with _lock:
        existing = await db.daily_quizzes.find_one({"date": day})
        if existing and not replace:
            return existing
        since = (date.fromisoformat(day) - timedelta(days=2)).isoformat()
        stories = await db.current_affairs.find({"date": {"$gte": since, "$lte": day}}, {"_id": 0}).to_list(50)
        if len(stories) < 2:
            stories = await db.current_affairs.find({}, {"_id": 0}).sort("date", -1).to_list(10)
        if not stories:
            raise HTTPException(404, "no news stories to build a quiz from yet")
        stories = sorted(stories, key=lambda s: (PRIORITY_RANK.get(s["priority"], 9), s["date"]), reverse=False)[:8]
        try:
            raw = await generate_news_quiz(stories, 10)
        except Exception as exc:
            raise HTTPException(502, f"quiz generation failed: {exc}") from exc
        qids = []
        for item in raw:
            try:
                opts = [Option(key=o["key"].upper(), text=o["text"]) for o in item.get("options", [])][:4]
                key = str(item.get("answer_key", "")).upper()
                if len(opts) != 4 or key not in {o.key for o in opts}:
                    continue
                idx = item.get("ca_index")
                ca_id = stories[idx]["id"] if isinstance(idx, int) and 0 <= idx < len(stories) else None
                q = Question(kind="ca", exam=f"Daily News Quiz {day}", subject=item.get("subject") or "General",
                             topic=item.get("topic"), question_text=item["question_text"], options=opts, answer_key=key,
                             explanation=item.get("explanation", ""), difficulty=item.get("difficulty", "medium"),
                             source="Daily News Quiz", ca_id=ca_id)
                await db.questions.insert_one(q.model_dump())
                qids.append(q.id)
            except (KeyError, TypeError, AttributeError, ValueError):
                continue
        if not qids:
            raise HTTPException(502, "quiz generation returned no valid questions")
        test = TestSeries(title=f"Daily News Quiz — {day}", description="10 questions from today's top stories. Compete on the daily leaderboard.",
                          subject="Current Affairs", kind="daily_quiz", duration_mins=10, question_ids=qids)
        await db.tests.insert_one(test.model_dump())
        doc = {"id": str(uuid.uuid4()), "date": day, "test_id": test.id, "stories": [s["title"] for s in stories]}
        await db.daily_quizzes.update_one({"date": day}, {"$set": doc}, upsert=True)
        return doc


@router.get("/today", response_model=NewsQuizOut)
async def todays_quiz():
    day = today_iso()
    quiz = await build_quiz(day)
    test = await db.tests.find_one({"id": quiz["test_id"]})
    if not test:
        quiz = await build_quiz(day, replace=True)
        test = await db.tests.find_one({"id": quiz["test_id"]})
    return NewsQuizOut(date=day, test=_out(test), stories=quiz.get("stories", []))
