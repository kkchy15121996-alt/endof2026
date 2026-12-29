"""Aspirant command dashboard: streaks, daily targets, weekly momentum, subject mastery."""

from datetime import date, datetime, time, timedelta, timezone

from fastapi import APIRouter, Depends

from lib.auth import require_user
from lib.dates import today_iso
from lib.db import db
from models.auth import UserOut
from models.content import DailyTarget, DashboardOut, SubjectStat, WeeklyStat

router = APIRouter(prefix="/dashboard")

EXAM_DATE = "2027-05-23"  # next UPSC Prelims target


def _subjects_default() -> list[str]:
    return ["Polity", "History", "Geography", "Economy", "Environment", "Science & Technology"]


@router.get("", response_model=DashboardOut)
async def dashboard(user: dict = Depends(require_user)):
    user_id = user["id"]
    today = today_iso()
    today_start = date.fromisoformat(today)

    attempts = await db.attempts.find({"user_id": user_id}).sort("created_at", -1).to_list(2000)

    weekly = []
    for offset in range(6, -1, -1):
        d = today_start - timedelta(days=offset)
        key = d.isoformat()
        day_attempts = [a for a in attempts if a["created_at"].date().isoformat() == key]
        weekly.append(WeeklyStat(date=key, attempts=len(day_attempts), correct=sum(1 for a in day_attempts if a["is_correct"])))

    qids = list({a["question_id"] for a in attempts})
    subject_of: dict[str, str] = {}
    if qids:
        async for q in db.questions.find({"id": {"$in": qids}}, {"id": 1, "subject": 1}):
            subject_of[q["id"]] = q.get("subject", "Other")
    stat: dict[str, list[int]] = {}
    for a in attempts:
        s = subject_of.get(a["question_id"], "Other")
        stat.setdefault(s, [0, 0])
        stat[s][0] += 1
        stat[s][1] += 1 if a["is_correct"] else 0
    subjects = sorted(
        [SubjectStat(subject=s, attempted=v[0], correct=v[1], accuracy=round(v[1] * 100 / v[0])) for s, v in stat.items() if s != "Other"],
        key=lambda x: -x.attempted,
    )

    # Daily targets: read 3 CA items, attempt 10 MCQs, write 1 mains answer.
    reads_today = 0
    async for r in db.ca_reads.find({"user_id": user_id}):
        if r["read_at"].date().isoformat() == today:
            reads_today += 1
    mcq_today = sum(1 for a in attempts if a["created_at"].date().isoformat() == today)
    mains_today = await db.mains_answers.count_documents(
        {"user_id": user_id, "submitted_at": {"$gte": datetime.combine(today_start, time.min, tzinfo=timezone.utc)}}
    )
    ca_count = await db.current_affairs.count_documents({"date": today})
    ca_target = ca_count if ca_count > 0 else 3

    targets = [
        DailyTarget(key="ca", label="Read current affairs", done=min(reads_today, ca_target), target=ca_target),
        DailyTarget(key="mcq", label="Practice 10 PYQ MCQs", done=min(mcq_today, 10), target=10),
        DailyTarget(key="mains", label="Write 1 GS Mains answer", done=min(mains_today, 1), target=1),
    ]

    return DashboardOut(
        user=UserOut(
            id=user["id"], name=user["name"], email=user["email"],
            streak_count=user.get("streak_count", 0), streak_last=user.get("streak_last"),
            xp=user.get("xp", 0), created_at=user.get("created_at"),
        ),
        exam_date=EXAM_DATE,
        days_to_exam=max(0, (date.fromisoformat(EXAM_DATE) - today_start).days),
        targets=targets, weekly=weekly, subjects=subjects,
    )
