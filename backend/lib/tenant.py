from __future__ import annotations

from urllib.parse import urlparse
from lib.db import db


async def tenant_id_for_host(host: str | None) -> str | None:
    raw = (host or "").strip()
    name = (urlparse(raw).hostname if "://" in raw else raw.split(":", 1)[0]).strip().lower().rstrip(".") if raw else ""
    if name in {"", "localhost", "127.0.0.1", "kapaglobal.in", "www.kapaglobal.in"}:
        return None
    doc = await db.saas_tenants.find_one({"custom_domain": name, "approval_status": "approved", "service_status": "active"}, {"tenant_id": 1})
    if doc:
        return str(doc.get("tenant_id"))
    if name.endswith(".kapaglobal.in"):
        slug = name.split(".", 1)[0]
        doc = await db.saas_tenants.find_one({"slug": slug, "approval_status": "approved", "service_status": "active"}, {"tenant_id": 1})
        return str(doc.get("tenant_id")) if doc else None
    return None


async def content_scope(host: str | None, field: str = "tenant_id") -> dict:
    raw = (host or "").strip()
    name = (urlparse(raw).hostname if "://" in raw else raw.split(":", 1)[0]).strip().lower().rstrip(".") if raw else ""
    if name in {"", "localhost", "127.0.0.1", "kapaglobal.in", "www.kapaglobal.in"}:
        return {}
    doc = await db.saas_tenants.find_one({"custom_domain": name})
    if not doc and name.endswith(".kapaglobal.in"):
        doc = await db.saas_tenants.find_one({"slug": name.split(".", 1)[0]})
    if not doc:
        return {}
    if doc.get("approval_status") != "approved" or doc.get("service_status") != "active":
        return {field: "__tenant_unavailable__"}
    tenant_id = str(doc.get("tenant_id", ""))
    return {"$or": [{field: tenant_id}, {field: {"$exists": False}}]}
