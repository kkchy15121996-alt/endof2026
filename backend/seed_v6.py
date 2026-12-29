"""v6 seed — idempotent backfill: sarkari-style detail tables, course thumbnails, spotlight landing sections."""
import asyncio

from lib.db import db, ensure_indexes
from routers.site import DEFAULT_SITE

IMG = "https://static.prod-images.emergentagent.com/jobs/d1128a5a-f4ac-4494-87e8-e80fb4828f04/images/"
HERO = IMG + "25a15b617480315df44ebd5ab7763da4cedaf8f1ca1c45e47c0f63e4f84dc200.jpeg"
THUMBS = {"UPSC": IMG + "fd3895c9ce24136e9ebc8d57967ed7f836040ec0b20cdd8fe1bac656a30aa448.jpeg",
          "SSC": IMG + "160f80ff8f12c3101ef0d65fcb164ad28d8983091aadb449f9e9d49bd99791b1.jpeg",
          "All Exams": IMG + "075ff92f9ca67f091b078e98e4b0b11ca87c54c31bb9d9ce474d3ef2dfce1264.jpeg"}

TABLES = {
    "UPSC": dict(total_posts="979 (sample)",
                 important_dates=[{"label": "Application begin", "value": "14 Feb 2027"}, {"label": "Last date to apply", "value": "05 Mar 2027"},
                                  {"label": "Fee payment last date", "value": "05 Mar 2027"}, {"label": "Prelims exam", "value": "23 May 2027"}],
                 fees=[{"label": "General / OBC / EWS", "value": "₹100"}, {"label": "SC / ST / PwBD / Female", "value": "₹0 (exempted)"},
                       {"label": "Payment mode", "value": "Net banking, card, UPI or SBI cash"}],
                 age_limit=[{"label": "Minimum age", "value": "21 years"}, {"label": "Maximum age (General)", "value": "32 years"},
                            {"label": "Relaxation", "value": "OBC +3, SC/ST +5 years as per rules"}],
                 vacancies=[{"post": "IAS / IPS / IFS & Group A-B services", "total": "979", "eligibility": "Bachelor's degree in any stream"}]),
    "SSC": dict(total_posts="17,727 (sample)",
                important_dates=[{"label": "Application begin", "value": "24 Jun 2027"}, {"label": "Last date to apply", "value": "24 Jul 2027"},
                                 {"label": "Tier-I exam", "value": "Sep–Oct 2027"}],
                fees=[{"label": "General / OBC / EWS", "value": "₹100"}, {"label": "SC / ST / PwBD / Female", "value": "₹0"}],
                age_limit=[{"label": "Age limit", "value": "18 – 32 years (post-wise)"}],
                vacancies=[{"post": "Assistant Section Officer", "total": "—", "eligibility": "Graduate"},
                           {"post": "Inspector (Income Tax / Excise)", "total": "—", "eligibility": "Graduate"},
                           {"post": "Junior Statistical Officer", "total": "—", "eligibility": "Graduate with Maths in 12th"}]),
}

