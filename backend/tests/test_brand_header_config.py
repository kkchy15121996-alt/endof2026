from types import SimpleNamespace

import pytest
from pydantic import ValidationError

import lib.site_config as site_config
from models.content import BrandHeaderConfig, SiteSettings


class MemoryCollection:
    def __init__(self) -> None:
        self.docs: dict[str, dict] = {}

    async def find_one(self, query: dict, _: dict) -> dict | None:
        value = self.docs.get(query["key"])
        return value.copy() if value else None

    async def update_one(self, query: dict, update: dict, upsert: bool) -> None:
        key = query["key"]
        if key not in self.docs and not upsert:
            return
        self.docs.setdefault(key, {"key": key}).update(update["$set"])


@pytest.mark.asyncio
async def test_brand_header_is_saved_to_site_config_and_returned(monkeypatch: pytest.MonkeyPatch) -> None:
    settings_collection = MemoryCollection()
    brand_collection = MemoryCollection()
    monkeypatch.setattr(site_config, "db", SimpleNamespace(site_settings=settings_collection, site_config=brand_collection))
    settings = SiteSettings(
        brand_name="KapaNation",
        brand_header_config=BrandHeaderConfig(
            title_text="KapaNation",
            punchline_text="UPSC, made clearer",
            favicon_url="/api/files/brand-icon.png",
        ),
    )

    await site_config.save_site_settings(settings)
    loaded = await site_config.load_site_settings(SiteSettings())

    assert brand_collection.docs["main"]["brand_header_config"]["title_text"] == "KapaNation"
    assert loaded.brand_header_config.favicon_url == "/api/files/brand-icon.png"
    assert loaded.brand_name == "KapaNation"


def test_brand_images_reject_non_web_and_protocol_relative_urls() -> None:
    with pytest.raises(ValidationError):
        BrandHeaderConfig(logo_image_url="javascript:alert(1)")
    with pytest.raises(ValidationError):
        BrandHeaderConfig(favicon_url="//example.com/icon.png")
