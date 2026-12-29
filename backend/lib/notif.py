"""Exam-notification helpers: status automation, HTML sanitizing, public visibility, source sync engine."""

import asyncio
import hashlib
import logging
import re
import uuid
import xml.etree.ElementTree as ET
from datetime import date, datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from html import unescape

import httpx
import nh3

from lib.dates import today_iso
from lib.db import db
from models.content import BoardPost, NotifSettings

logger = logging.getLogger(__name__)
NA = "Not Available"
STATUSES = ["Upcoming", "Application Open", "Closing Soon", "Application Closed", "Admit Card Released",
            "Examination Completed", "Result Declared", "Archived"]
DEFAULT_CATEGORIES = ["Latest Government Jobs", "Online Application Forms", "Admit Cards", "Examination Results", "Answer Keys",
                      "Admissions", "Entrance Examinations", "Examination Time Tables", "Exam Calendar", "Syllabus", "Important Updates"]
# Fields the sync engine may write; everything else is admin-only.
SYNC_FIELDS = ["title", "short_description", "release_date", "application_end_hint"]

_TAGS = {"p", "br", "strong", "b", "em", "i", "u", "s", "h1", "h2", "h3", "h4", "ul", "ol", "li", "a", "img", "table", "thead", "tbody",
         "tr", "th", "td", "blockquote", "span", "mark", "hr", "div", "colgroup", "col"}
_ATTRS = {"a": {"href", "target"}, "img": {"src", "alt", "width", "height"}, "span": {"style"}, "mark": {"style", "data-color"},
          "td": {"colspan", "rowspan", "style"}, "th": {"colspan", "rowspan", "style"}, "p": {"style"}, "div": {"class"}, "col": {"style"}}


def sanitize_html(html: str) -> str:
    return nh3.clean(html or "", tags=_TAGS, attributes=_ATTRS, url_schemes={"http", "https", "mailto"},
                     link_rel="noopener noreferrer nofollow", filter_style_properties={"color", "background-color", "text-align", "min-width", "width"})