BLOCKS = [
    {"type": "stat_cards", "title": "", "bg_color": "#FFFFFF", "text_color": "#0F172A", "animation": "fade-up",
     "items": [{"tag": "🎓", "title": "10,000+", "body": "Classes"}, {"tag": "▶️", "title": "50 CR+", "body": "Monthly views"},
               {"tag": "📚", "title": "10 Lakh+", "body": "Question bank"}, {"tag": "👩‍🏫", "title": "15+", "body": "Expert teachers"}]},
    {"type": "top_picks", "title": "Students' *Choice*", "subtitle": "Top 3 this week", "bg_color": "#FFFFFF", "text_color": "#0F172A", "animation": "slide-left",
     "items": [{"title": "UPSC Foundation 2027", "image_url": THUMBS["UPSC"], "link": "/courses"},
               {"title": "SSC CGL Champions Batch", "image_url": THUMBS["SSC"], "link": "/courses"},
               {"title": "Pro Pass — all exams", "image_url": THUMBS["All Exams"], "link": "/courses"}]},
    {"type": "tiles", "title": "Free *for you*", "subtitle": "100% free · forever", "bg_color": "#FFF7ED", "text_color": "#0F172A", "animation": "fade-up",
     "items": [{"tag": "🗓️", "title": "Daily Quiz", "body": "New quiz every day", "link": "/current-affairs"},
               {"tag": "✨", "title": "AI Test", "body": "Made for you", "link": "/ai-examiner"},
               {"tag": "📰", "title": "Current Affairs", "body": "News + MCQs daily", "link": "/current-affairs"},
               {"tag": "📄", "title": "PYQ Papers", "body": "Solved, all exams", "link": "/pyq-practice"},
               {"tag": "📘", "title": "Free Notes", "body": "Read anywhere", "link": "/study-material"},
               {"tag": "🔔", "title": "Exam Alerts", "body": "Never miss a form", "link": "/alerts"}]},
    {"type": "channels", "title": "Learn free on *YouTube*", "subtitle": "Sample channels — replace with yours in Admin", "bg_color": "#0B0F19", "text_color": "#FFFFFF", "animation": "zoom",
     "items": [{"title": "Main Channel", "tag": "3.4M", "link": "https://www.youtube.com"}, {"title": "Current Affairs Daily", "tag": "1.2M", "link": "https://www.youtube.com"},
               {"title": "Maths Wizard", "tag": "860K", "link": "https://www.youtube.com"}, {"title": "State Exams", "tag": "420K", "link": "https://www.youtube.com"}]},
    {"type": "carousel", "title": "India's *Leading* Books", "subtitle": "Sample covers — link your book store", "bg_color": "#FFFFFF", "text_color": "#0F172A", "animation": "fade-up",
     "items": [{"title": "UPSC Foundation", "image_url": THUMBS["UPSC"], "link": "#"}, {"title": "SSC Champions", "image_url": THUMBS["SSC"], "link": "#"},
               {"title": "Pro Pass", "image_url": THUMBS["All Exams"], "link": "#"}]},
]
CHIPS = [{"title": e, "link": "/desk/exam-notifications"} for e in ["UPSC", "SSC", "State PSC", "IBPS", "RRB"]]


async def main():
    await ensure_indexes()
    for org, t in TABLES.items():
        r = await db.board_posts.update_many({"org": org, "category": "Latest Jobs", "important_dates": {"$exists": False}}, {"$set": t})
        print("tables", org, r.modified_count)
    for exam, url in THUMBS.items():
        await db.courses.update_many({"exam": exam, "thumbnail_url": ""}, {"$set": {"thumbnail_url": url}})
    await db.courses.update_many({"kind": "subscription", "includes_premium": {"$exists": False}}, {"$set": {"includes_premium": True}})
    await db.courses.update_many({"title": {"$regex": "Foundation"}, "includes_premium": {"$exists": False}}, {"$set": {"includes_premium": True}})
    doc = await db.site_settings.find_one({"key": "main"}) or {"key": "main", **DEFAULT_SITE.model_dump()}
    if not doc.get("v6_seeded"):
        have = {b.get("type") for b in doc.get("blocks", [])}
        from models.content import Block
        blocks = [Block(**b).model_dump() for b in BLOCKS if b["type"] not in have] + doc.get("blocks", [])
        await db.site_settings.update_one({"key": "main"}, {"$set": {
            **{k: v for k, v in doc.items() if k != "_id"}, "blocks": blocks, "hero_style": "spotlight", "exam_chips": CHIPS,
            "hero_image_url": HERO, "hero_title": "Selected *है*, Selection *दिलाएंगे*", "hero_badge": "\"Aspirant हैं, Officer बनाएंगे\"",
            "header_ticker": "🔔 UPSC CSE 2027 online form live (sample) · SSC CGL notification soon · Follow your exam for instant alerts",
            "contact_email": "", "v6_seeded": True}}, upsert=True)
        print("site: spotlight sections added")
    print("seed v6 done")

if __name__ == "__main__":
    asyncio.run(main())
