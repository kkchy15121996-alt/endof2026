"""v5 seed — idempotent insert-if-missing: exam-notification desk, sample courses."""
import asyncio
from datetime import datetime, timezone
from lib.db import db, ensure_indexes
from models.content import Board, BoardPost, Course

CATS = ["Latest Jobs", "Admit Card", "Result", "Answer Key", "Syllabus", "Admission"]
POSTS = [
    ("Latest Jobs", "UPSC Civil Services (Prelims) 2027 — Online Form", "UPSC", "Apply online for IAS / IPS / IFS posts. Check eligibility, age limit and fee in the official notification."),
    ("Latest Jobs", "SSC CGL 2027 — Notification & Online Form", "SSC", "Combined Graduate Level exam for Group B & C posts."),
    ("Latest Jobs", "State PSC Combined Competitive Exam 2027", "State PSC", "State civil services recruitment — see the official commission website."),
    ("Latest Jobs", "IBPS PO / MT 2027 — Online Form", "IBPS", "Probationary Officer recruitment in public sector banks."),
    ("Admit Card", "UPSC CSE Prelims 2027 — e-Admit Card", "UPSC", "Download from the official UPSC portal using registration ID."),
    ("Admit Card", "SSC CHSL Tier-I — Admit Card", "SSC", "Region-wise admit cards on regional SSC websites."),
    ("Result", "UPSC CSE Mains — Result", "UPSC", "Roll numbers of candidates qualified for the Personality Test."),
    ("Result", "RRB NTPC — Result", "RRB", "Zone-wise CBT-1 results."),
    ("Answer Key", "UPSC Prelims GS Paper-I — Answer Key", "UPSC", "Official keys are released after the final result; provisional keys from coaching sources differ."),
    ("Syllabus", "UPSC CSE — Prelims & Mains Syllabus", "UPSC", "GS Papers I–IV, Essay, Optional and CSAT syllabus with exam pattern."),
    ("Syllabus", "SSC CGL — Exam Pattern & Syllabus", "SSC", "Tier-I and Tier-II pattern, marking scheme."),
    ("Admission", "Central University Entrance — Admission Form", "NTA", "Undergraduate admission through CUET."),
]
COURSES = [
    dict(title="UPSC Prelims + Mains Foundation 2027", subtitle="Complete GS course with daily targets, tests and AI mains evaluation", exam="UPSC", kind="course", price=14999, mrp=24999, badge="Bestseller",
         features=["400+ hours of video lectures", "Daily current affairs & quiz", "30 full-length mocks", "Unlimited AI mains evaluation"]),
    dict(title="KalamRobot Pro", subtitle="Everything unlocked, billed monthly", exam="All Exams", kind="subscription", period="/month", price=499, mrp=799, badge="Most popular",
         features=["All test series", "AI Mentor unlimited", "Hindi Medium mode", "Leaderboards & analytics"]),
    dict(title="SSC CGL Complete Course", subtitle="Quant, reasoning, English & GA with sectional tests", exam="SSC", kind="course", price=3999, mrp=6999,
         features=["250+ video lessons", "50 sectional tests", "PYQ archive", "Doubt-clearing sessions"]),
]

async def main():
    await ensure_indexes()
    if not await db.boards.find_one({"slug": "exam-notifications"}):
        b = Board(name="Exam Notifications", slug="exam-notifications", tagline="Sample entries — edit or replace them in Admin → Desks.", color="#B91C1C", categories=CATS)
        await db.boards.insert_one(b.model_dump())
        for i, (cat, title, org, body) in enumerate(POSTS):
            await db.board_posts.insert_one(BoardPost(board_id=b.id, category=cat, title=title, org=org, body=body, is_new=i % 3 == 0, is_live=i == 0).model_dump())
        print("seed v5: exam notifications desk + posts")
    if await db.courses.count_documents({}) == 0:
        for c in COURSES:
            await db.courses.insert_one(Course(**c).model_dump())
        print("seed v5: courses")
    print("seed v5: done")

if __name__ == "__main__":
    asyncio.run(main())