def slugify(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", (text or "").lower()).strip("-")[:90] or uuid.uuid4().hex[:8]


async def unique_slug(base: str, exclude_id: str = "") -> str:
    slug, n = slugify(base), 1
    while await db.board_posts.find_one({"slug": slug, "id": {"$ne": exclude_id}}, {"_id": 1}):
        n += 1
        slug = f"{slugify(base)}-{n}"
    return slug


def _d(value: str) -> date | None:
    try:
        return date.fromisoformat((value or "")[:10])
    except ValueError:
        return None


def compute_status(p: dict) -> str:
    """Status from real dates only; never shows an expired application as open."""
    if p.get("state") == "archived":
        return "Archived"
    if p.get("status_override"):
        return p["status_override"]
    today = date.fromisoformat(today_iso())
    start, end = _d(p.get("application_start", "")), _d(p.get("last_date", ""))
    exam, result, admit = _d(p.get("exam_date", "")), _d(p.get("result_date", "")), _d(p.get("admit_card_date", ""))
    if result and result <= today:
        return "Result Declared"
    if exam and exam < today:
        return "Examination Completed"
    if admit and admit <= today:
        return "Admit Card Released"
    if end and end < today:
        return "Application Closed"
    if start and start > today:
        return "Upcoming"
    if end and end - today <= timedelta(days=7):
        return "Closing Soon"
    if end or start:
        return "Application Open"
    if exam and exam >= today:
        return "Upcoming"
    return NA


def public_query(extra: dict | None = None) -> dict:
    now = datetime.now(timezone.utc)
    q = {"$and": [{"$or": [{"state": "published"}, {"state": {"$exists": False}}]},
                  {"$or": [{"publish_at": None}, {"publish_at": {"$exists": False}}, {"publish_at": {"$lte": now}}]}]}
    if extra:
        q["$and"].append(extra)
    return q


def to_public(doc: dict) -> BoardPost:
    p = BoardPost(**doc)
    p.status = compute_status(doc)
    p.source_data, p.edited_fields, p.protected_fields = {}, [], []
    return p


def with_status(doc: dict) -> BoardPost:
    p = BoardPost(**doc)
    p.status = compute_status(doc)
    return p


async def get_settings() -> NotifSettings:
    doc = await db.notif_settings.find_one({"key": "main"}, {"_id": 0, "key": 0})
    return NotifSettings(**doc) if doc else NotifSettings()


async def log_activity(admin: dict, action: str, target: str, detail: str = "") -> None:
    await db.admin_logs.insert_one({"id": str(uuid.uuid4()), "admin_id": admin["id"], "admin_email": admin.get("email", ""),
                                    "action": action, "target": target, "detail": detail[:300], "at": datetime.now(timezone.utc)})


async def snapshot(doc: dict, reason: str) -> None:
    await db.notif_history.insert_one({"id": str(uuid.uuid4()), "post_id": doc["id"], "reason": reason, "at": datetime.now(timezone.utc),
                                       "data": {k: v for k, v in doc.items() if k not in ("_id", "source_data")}})


# ---------------- source sync (authorized RSS / Atom feeds only) ----------------

def _text(el, *names) -> str:
    for n in names:
        found = el.find(n)
        if found is not None:
            if found.text:
                return found.text.strip()
            if found.get("href"):
                return found.get("href", "").strip()
    return ""


def parse_feed(xml: bytes) -> list[dict]:
    root = ET.fromstring(xml)
    atom = "{http://www.w3.org/2005/Atom}"
    items = root.findall(".//item") or root.findall(f".//{atom}entry")
    out = []
    for it in items[:100]:
        title = _text(it, "title", f"{atom}title")
        link = _text(it, "link", f"{atom}link")
        desc = re.sub(r"<[^>]+>", " ", unescape(_text(it, "description", f"{atom}summary", f"{atom}content")))
        pub = _text(it, "pubDate", f"{atom}published", f"{atom}updated")
        guid = _text(it, "guid", f"{atom}id") or link or title
        iso = ""
        if pub:
            try:
                iso = parsedate_to_datetime(pub).date().isoformat()
            except (TypeError, ValueError):
                iso = pub[:10] if re.match(r"\d{4}-\d{2}-\d{2}", pub) else ""
        if title:
            out.append({"title": title[:300], "link": link, "description": " ".join(desc.split())[:600], "published": iso, "guid": guid})
    return out


async def _default_board_id() -> str:
    b = await db.boards.find_one({"slug": "exam-notifications"}) or await db.boards.find_one({})
    return b["id"] if b else ""


async def import_item(item: dict, source: dict, auto_publish: bool) -> str:
    """Insert or update one feed item. Returns created | updated | skipped."""
    key = hashlib.sha1(f"{source['id']}|{item['guid']}".encode()).hexdigest()
    existing = await db.board_posts.find_one({"source_key": key})
    mapped = {"title": item["title"], "short_description": item["description"], "release_date": item["published"]}
    now = datetime.now(timezone.utc)
    if existing:
        if not existing.get("sync_enabled", True):
            await db.board_posts.update_one({"id": existing["id"]}, {"$set": {"source_data": item}})
            return "skipped"
        locked = set(existing.get("protected_fields", [])) | set(existing.get("edited_fields", []))
        changes = {k: v for k, v in mapped.items() if v and k not in locked and existing.get(k) != v}
        await db.board_posts.update_one({"id": existing["id"]}, {"$set": {"source_data": item, **({**changes, "updated_at": now} if changes else {})}})
        if changes:
            await snapshot(existing, "sync-update")
        return "updated" if changes else "skipped"
    # Duplicate guard across sources / manual entries: same normalised title already present.
    if await db.board_posts.find_one({"title": {"$regex": f"^{re.escape(item['title'])}$", "$options": "i"}}, {"_id": 1}):
        return "skipped"
    verified = bool(item["title"]) and item["link"].startswith("https://")
    post = BoardPost(
        board_id=source.get("board_id") or await _default_board_id(), category=source.get("default_category") or "Important Updates",
        title=item["title"], org=source.get("name", ""), short_description=item["description"], release_date=item["published"],
        links=[{"type": "Official Website", "title": "Source / official link", "url": item["link"]}] if item["link"].startswith(("http://", "https://")) else [],
        state="published" if auto_publish and verified else "pending", is_new=True, source_id=source["id"], source_key=key, source_data=item,
        slug=await unique_slug(item["title"]),
    )
    await db.board_posts.insert_one(post.model_dump())
    return "created"


async def run_source(source: dict) -> dict:
    settings = await get_settings()
    auto = source.get("auto_publish", False) and not settings.require_approval
    attempts, err, counts = 0, "", {"created": 0, "updated": 0, "skipped": 0}
    for attempts in range(1, 4):
        try:
            async with httpx.AsyncClient(timeout=20, follow_redirects=True, headers={"User-Agent": "ExamNotificationSync/1.0 (+authorized-feed)"}) as client:
                resp = await client.get(source["url"])
            resp.raise_for_status()
            for item in parse_feed(resp.content):
                counts[await import_item(item, source, auto)] += 1
            err = ""
            break
        except Exception as exc:  # retried with backoff; recorded in the sync log
            err = f"{type(exc).__name__}: {str(exc)[:200]}"
            await asyncio.sleep(2 * attempts)
    now = datetime.now(timezone.utc)
    log = {"id": str(uuid.uuid4()), "source_id": source["id"], "source_name": source.get("name", ""), "at": now, "ok": not err,
           "attempts": attempts, **counts, "message": err or f"{counts['created']} new, {counts['updated']} updated"}
    await db.sync_logs.insert_one(log.copy())
    await db.notif_sources.update_one({"id": source["id"]}, {"$set": {"last_run": now, "last_status": "ok" if not err else "failed", "last_error": err}})
    return log


async def sync_loop() -> None:
    """In-process scheduler: every minute, run each enabled source whose interval has elapsed."""
    while True:
        try:
            interval = timedelta(minutes=max(5, (await get_settings()).sync_interval_mins))
            now = datetime.now(timezone.utc)
            async for s in db.notif_sources.find({"enabled": True}, {"_id": 0}):
                last = s.get("last_run")
                if not last or (last.replace(tzinfo=timezone.utc) if last.tzinfo is None else last) + interval <= now:
                    await run_source(s)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.warning("sync loop error: %s", exc)
        await asyncio.sleep(60)
