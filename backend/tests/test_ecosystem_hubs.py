from types import SimpleNamespace

import pytest
from fastapi import HTTPException

import server


class LeadCollection:
    def __init__(self):
        self.items = []

    async def insert_one(self, item):
        self.items.append(item)


def _hub_settings():
    return {
        brand: {
            "headline": f"{brand} headline",
            "subheadline": "Partner with us",
            "website_url": f"https://{domain}/",
            "reels": [{"title": "Walkthrough", "youtube_id": "abcdefghijk", "caption": "A demo"}],
            "products": [{
                "title": "Featured pack",
                "category": "Books",
                "price": 499,
                "image_url": "https://cdn.example.com/pack.webp",
                "url": f"https://{domain}/item",
                "coin_reward": 20,
            }],
        }
        for brand, domain in (("booksdom", "booksdom.com"), ("kapamart", "kapamart.in"))
    }


def test_ecosystem_hubs_validate_external_urls_and_youtube_ids():
    saved = server._validate_ecosystem_hubs(_hub_settings())
    assert saved["booksdom"]["products"][0]["image_url"] == "https://cdn.example.com/pack.webp"
    assert saved["kapamart"]["reels"][0]["youtube_id"] == "abcdefghijk"

    invalid_media = _hub_settings()
    invalid_media["booksdom"]["products"][0]["image_url"] = "data:image/png;base64,abc"
    with pytest.raises(HTTPException, match="HTTPS URL"):
        server._validate_ecosystem_hubs(invalid_media)

    invalid_video = _hub_settings()
    invalid_video["kapamart"]["reels"][0]["youtube_id"] = "short"
    with pytest.raises(HTTPException, match="11-character"):
        server._validate_ecosystem_hubs(invalid_video)


@pytest.mark.asyncio
async def test_public_site_settings_exposes_both_ecosystem_hubs():
    response = server._public_site_settings_response({})
    assert set(response["ecosystem_hubs"]) == {"booksdom", "kapamart"}
    assert response["ecosystem_hubs"]["booksdom"]["website_url"] == "https://booksdom.com/"
    assert response["ecosystem_hubs"]["kapamart"]["website_url"] == "https://kapamart.in/"


@pytest.mark.asyncio
async def test_ecosystem_lead_submission_saves_new_status(monkeypatch):
    collection = LeadCollection()
    monkeypatch.setattr(server, "db", SimpleNamespace(ecosystem_leads=collection))
    body = server.EcosystemLeadIn(
        brand="booksdom",
        lead_type="franchise",
        name="Asha Partner",
        phone="+91 98765 43210",
        city="Jaipur",
        organization="Local Books",
    )

    result = await server.create_ecosystem_lead(body, user=None)

    assert result["ok"] is True
    assert collection.items[0]["status"] == "New"
    assert collection.items[0]["brand"] == "booksdom"
    assert collection.items[0]["user_id"] == ""


@pytest.mark.asyncio
async def test_ecosystem_hub_settings_are_super_admin_only():
    body = server.PublicSiteSettingsUpdate(ecosystem_hubs={})
    ordinary_admin = {"email": "admin@example.com", "is_verified": True, "email_verified": True}

    with pytest.raises(HTTPException) as error:
        await server.update_public_site_settings(body, ordinary_admin)

    assert error.value.status_code == 403


def test_footer_badge_defaults_and_external_url_validation():
    response = server._public_site_settings_response({})
    badges = response["footer_ecosystem_badges"]
    assert badges["spotlight_enabled"] is True
    assert badges["badges"]["booksdom"]["logo_url"] == "https://booksdom.com/assets/logo.png"
    assert badges["badges"]["kapamart"]["offer"] == "PIN-Code Live • Vendor & Driver Apps"
    assert badges["badges"]["kapaglobal"]["enabled"] is True

    invalid_destination = server.PUBLIC_SITE_SETTINGS_DEFAULTS["footer_ecosystem_badges"]
    invalid_destination = {
        **invalid_destination,
        "badges": {
            **invalid_destination["badges"],
            "booksdom": {**invalid_destination["badges"]["booksdom"], "destination_url": "https://example.com/"},
        },
    }
    with pytest.raises(HTTPException, match="official HTTPS domain"):
        server._validate_footer_ecosystem_badges(invalid_destination)

    invalid_logo = {
        **server.PUBLIC_SITE_SETTINGS_DEFAULTS["footer_ecosystem_badges"],
        "badges": {
            **server.PUBLIC_SITE_SETTINGS_DEFAULTS["footer_ecosystem_badges"]["badges"],
            "kapamart": {**server.PUBLIC_SITE_SETTINGS_DEFAULTS["footer_ecosystem_badges"]["badges"]["kapamart"], "logo_url": "data:image/svg+xml,abc"},
        },
    }
    with pytest.raises(HTTPException, match="logo URL must be HTTPS"):
        server._validate_footer_ecosystem_badges(invalid_logo)
