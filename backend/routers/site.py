"""Public site content (landing settings, study material, uploaded files) + student analytics."""

from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException, Response
from starlette.concurrency import run_in_threadpool

from lib.access import active_course_ids
from lib.auth import current_user, require_user
from lib.dates import today_iso
from lib.db import db
from lib.site_config import load_site_settings
from models.content import Bucket, Material, SiteSettings, StudentAnalytics, TrendPoint
from storage import get_object

router = APIRouter()

DEFAULT_SITE = SiteSettings(
    hero_image_url="https://static.prod-images.emergentagent.com/jobs/d1128a5a-f4ac-4494-87e8-e80fb4828f04/images/030f90262fcf101a80293d8b071277b83a95da2918683465ce91ecfd287b64b9.jpeg",
    stats=[
        {"value": "15+ yrs", "label": "of PYQ patterns decoded"},
        {"value": "46+", "label": "curated UPSC MCQs live"},
        {"value": "7-point", "label": "AI mains rubric"},
        {"value": "24×7", "label": "AI mentor on call"},
    ],
    products=[{"name": "Our Book Store", "url": "#"}, {"name": "Test Series", "url": "/test-series"}, {"name": "Study Material", "url": "/study-material"}],
    blocks=[
        {"type": "features", "title": "One platform for every government exam", "subtitle": "UPSC · State PSC · SSC · Banking · Railways", "bg_color": "#F0F9FF", "text_color": "#0F172A",
         "items": [{"title": "Exam Notifications", "body": "Latest jobs, admit cards and results in one desk.", "link": "/desk/exam-notifications"},
                   {"title": "Kalam News Desk", "body": "Live current affairs through the exam lens.", "link": "/current-affairs"},
                   {"title": "AI Mains Evaluation", "body": "A 7-point rubric x-ray in 60 seconds.", "link": "/mains-evaluator"}]},
        {"type": "courses", "title": "Courses & subscriptions", "subtitle": "Pick the plan that fits your exam", "bg_color": "#FFFFFF", "text_color": "#0F172A"},
        {"type": "cta", "title": "Start today. Stay consistent. Clear the exam.", "body": "Daily targets, live news, PYQs and an AI mentor — free to start.", "button_label": "Get Started Free", "button_link": "/login", "bg_color": "#0B1F3A", "text_color": "#FFFFFF"},
    ],
    testimonials=[
        {"name": "Priya M.", "air": "Sample testimonial", "quote": "The evaluator told me my conclusions were flat. Three mocks later, my GS-2 band went from 4 to 7."},
        {"name": "Rahul S.", "air": "Sample testimonial", "quote": "The examiner's lens on PYQs — why the trap option exists — changed how I read questions."},
        {"name": "Ankita R.", "air": "Sample testimonial", "quote": "The daily target checklist is the first plan I have actually followed for 200 days straight."},
    ],
)


@router.get("/site", response_model=SiteSettings)
async def get_site():
    return await load_site_settings(DEFAULT_SITE)


@router.get("/site-config", response_model=SiteSettings)
async def get_site_config():
    return await load_site_settings(DEFAULT_SITE)


@router.get("/materials", response_model=list[Material])
async def list_materials(subject: str | None = None, kind: str | None = None, user: dict | None = Depends(current_user)):
    owned = await active_course_ids(user)
    query: dict = {}
    if subject:
        query["subject"] = subject
    if kind:
        query["kind"] = kind
    docs = await db.materials.find(query).sort("created_at", -1).to_list(500)
    out = []
    for d in docs:
        m = Material(**d)
        if m.course_id and m.course_id not in owned:
            m.url, m.body, m.locked = "", "", True  # paid lesson: title/thumbnail only
        out.append(m)
    return out


# Admin-uploaded media is public site content: served only if a live DB record exists.
@router.get("/files/{path:path}")
async def serve_file(path: str):
    record = await db.media.find_one({"storage_path": path, "is_deleted": False})
    if not record:
        raise HTTPException(404, "File not found")
    try:
        data, ctype = await run_in_threadpool(get_object, path)
    except Exception as exc:
        raise HTTPException(502, "file temporarily unavailable") from exc
    return Response(content=data, media_type=record.get("content_type", ctype),
                    headers={"Cache-Control": "public, max-age=86400"})


def _bucket(label: str, n: int, c: int) -> Bucket:
    return Bucket(label=label, attempted=n, correct=c, accuracy=round(c * 100 / n) if n else 0)


