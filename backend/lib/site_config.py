"""Persistence helpers for the public site settings and dedicated brand-header config."""

from lib.db import db
from models.content import SiteSettings


async def load_site_settings(defaults: SiteSettings) -> SiteSettings:
    settings_doc = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "key": 0})
    values = defaults.model_dump()
    if settings_doc:
        values.update(settings_doc)
    brand_doc = await db.site_config.find_one({"key": "main"}, {"_id": 0, "key": 0})
    if brand_doc and isinstance(brand_doc.get("brand_header_config"), dict):
        values["brand_header_config"] = brand_doc["brand_header_config"]
    if brand_doc and isinstance(brand_doc.get("test_ui_config"), dict):
        values["test_ui_config"] = brand_doc["test_ui_config"]
    return SiteSettings(**values)


async def save_site_settings(settings: SiteSettings) -> SiteSettings:
    values = settings.model_dump()
    await db.site_settings.update_one(
        {"key": "main"},
        {"$set": {**values, "key": "main"}},
        upsert=True,
    )
    await db.site_config.update_one(
        {"key": "main"},
        {"$set": {
            "brand_header_config": values["brand_header_config"],
            "test_ui_config": values["test_ui_config"],
        }},
        upsert=True,
    )
    return settings
