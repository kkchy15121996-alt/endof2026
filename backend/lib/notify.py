"""Exam-alert emails: a new desk post emails only students who follow that exam and opted in."""

import logging
import os
from html import escape

from emailer import send_email
from lib.db import db

logger = logging.getLogger(__name__)
CHUNK = 45  # provider cap is 50 recipients per send


async def notify_followers(post: dict) -> int:
    exam = post.get("org", "")
    if not exam:
        return 0
    board = await db.boards.find_one({"id": post["board_id"]}, {"slug": 1})
    site = await db.site_settings.find_one({"key": "main"}, {"brand_name": 1}) or {}
    brand = site.get("brand_name") or "KalamRobot"
    base = (os.environ.get("APP_URL") or "").rstrip("/")
    emails = [u["email"] async for u in db.users.find({"followed_exams": exam, "email_alerts": {"$ne": False}}, {"email": 1}).limit(450)]
    if not emails or not base.startswith("https://") or not board:
        return 0
    url = f"{base}/desk/{board['slug']}/{post['id']}"
    last = f'<p style="color:#be123c;margin:0 0 12px">Last date: <strong>{escape(post["last_date"])}</strong></p>' if post.get("last_date") else ""
    html = (
        '<table role="presentation" width="100%" style="background:#f8fafc"><tr><td style="padding:24px;font-family:Arial,sans-serif">'
        f'<p style="font-size:12px;letter-spacing:2px;color:#0284c7;margin:0">NEW {escape(exam).upper()} ALERT</p>'
        f'<h2 style="margin:8px 0 12px;color:#0f172a">{escape(post["title"])}</h2>{last}'
        f'<p style="margin:0 0 18px;color:#334155">{escape(post.get("category", ""))} — posted on {escape(brand)}.</p>'
        f'<a href="{escape(url)}" style="background:#0284c7;color:#fff;padding:10px 20px;border-radius:999px;text-decoration:none">Open the notification</a>'
        f'<p style="font-size:12px;color:#94a3b8;margin-top:24px">You get this because you follow {escape(exam)} on {escape(brand)}. '
        'Turn alerts off any time from the Exam Alerts page. We never ask for your password or card details by email.</p>'
        '</td></tr></table>'
    )
    sent = 0
    for i in range(0, len(emails), CHUNK):
        chunk = emails[i:i + CHUNK]
        try:
            await send_email(to=[chunk[0]], bcc=chunk[1:] or None, subject=f"{exam} alert: {post['title'][:80]}", html=html,
                             from_name=brand, idempotency_key=f"alert-{post['id']}-{i}")
            sent += len(chunk)
        except Exception as exc:  # background task: log, never crash the admin save
            logger.warning("exam alert email failed: %s", exc)
            break
    return sent