@router.get("/analytics/me", response_model=StudentAnalytics)
async def my_analytics(user: dict = Depends(require_user)):
    uid = user["id"]
    attempts = await db.attempts.find({"user_id": uid}).to_list(5000)
    qids = list({a["question_id"] for a in attempts})
    qmap = {q["id"]: q async for q in db.questions.find({"id": {"$in": qids}}, {"id": 1, "subject": 1, "difficulty": 1, "year": 1, "topic": 1})}

    groups: dict[str, dict[str, list[int]]] = {"subject": {}, "difficulty": {}, "year": {}, "topic": {}}
    for a in attempts:
        q = qmap.get(a["question_id"], {})
        for dim, key in (("subject", q.get("subject")), ("difficulty", q.get("difficulty")),
                         ("year", str(q["year"]) if q.get("year") else None), ("topic", q.get("topic"))):
            if key:
                g = groups[dim].setdefault(key, [0, 0])
                g[0] += 1
                g[1] += 1 if a["is_correct"] else 0

    def buckets(dim: str) -> list[Bucket]:
        return [_bucket(k, v[0], v[1]) for k, v in groups[dim].items()]

    today = date.fromisoformat(today_iso())
    daily = []
    for off in range(29, -1, -1):
        d = (today - timedelta(days=off)).isoformat()
        day = [a for a in attempts if a["created_at"].date().isoformat() == d]
        daily.append(TrendPoint(label=d[5:], value=len(day), max=sum(1 for a in day if a["is_correct"])))

    tests = await db.test_attempts.find({"user_id": uid}).sort("submitted_at", 1).to_list(200)
    titles = {t["id"]: t["title"] async for t in db.tests.find({"id": {"$in": [t["test_id"] for t in tests]}}, {"id": 1, "title": 1})}
    mains = await db.mains_answers.find({"user_id": uid}).sort("submitted_at", 1).to_list(200)

    rubric: dict[str, list[int]] = {}
    for m in mains:
        for r in m["evaluation"].get("rubric", []):
            rubric.setdefault(r["criterion"], []).append(r["score"])

    xp = user.get("xp", 0)
    total_users = await db.users.count_documents({})
    below = await db.users.count_documents({"xp": {"$lt": xp}})
    correct = sum(1 for a in attempts if a["is_correct"])
    bands = [m["evaluation"]["band"] for m in mains]

    return StudentAnalytics(
        total_attempts=len(attempts), total_correct=correct,
        accuracy=round(correct * 100 / len(attempts)) if attempts else 0,
        xp=xp, streak=user.get("streak_count", 0),
        percentile=round(below * 100 / max(1, total_users - 1)) if total_users > 1 else 100,
        ca_read=await db.ca_reads.count_documents({"user_id": uid}),
        tests_taken=len(tests), mains_written=len(mains),
        avg_band=round(sum(bands) / len(bands), 1) if bands else 0,
        by_subject=sorted(buckets("subject"), key=lambda b: -b.attempted),
        by_difficulty=buckets("difficulty"),
        by_year=sorted(buckets("year"), key=lambda b: b.label),
        weak_topics=sorted(buckets("topic"), key=lambda b: (b.accuracy, -b.attempted))[:6],
        daily=daily,
        test_trend=[TrendPoint(label=titles.get(t["test_id"], "Test")[:18], value=t["score"], max=t["max_score"]) for t in tests][-12:],
        mains_trend=[TrendPoint(label=m["submitted_at"].date().isoformat()[5:], value=m["evaluation"]["band"], max=10) for m in mains][-12:],
        rubric_avg=[TrendPoint(label=k, value=round(sum(v) / len(v), 1), max=10) for k, v in rubric.items()],
    )



from lib.notif import public_query, to_public  # noqa: E402
from models.content import Board, BoardPage, BoardPost, Course  # noqa: E402


@router.get("/boards", response_model=list[Board])
async def list_boards():
    return [Board(**b) for b in await db.boards.find({}, {"_id": 0}).sort("created_at", 1).to_list(50)]


@router.get("/boards/{slug}", response_model=BoardPage)
async def board_page(slug: str):
    b = await db.boards.find_one({"slug": slug}, {"_id": 0})
    if not b:
        raise HTTPException(404, "desk not found")
    posts = await db.board_posts.find(public_query({"board_id": b["id"]}), {"_id": 0}).sort("created_at", -1).to_list(500)
    return BoardPage(board=Board(**b), posts=[to_public(p) for p in posts])


@router.get("/board-posts/{post_id}", response_model=BoardPost)
async def board_post(post_id: str):
    p = await db.board_posts.find_one(public_query({"$or": [{"id": post_id}, {"slug": post_id}]}), {"_id": 0})
    if not p:
        raise HTTPException(404, "post not found")
    return to_public(p)


@router.get("/courses", response_model=list[Course])
async def list_courses():
    return [Course(**c) for c in await db.courses.find({"published": True}, {"_id": 0}).sort("created_at", 1).to_list(100)]
