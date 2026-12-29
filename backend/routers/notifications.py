"""Exam Notification system: public listing/search/details + admin management, categories, settings, sources, sync logs."""

import asyncio
import re
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ValidationError

from lib.auth import current_user, require_admin, role_of
from lib.dates import today_iso
from lib.db import db
from lib.notif import (
    DEFAULT_CATEGORIES, get_settings, import_item, log_activity, public_query, run_source,
    sanitize_html, snapshot, to_public, unique_slug, with_status,
)
from lib.notify import notify_followers
from models.content import (
    Board, BoardPost, NotifCategory, NotifDetail, NotifOverview, NotifPage, NotifSettings, NotifSource, SyncLog,
)

public = APIRouter()
admin = APIRouter(prefix="/admin", dependencies=[Depends(require_admin)])
SORTS = {"newest": [("created_at", -1)], "oldest": [("created_at", 1)], "deadline": [("last_date", 1)], "updated": [("updated_at", -1)]}


@public.get("/boards/exam-notifications/posts")
async def exam_notification_posts():
    board = await db.boards.find_one({"slug": "exam-notifications"}, {"id": 1})
    if not board:
        raise HTTPException(404, "desk not found")
    query = public_query({"board_id": board["id"]})
    docs = await db.board_posts.find(query, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return [to_public(d) for d in docs]
SYSTEM_FIELDS = {"_id", "id", "created_at", "updated_at", "status", "source_data", "source_key", "source_id", "edited_fields"}


def _now() -> datetime:
    return datetime.now(timezone.utc)


# ---------------- public ----------------

@public.get("/notif-categories", response_model=list[NotifCategory])
async def categories():
    return [NotifCategory(**c) for c in await db.notif_categories.find({"enabled": True}, {"_id": 0}).sort("order", 1).to_list(100)]


@public.get("/notif-settings", response_model=NotifSettings)
async def notif_settings():
    return await get_settings()


@public.get("/notifications", response_model=NotifPage)
async def list_notifications(board: str | None = None, q: str | None = None, category: str | None = None, year: int | None = None,
                             status: str | None = None, exam_from: str | None = None, featured: bool | None = None,
                             important: bool | None = None, sort: str = "newest", page: int = 1, size: int | None = None):
    cond: list[dict] = []
    if board:
        b = await db.boards.find_one({"slug": board}, {"id": 1})
        if not b:
            raise HTTPException(404, "desk not found")
        cond.append({"board_id": b["id"]})
    if q:
        rx = {"$regex": re.escape(q.strip()[:80]), "$options": "i"}
        cond.append({"$or": [{"title": rx}, {"org": rx}, {"department": rx}, {"short_description": rx}, {"seo_keywords": rx}, {"post_names": rx}]})
    if category:
        cond.append({"$or": [{"category": category}, {"categories": category}]})
    if year:
        cond.append({"$or": [{"release_date": {"$regex": f"^{year}"}}, {"exam_date": {"$regex": f"^{year}"}}, {"last_date": {"$regex": f"^{year}"}}, {"title": {"$regex": str(year)}}]})
    if exam_from:
        cond.append({"exam_date": {"$gte": exam_from}})
    if featured is not None:
        cond.append({"featured": featured})
    if important is not None:
        cond.append({"important": important})
    settings = await get_settings()
    if settings.hidden_categories:
        cond.append({"category": {"$nin": settings.hidden_categories}})
    query = public_query({"$and": cond} if cond else None)
    if sort == "deadline":
        query["$and"].append({"last_date": {"$gte": today_iso()}})
    size = max(1, min(size or settings.page_size, 50))
    docs = await db.board_posts.find(query, {"_id": 0}).sort(SORTS.get(sort, SORTS["newest"])).to_list(1000)
    items = [to_public(d) for d in docs]
    if status:
        items = [p for p in items if p.status == status]
    total = len(items)
    page = max(1, page)
    return NotifPage(items=items[(page - 1) * size: page * size], total=total, page=page, pages=max(1, -(-total // size)))


@public.get("/notifications/{key}", response_model=NotifDetail)
async def notification_detail(key: str, user: dict | None = Depends(current_user)):
    doc = await db.board_posts.find_one({"$or": [{"id": key}, {"slug": key}]}, {"_id": 0})
    is_admin = bool(user and role_of(user) == "admin")
    if not doc or (not is_admin and not await db.board_posts.find_one(public_query({"id": doc["id"]}), {"_id": 1})):
        raise HTTPException(404, "notification not found")
    board = await db.boards.find_one({"id": doc["board_id"]}, {"_id": 0})
    related = await db.board_posts.find(public_query({"id": {"$ne": doc["id"]}, "$or": [{"category": doc["category"]}, {"org": doc.get("org") or "∅"}]}),
                                        {"_id": 0}).sort("created_at", -1).to_list(6)
    post = with_status(doc) if is_admin else to_public(doc)
    post.links = sorted([lk for lk in post.links if is_admin or (lk.active and lk.visible and lk.url)], key=lambda lk: lk.order)
    return NotifDetail(post=post, board=Board(**board) if board else None, related=[to_public(r) for r in related])


# ---------------- admin: notifications ----------------

def _clean(body: dict, existing: dict | None = None) -> dict:
    data = {k: v for k, v in body.items() if k not in SYSTEM_FIELDS}
    merged = {**(existing or {}), **data}
    if "description_html" in data:
        merged["description_html"] = sanitize_html(data["description_html"])
    for lk in merged.get("links", []) or []:
        if lk.get("url") and not re.match(r"^(https?://|/)", lk["url"]):
            raise HTTPException(422, f"Link '{lk.get('title', '')}' must start with https:// or /")
    try:
        return BoardPost(**merged).model_dump()
    except ValidationError as exc:
        raise HTTPException(422, exc.errors(include_url=False, include_context=False)) from exc


async def _alert_once(doc: dict) -> None:
    if doc.get("state", "published") == "published" and (await db.board_posts.update_one({"id": doc["id"], "alerted": {"$ne": True}}, {"$set": {"alerted": True}})).modified_count:
        asyncio.create_task(notify_followers(doc))


@admin.get("/notifications", response_model=list[BoardPost])
async def admin_list(state: str | None = None, q: str | None = None):
    query: dict = {}
    if state == "scheduled":
        query = {"state": "published", "publish_at": {"$gt": _now()}}
    elif state == "published":
        query = {"$or": [{"state": "published"}, {"state": {"$exists": False}}]}
    elif state:
        query = {"state": state}
    else:
        query = {"state": {"$ne": "trash"}}
    if q:
        query = {"$and": [query, {"title": {"$regex": re.escape(q), "$options": "i"}}]}
    return [with_status(d) for d in await db.board_posts.find(query, {"_id": 0}).sort("updated_at", -1).to_list(1000)]


@admin.post("/notifications", response_model=BoardPost)
async def admin_create(body: dict, user: dict = Depends(require_admin)):
    body.setdefault("state", "draft")
    if not body.get("board_id"):
        b = await db.boards.find_one({"slug": "exam-notifications"}) or await db.boards.find_one({})
        body["board_id"] = b["id"] if b else ""
    doc = _clean(body)
    doc["slug"] = await unique_slug(doc["slug"] or doc["title"])
    await db.board_posts.insert_one(doc.copy())
    await log_activity(user, "create", doc["id"], doc["title"])
    await _alert_once(doc)
    return with_status(doc)


@admin.put("/notifications/{post_id}", response_model=BoardPost)
async def admin_update(post_id: str, body: dict, user: dict = Depends(require_admin)):
    existing = await db.board_posts.find_one({"id": post_id}, {"_id": 0})
    if not existing:
        raise HTTPException(404, "notification not found")
    doc = _clean(body, existing)
    if doc["slug"] != existing.get("slug"):
        doc["slug"] = await unique_slug(doc["slug"] or doc["title"], post_id)
    # Any save in the full editor is an explicit manual override.
    changed = [k for k in doc if k in existing and existing.get(k) != doc.get(k)]
    if existing.get("source_key") or existing.get("source_id"):
        doc["admin_edited"] = True
        doc["edited_fields"] = sorted(set(existing.get("edited_fields", [])) | set(changed))
    doc["updated_at"] = _now()
    await snapshot(existing, "admin-edit")
    await db.board_posts.replace_one({"id": post_id}, doc)
    await log_activity(user, "update", post_id, doc["title"])
    await _alert_once(doc)
    return with_status(doc)


class ActionIn(BaseModel):
    action: str


ACTIONS = {
    "publish": {"state": "published"}, "approve": {"state": "published"}, "unpublish": {"state": "draft"}, "reject": {"state": "rejected"},
    "archive": {"state": "archived"}, "restore": {"state": "draft"}, "trash": {"state": "trash"},
    "feature": {"featured": True}, "unfeature": {"featured": False}, "important": {"important": True}, "unimportant": {"important": False},
    "release_edits": {"edited_fields": []},
}


@admin.post("/notifications/{post_id}/action", response_model=BoardPost)
async def admin_action(post_id: str, body: ActionIn, user: dict = Depends(require_admin)):
    if body.action not in ACTIONS:
        raise HTTPException(422, "unknown action")
    doc = await db.board_posts.find_one_and_update({"id": post_id}, {"$set": {**ACTIONS[body.action], "updated_at": _now()}}, projection={"_id": 0}, return_document=True)
    if not doc:
        raise HTTPException(404, "notification not found")
    await log_activity(user, body.action, post_id, doc["title"])
    await _alert_once(doc)
    return with_status(doc)


@admin.post("/notifications/{post_id}/duplicate", response_model=BoardPost)
async def admin_duplicate(post_id: str, user: dict = Depends(require_admin)):
    src = await db.board_posts.find_one({"id": post_id}, {"_id": 0})
    if not src:
        raise HTTPException(404, "notification not found")
    copy = BoardPost(**{**src, "id": str(uuid.uuid4()), "title": f"{src['title']} (copy)", "state": "draft", "source_key": "", "source_id": "",
                        "source_data": {}, "edited_fields": [], "created_at": _now(), "updated_at": _now(), "slug": await unique_slug(f"{src['title']} copy")})
    await db.board_posts.insert_one(copy.model_dump())
    await log_activity(user, "duplicate", copy.id, src["title"])
    return with_status(copy.model_dump())


@admin.delete("/notifications/{post_id}")
async def admin_delete(post_id: str, user: dict = Depends(require_admin)):
    doc = await db.board_posts.find_one({"id": post_id}, {"state": 1, "title": 1})
    if not doc:
        raise HTTPException(404, "notification not found")
    if doc.get("state") != "trash":
        raise HTTPException(409, "Move it to Trash first — permanent delete only works from Trash")
    await db.board_posts.delete_one({"id": post_id, "state": "trash"})
    await log_activity(user, "delete", post_id, doc.get("title", ""))
    return {"ok": True}


@admin.get("/board-posts/{post_id}", response_model=BoardPost)
async def board_post_get(post_id: str):
    doc = await db.board_posts.find_one({"id": post_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "notification not found")
    return with_status(doc)


@admin.put("/board-posts/{post_id}", response_model=BoardPost)
async def board_post_put(post_id: str, body: dict, user: dict = Depends(require_admin)):
    existing = await db.board_posts.find_one({"id": post_id}, {"_id": 0})
    if not existing:
        raise HTTPException(404, "notification not found")
    doc = _clean(body, existing)
    doc["admin_edited"] = True
    doc["updated_at"] = _now()
    await db.board_posts.replace_one({"id": post_id}, doc)
    await log_activity(user, "update", post_id, doc["title"])
    return with_status(doc)


@admin.patch("/board-posts/{post_id}", response_model=BoardPost)
async def board_post_patch(post_id: str, body: dict, user: dict = Depends(require_admin)):
    existing = await db.board_posts.find_one({"id": post_id}, {"_id": 0})
    if not existing:
        raise HTTPException(404, "notification not found")
    merged = {**existing, **body, "admin_edited": True, "updated_at": _now()}
    await db.board_posts.replace_one({"id": post_id}, merged)
    await log_activity(user, "update", post_id, merged["title"])
    return with_status(merged)


@admin.post("/board-posts", response_model=BoardPost)
async def board_post_create(body: dict, user: dict = Depends(require_admin)):
    if not body.get("board_id"):
        board = await db.boards.find_one({"slug": "exam-notifications"}) or await db.boards.find_one({})
        body["board_id"] = board["id"] if board else ""
    doc = _clean(body)
    doc["id"] = doc.get("id") or str(uuid.uuid4())
    doc["slug"] = await unique_slug(doc.get("slug") or doc["title"])
    doc["admin_edited"] = True
    await db.board_posts.insert_one(doc)
    await log_activity(user, "create", doc["id"], doc["title"])
    return with_status(doc)


@admin.delete("/board-posts/{post_id}")
async def board_post_delete(post_id: str, user: dict = Depends(require_admin)):
    result = await db.board_posts.delete_one({"id": post_id})
    if not result.deleted_count:
        raise HTTPException(404, "notification not found")
    await log_activity(user, "delete", post_id, post_id)
    return {"ok": True}


@admin.get("/notifications-overview", response_model=NotifOverview)
async def overview():
    c = db.board_posts.count_documents
    upcoming = await db.board_posts.find(public_query({"exam_date": {"$gte": today_iso()}}), {"_id": 0}).sort("exam_date", 1).to_list(5)
    recent = await db.board_posts.find({"state": {"$ne": "trash"}}, {"_id": 0}).sort("updated_at", -1).to_list(5)
    last = await db.sync_logs.find_one({}, {"_id": 0}, sort=[("at", -1)])
    return NotifOverview(
        total=await c({"state": {"$ne": "trash"}}), published=await c({"$or": [{"state": "published"}, {"state": {"$exists": False}}]}),
        drafts=await c({"state": "draft"}), pending=await c({"state": "pending"}), archived=await c({"state": "archived"}),
        scheduled=await c({"state": "published", "publish_at": {"$gt": _now()}}), categories=await db.notif_categories.count_documents({}),
        upcoming_exams=[with_status(d) for d in upcoming], recently_updated=[with_status(d) for d in recent],
        last_sync=SyncLog(**last).model_dump(mode="json") if last else None, failed_syncs=await db.sync_logs.count_documents({"ok": False}),
        sources=await db.notif_sources.count_documents({}),
    )


class BulkImport(BaseModel):
    lines: str
    category: str = "Important Updates"


@admin.post("/notifications/bulk-import")
async def bulk_import(body: BulkImport, user: dict = Depends(require_admin)):
    """Manual import: one per line — Title | URL | Organisation. Lands in Pending Approvals."""
    source = {"id": "manual", "name": "", "default_category": body.category}
    counts = {"created": 0, "updated": 0, "skipped": 0}
    for line in body.lines.splitlines()[:200]:
        parts = [p.strip() for p in line.split("|")]
        if not parts[0]:
            continue
        source["name"] = parts[2] if len(parts) > 2 else ""
        item = {"title": parts[0][:300], "link": parts[1] if len(parts) > 1 else "", "description": "", "published": "", "guid": parts[0].lower()}
        counts[await import_item(item, source, auto_publish=False)] += 1
    await log_activity(user, "bulk-import", "manual", str(counts))
    return counts


@admin.get("/notif-activity")
async def activity():
    return await db.admin_logs.find({}, {"_id": 0}).sort("at", -1).to_list(100)


@admin.get("/notifications/{post_id}/history")
async def history(post_id: str):
    return await db.notif_history.find({"post_id": post_id}, {"_id": 0, "data": 0}).sort("at", -1).to_list(50)


# ---------------- admin: categories, settings, sources ----------------

@admin.get("/notif-categories", response_model=list[NotifCategory])
async def admin_categories():
    return [NotifCategory(**c) for c in await db.notif_categories.find({}, {"_id": 0}).sort("order", 1).to_list(200)]


@admin.post("/notif-categories", response_model=NotifCategory)
async def create_category(body: NotifCategory, user: dict = Depends(require_admin)):
    body.slug = body.slug or re.sub(r"[^a-z0-9]+", "-", body.name.lower()).strip("-")
    if await db.notif_categories.find_one({"name": body.name}):
        raise HTTPException(409, "A category with this name exists")
    await db.notif_categories.insert_one(body.model_dump())
    await log_activity(user, "category-create", body.id, body.name)
    return body


@admin.put("/notif-categories/{cat_id}", response_model=NotifCategory)
async def update_category(cat_id: str, body: NotifCategory, user: dict = Depends(require_admin)):
    old = await db.notif_categories.find_one({"id": cat_id})
    if not old:
        raise HTTPException(404, "category not found")
    body.id = cat_id
    await db.notif_categories.replace_one({"id": cat_id}, body.model_dump())
    if old["name"] != body.name:  # rename cascades to notifications + desk boxes
        await db.board_posts.update_many({"category": old["name"]}, {"$set": {"category": body.name}})
        await db.board_posts.update_many({"categories": old["name"]}, {"$set": {"categories.$": body.name}})
        await db.boards.update_many({"categories": old["name"]}, {"$set": {"categories.$": body.name}})
    await log_activity(user, "category-update", cat_id, body.name)
    return body


@admin.delete("/notif-categories/{cat_id}")
async def delete_category(cat_id: str, user: dict = Depends(require_admin)):
    old = await db.notif_categories.find_one({"id": cat_id})
    if not old:
        raise HTTPException(404, "category not found")
    if await db.board_posts.count_documents({"category": old["name"], "state": {"$ne": "trash"}}):
        raise HTTPException(409, "Move its notifications to another category first (or disable the category)")
    await db.notif_categories.delete_one({"id": cat_id})
    await log_activity(user, "category-delete", cat_id, old["name"])
    return {"ok": True}


@admin.put("/notif-settings", response_model=NotifSettings)
async def save_settings(body: NotifSettings, user: dict = Depends(require_admin)):
    await db.notif_settings.update_one({"key": "main"}, {"$set": {**body.model_dump(), "key": "main"}}, upsert=True)
    await log_activity(user, "settings", "notif-settings")
    return body


@admin.get("/notif-sources", response_model=list[NotifSource])
async def sources():
    return [NotifSource(**s) for s in await db.notif_sources.find({}, {"_id": 0}).to_list(100)]


@admin.post("/notif-sources", response_model=NotifSource)
async def create_source(body: NotifSource, user: dict = Depends(require_admin)):
    if not body.url.startswith("https://"):
        raise HTTPException(422, "Feed URL must be https://")
    if "sarkariresult" in body.url.lower():
        raise HTTPException(422, "sarkariresult.com publishes no authorized feed/API — add an official or licensed RSS/Atom feed instead")
    await db.notif_sources.insert_one(body.model_dump())
    await log_activity(user, "source-create", body.id, body.url)
    return body


@admin.put("/notif-sources/{source_id}", response_model=NotifSource)
async def update_source(source_id: str, body: NotifSource):
    old = await db.notif_sources.find_one({"id": source_id}, {"_id": 0})
    if not old:
        raise HTTPException(404, "source not found")
    doc = {**body.model_dump(), "id": source_id, "last_run": old.get("last_run"), "last_status": old.get("last_status", ""), "last_error": old.get("last_error", "")}
    await db.notif_sources.replace_one({"id": source_id}, doc)
    return NotifSource(**doc)


@admin.delete("/notif-sources/{source_id}")
async def delete_source(source_id: str):
    await db.notif_sources.delete_one({"id": source_id})
    return {"ok": True}


@admin.post("/notif-sources/{source_id}/sync", response_model=SyncLog)
async def sync_now(source_id: str, user: dict = Depends(require_admin)):
    s = await db.notif_sources.find_one({"id": source_id}, {"_id": 0})
    if not s:
        raise HTTPException(404, "source not found")
    log = await run_source(s)
    await log_activity(user, "sync", source_id, log["message"])
    return SyncLog(**log)


@admin.get("/sync-logs", response_model=list[SyncLog])
async def sync_logs():
    return [SyncLog(**d) for d in await db.sync_logs.find({}, {"_id": 0}).sort("at", -1).to_list(100)]


async def ensure_defaults() -> None:
    """Idempotent: default categories + publish state/slug backfill for older desk posts."""
    for i, name in enumerate(DEFAULT_CATEGORIES):
        if not await db.notif_categories.find_one({"name": name}):
            await db.notif_categories.insert_one(NotifCategory(name=name, slug=re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-"), order=i).model_dump())
    async for p in db.board_posts.find({"$or": [{"slug": {"$in": ["", None]}}, {"slug": {"$exists": False}}]}, {"id": 1, "title": 1}):
        await db.board_posts.update_one({"id": p["id"]}, {"$set": {"slug": await unique_slug(p["title"], p["id"])}})
    await db.board_posts.update_many({"state": {"$exists": False}}, {"$set": {"state": "published", "alerted": True}})
