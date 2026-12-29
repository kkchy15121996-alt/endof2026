"""Course entitlements + premium AI quota. Granting is idempotent (one doc per user+course)."""

from datetime import datetime, timezone

from fastapi import HTTPException

from lib.auth import role_of
from lib.dates import today_iso
from lib.db import db

FREE_MAINS_PER_DAY = 2
FREE_MENTOR_PER_DAY = 10


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _aware(d: datetime | None) -> datetime | None:
    return d.replace(tzinfo=timezone.utc) if d and d.tzinfo is None else d


def is_valid(ent: dict) -> bool:
    exp = _aware(ent.get("expires_at"))
    return ent.get("status") == "active" and (exp is None or exp > _now())


async def active_course_ids(user: dict | None) -> set[str]:
    if not user:
        return set()
    if role_of(user) == "admin":
        return {c["id"] async for c in db.courses.find({}, {"id": 1})}
    return {e["course_id"] async for e in db.entitlements.find({"user_id": user["id"]}) if is_valid(e)}


async def is_premium(user: dict) -> bool:
    if role_of(user) == "admin":
        return True
    ids = await active_course_ids(user)
    return bool(ids) and await db.courses.count_documents({"id": {"$in": list(ids)}, "includes_premium": True}) > 0


async def grant(user_id: str, course_id: str, kind: str, expires_at: datetime | None, source: str, subscription_id: str = "") -> None:
    await db.entitlements.update_one(
        {"user_id": user_id, "course_id": course_id},
        {"$set": {"kind": kind, "status": "active", "expires_at": expires_at, "subscription_id": subscription_id,
                  "cancelled": False, "updated_at": _now()},
         "$addToSet": {"sources": source}, "$setOnInsert": {"created_at": _now()}},
        upsert=True,
    )


def day_start() -> datetime:
    return datetime.fromisoformat(today_iso()).replace(tzinfo=timezone.utc)


async def usage(user: dict) -> tuple[int, int]:
    start = day_start()
    mains = await db.mains_answers.count_documents({"user_id": user["id"], "submitted_at": {"$gte": start}})
    mentor = await db.mentor_messages.count_documents({"user_id": user["id"], "role": "user", "created_at": {"$gte": start}})
    return mains, mentor


async def require_ai_quota(user: dict, kind: str) -> None:
    """Free accounts get a daily allowance; premium (or admin) is unlimited. 402 when exhausted."""
    if await is_premium(user):
        return
    mains, mentor = await usage(user)
    if kind == "mains" and mains >= FREE_MAINS_PER_DAY:
        raise HTTPException(402, f"Free plan: {FREE_MAINS_PER_DAY} AI evaluations per day. Upgrade to a premium plan for unlimited evaluations.")
    if kind == "mentor" and mentor >= FREE_MENTOR_PER_DAY:
        raise HTTPException(402, f"Free plan: {FREE_MENTOR_PER_DAY} mentor messages per day. Upgrade to a premium plan for unlimited chat.")
