"""Bundled storefront data used for the public youtuber channel demo."""

from datetime import datetime, timezone


_SUBJECTS = ["Quant", "Reasoning", "English", "GS"]
_SHORT_TITLES = [
    "Fast percentage tricks for SSC CGL",
    "One-minute syllogism challenge",
    "Spot the grammar error",
    "Indian Polity: a quick revision",
    "Ratio and proportion shortcut",
    "Reasoning: number series sprint",
    "Vocabulary for competitive exams",
    "General Studies rapid-fire facts",
]
_QUIZ_QUESTIONS = [
    {"prompt": "A value increases from 80 to 100. What is the percentage increase?", "options": ["20%", "25%", "30%", "40%"], "answer": 1},
    {"prompt": "Choose the word closest in meaning to “concise”.", "options": ["Brief", "Unclear", "Ordinary", "Careless"], "answer": 0},
    {"prompt": "If all roses are flowers and some flowers fade quickly, which statement must be true?", "options": ["All roses fade quickly", "Some roses fade quickly", "All roses are flowers", "No flowers are roses"], "answer": 2},
    {"prompt": "Which institution audits the accounts of the Union Government of India?", "options": ["UPSC", "CAG", "NITI Aayog", "Finance Commission"], "answer": 1},
    {"prompt": "What is the next number in the sequence 3, 8, 15, 24, ...?", "options": ["30", "32", "35", "36"], "answer": 2},
]


def channel_demo_storefront() -> dict:
    tests = [
        {
            "id": f"demo-cbt-{index + 1}",
            "title": f"{_SUBJECTS[index % len(_SUBJECTS)]} Mock Test {index + 1:02d}",
            "subject": _SUBJECTS[index % len(_SUBJECTS)],
            "duration_mins": 20,
            "question_count": 25,
            "node_id": f"demo-folder-{_SUBJECTS[index % len(_SUBJECTS)].lower()}",
            "creator_slug": "exam-crackers-official",
        }
        for index in range(32)
    ]
    folders = [
        {"id": f"demo-folder-{subject.lower()}", "name": subject, "subject": subject, "node_type": "subject"}
        for subject in _SUBJECTS
    ]
    reels = []
    for index, title in enumerate(_SHORT_TITLES):
        video_id = f"ecDemo{index + 1:02d}aXY"
        reels.append({
            "id": f"demo-short-{index + 1}",
            "title": title,
            "video_url": f"https://www.youtube.com/shorts/{video_id}",
            "thumbnail_url": f"https://i.ytimg.com/vi_webp/{video_id}/hqdefault.webp",
            "media_type": "youtube_short",
            "category": _SUBJECTS[index % len(_SUBJECTS)],
            "teacher_slug": "exam-crackers-official",
            "views_count": 18500 + index * 3270,
            "linked_cbt_test_id": tests[index]["id"],
            "quiz_questions": _QUIZ_QUESTIONS,
            "demo": True,
        })
    batches = [
        {
            "id": f"demo-batch-{subject.lower()}",
            "title": title,
            "description": description,
            "mrp": mrp,
            "offer_price": price,
            "category": category,
            "sub_category": subject,
            "modules": [{"title": module} for module in modules],
            "lessons": [],
            "coin_discount_allowed": True,
        }
        for subject, title, description, mrp, price, category, modules in [
            ("Quantitative Aptitude", "Quant Foundation: SSC & Banking", "Structured concept lessons, timed drills, and weekly mock tests.", 2499, 999, "SSC & Banking", ["Arithmetic foundations", "Percentages, profit and loss", "Timed mock practice"]),
            ("Reasoning", "Reasoning Masterclass", "Build speed and accuracy across verbal and non-verbal reasoning.", 1999, 799, "SSC & Banking", ["Series and analogy", "Syllogism and puzzles"]),
            ("English", "English Exam Booster", "Grammar, vocabulary, reading practice, and compact revision plans.", 1499, 599, "All Exams", ["Core grammar", "Vocabulary and usage"]),
            ("General Studies", "General Studies Sprint", "Focused GS revision for SSC, Railways, and state exams.", 1799, 699, "All Exams", ["Polity and history", "Science and current affairs"]),
        ]
    ]
    articles = [
        {"id": "demo-post-1", "title": "A 30-day plan for SSC CGL revision", "subject": "Study Plan", "summary": "Make each revision session measurable with focused practice blocks.", "content": "Alternate concept review with timed questions. Keep an error log and revisit weak topics every week."},
        {"id": "demo-post-2", "title": "How to review a mock test", "subject": "Test Strategy", "summary": "Turn wrong answers into a practical next step.", "content": "Classify each miss as a concept gap, a reading error, or a time-management issue. Re-solve it after a short break."},
        {"id": "demo-post-3", "title": "Five small habits for exam-day accuracy", "subject": "Exam Tips", "summary": "Build a steady, repeatable approach.", "content": "Read the full question, eliminate deliberately, track time, save answers before moving on, and review marked questions."},
    ]
    subjects = [
        {
            "subject": subject,
            "folders": [folder for folder in folders if folder["subject"] == subject],
            "tests": [test for test in tests if test["subject"] == subject],
        }
        for subject in _SUBJECTS
    ]
    return {
        "creator": {
            "slug": "exam-crackers-official",
            "id": "demo-exam-crackers-official",
            "name": "Exam Crackers Official",
            "brand_name": "Exam Crackers Official",
            "bio": "Practical exam preparation, quick lessons, and focused CBT mock tests for government-exam aspirants.",
            "tagline": "Learn smarter. Practice with purpose. Crack your exam.",
            "accent_color": "#7C3AED",
            "card_style": "Glass",
            "banner_url": "",
            "avatar_url": "",
            "channel_url": "https://www.youtube.com/@exam-crackers-official",
            "followers": 124800,
            "following": False,
            "handle": "exam-crackers-official",
            "featured_video_url": reels[0]["video_url"],
            "featured_video_id": reels[0]["video_url"].rsplit("/", 1)[-1],
            "featured_video_title": "Welcome to Exam Crackers Official",
            "glass_opacity": 0.78,
            "ambient_motion_enabled": True,
            "ambient_motion": "aurora",
            "views": 1800000,
            "synced_at": datetime.now(timezone.utc).isoformat(),
            "demo": True,
        },
        "subjects": subjects,
        "folders": folders,
        "tests": tests,
        "reels": reels,
        "demo_questions": _QUIZ_QUESTIONS,
        "articles": articles,
        "playlists": [{"title": "Exam Crackers Official · Video Classes", "url": "https://www.youtube.com/@exam-crackers-official"}],
        "batches": batches,
        "partner_page_layout": {"blocks": []},
    }
