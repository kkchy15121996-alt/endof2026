"""Persist authenticated customer engagement events."""

import uuid
from datetime import datetime, timezone

from lib.db import db


async def record_activity(user_id: str, event_type: str, page: str, metadata: dict | None = None) -> None:
    now = datetime.now(timezone.utc)
    await db.user_activities.insert_one({
        "id": str(uuid.uuid4()),
        "user_id": user_id,
        "event_type": event_type[:60],
        "page": page[:300],
        "duration_seconds": 0,
        "metadata": {str(k)[:40]: str(v)[:300] for k, v in (metadata or {}).items()},
        "created_at": now,
    })
    await db.users.update_one({"id": user_id}, {"$set": {"last_seen_at": now, "last_active_page": page[:300]}})
