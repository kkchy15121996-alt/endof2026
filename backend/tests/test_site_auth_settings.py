import json
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

import server


class MemoryCollection:
    def __init__(self, document=None):
        self.document = document

    async def find_one(self, *_args, **_kwargs):
        return self.document

    async def update_one(self, _query, update, **_kwargs):
        self.document = {**(self.document or {}), **update["$set"]}


def _super_admin():
    return {
        "email": "kkchy15121996@gmail.com",
        "is_verified": True,
        "email_verified": True,
    }


@pytest.mark.asyncio
async def test_auth_integration_secrets_are_saved_but_never_returned(monkeypatch) -> None:
    site_settings = MemoryCollection()
    monkeypatch.setattr(
        server,
        "db",
        SimpleNamespace(
            site_settings=site_settings,
            auth_settings=MemoryCollection(),
            apk_downloads=MemoryCollection(),
        ),
    )
    body = server.PublicSiteSettingsUpdate(auth_integrations={
        "mode": "live",
        "google_login_enabled": True,
        "google_client_id": "web.apps.googleusercontent.com",
        "google_client_secret": "google-secret",
        "sms_api_key": "sms-secret",
        "otp_provider": "Fast2SMS",
        "sms_otp_enabled": True,
    })

    public_response = await server.update_public_site_settings(body, _super_admin())
    saved = site_settings.document["auth_integrations"]
    assert saved["google_client_secret"] == "google-secret"
    assert saved["sms_api_key"] == "sms-secret"
    assert public_response["auth_integrations"]["google_client_id"] == "web.apps.googleusercontent.com"
    assert "google_client_secret" not in str(public_response)
    assert "sms-secret" not in str(public_response)

    admin_response = await server.get_admin_site_settings(_super_admin())
    safe_admin_data = json.loads(admin_response.body)
    assert safe_admin_data["auth_integrations"]["google_client_secret_configured"] is True
    assert safe_admin_data["auth_integrations"]["sms_api_key_configured"] is True
    assert "google-secret" not in admin_response.body.decode()
    assert "sms-secret" not in admin_response.body.decode()


@pytest.mark.asyncio
async def test_auth_integration_updates_preserve_existing_secrets(monkeypatch) -> None:
    site_settings = MemoryCollection({
        "auth_integrations": {
            "mode": "live",
            "google_client_id": "web.apps.googleusercontent.com",
            "google_login_enabled": True,
            "google_client_secret": "keep-this-secret",
            "sms_api_key": "keep-sms-secret",
            "otp_provider": "Fast2SMS",
            "sms_otp_enabled": True,
            "whatsapp_otp_enabled": False,
            "email_otp_enabled": True,
            "email_provider": "SMTP / Gmail App Password",
        },
    })
    monkeypatch.setattr(
        server,
        "db",
        SimpleNamespace(
            site_settings=site_settings,
            auth_settings=MemoryCollection(),
            apk_downloads=MemoryCollection(),
        ),
    )
    body = server.PublicSiteSettingsUpdate(auth_integrations={
        "mode": "live",
        "google_login_enabled": True,
        "google_client_id": "web.apps.googleusercontent.com",
        "google_client_secret": "",
        "sms_api_key": "",
        "otp_provider": "Fast2SMS",
        "sms_otp_enabled": True,
    })

    await server.update_public_site_settings(body, _super_admin())

    assert site_settings.document["auth_integrations"]["google_client_secret"] == "keep-this-secret"
    assert site_settings.document["auth_integrations"]["sms_api_key"] == "keep-sms-secret"


@pytest.mark.asyncio
async def test_first_auth_integration_save_migrates_legacy_provider_secrets(monkeypatch) -> None:
    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.delenv("BREVO_API_KEY", raising=False)
    site_settings = MemoryCollection()
    auth_settings = MemoryCollection({
        "mode": "live",
        "google_enabled": True,
        "google_client_id": "legacy.apps.googleusercontent.com",
        "google_client_secret": "legacy-google-secret",
        "email_otp": True,
        "sms_otp": True,
        "sms": {"provider": "fast2sms", "api_key": "legacy-sms-secret", "sender": "KAPA"},
        "whatsapp": {"provider": "meta", "token": "legacy-wa-secret", "phone_number_id": "123", "template": "otp"},
    })
    monkeypatch.setattr(
        server,
        "db",
        SimpleNamespace(
            site_settings=site_settings,
            auth_settings=auth_settings,
            apk_downloads=MemoryCollection(),
        ),
    )
    body = server.PublicSiteSettingsUpdate(auth_integrations={
        "mode": "live",
        "otp_provider": "Fast2SMS",
        "sms_otp_enabled": True,
    })

    await server.update_public_site_settings(body, _super_admin())

    migrated = site_settings.document["auth_integrations"]
    assert migrated["google_client_id"] == "legacy.apps.googleusercontent.com"
    assert migrated["google_client_secret"] == "legacy-google-secret"
    assert migrated["sms_api_key"] == "legacy-sms-secret"
    assert migrated["whatsapp_api_key"] == "legacy-wa-secret"
    assert migrated["whatsapp_provider"] == "Meta WhatsApp Cloud"


@pytest.mark.asyncio
async def test_auth_integrations_are_super_admin_only(monkeypatch) -> None:
    site_settings = MemoryCollection()
    monkeypatch.setattr(
        server,
        "db",
        SimpleNamespace(
            site_settings=site_settings,
            auth_settings=MemoryCollection(),
            apk_downloads=MemoryCollection(),
        ),
    )
    body = server.PublicSiteSettingsUpdate(auth_integrations={"mode": "live"})

    with pytest.raises(HTTPException) as error:
        await server.update_public_site_settings(
            body,
            {"email": "admin@example.com", "is_verified": True, "email_verified": True},
        )

    assert error.value.status_code == 403
    assert site_settings.document is None
