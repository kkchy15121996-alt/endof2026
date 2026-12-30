from types import SimpleNamespace

import pytest

from auth_providers import get_auth_config


class EmptyAuthSettings:
    async def find_one(self, *_args, **_kwargs):
        return None


class OneDocumentCollection:
    def __init__(self, document):
        self.document = document

    async def find_one(self, *_args, **_kwargs):
        return self.document


class NonTruthinessCollection(OneDocumentCollection):
    def __bool__(self):
        raise NotImplementedError("Collection truthiness is not supported")


@pytest.mark.asyncio
async def test_production_auth_defaults_use_environment_smtp(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("SMTP_HOST", "smtp.example.test")
    monkeypatch.setenv("SMTP_PORT", "587")
    monkeypatch.setenv("SMTP_USER", "mailer@example.test")
    monkeypatch.setenv("SMTP_PASS", "test-only-secret")
    monkeypatch.setenv("FROM_EMAIL", "mailer@example.test")
    monkeypatch.setenv("FROM_NAME", "Test Brand")

    config = await get_auth_config(SimpleNamespace(auth_settings=EmptyAuthSettings()))

    assert config["mode"] == "live"
    assert config["email_otp"] is True
    assert config["email_enabled"] is True
    assert config["welcome_email"] is True
    assert config["smtp"]["host"] == "smtp.example.test"
    assert config["smtp"]["pass"] == "test-only-secret"


@pytest.mark.asyncio
async def test_site_auth_integrations_configure_google_and_otp_providers(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("APP_ENV", "development")
    for variable in ("BREVO_API_KEY", "SMTP_HOST", "SMTP_PORT", "SMTP_USER", "SMTP_PASS", "EMAIL_FROM"):
        monkeypatch.delenv(variable, raising=False)
    integrations = {
        "mode": "test",
        "google_login_enabled": True,
        "google_client_id": "client.apps.googleusercontent.com",
        "google_client_secret": "server-only-secret",
        "otp_provider": "Fast2SMS",
        "sms_api_key": "fast2sms-key",
        "sms_sender_id": "KAPA",
        "sms_otp_enabled": True,
        "whatsapp_otp_enabled": False,
        "email_otp_enabled": True,
        "email_provider": "Resend API",
        "resend_api_key": "resend-key",
    }
    db = SimpleNamespace(
        auth_settings=EmptyAuthSettings(),
        site_settings=OneDocumentCollection({"auth_integrations": integrations}),
    )

    config = await get_auth_config(db)

    assert config["mode"] == "testing"
    assert config["google_enabled"] is True
    assert config["google_client_id"] == "client.apps.googleusercontent.com"
    assert config["google_client_secret"] == "server-only-secret"
    assert config["sms_otp"] is True
    assert config["sms"]["provider"] == "fast2sms"
    assert config["sms"]["api_key"] == "fast2sms-key"
    assert config["email_provider"] == "Resend API"
    assert config["resend_api_key"] == "resend-key"


@pytest.mark.asyncio
async def test_auth_config_checks_site_settings_collection_by_none(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_ENV", "development")
    db = SimpleNamespace(
        auth_settings=EmptyAuthSettings(),
        site_settings=NonTruthinessCollection({"auth_integrations": {"mode": "test"}}),
    )

    config = await get_auth_config(db)

    assert config["mode"] == "testing"


@pytest.mark.asyncio
async def test_google_client_id_can_fall_back_to_backend_environment(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "env-client.apps.googleusercontent.com")

    config = await get_auth_config(SimpleNamespace(auth_settings=EmptyAuthSettings()))

    assert config["google_client_id"] == "env-client.apps.googleusercontent.com"


@pytest.mark.asyncio
async def test_production_never_uses_admin_sandbox_mode(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.delenv("BREVO_API_KEY", raising=False)
    db = SimpleNamespace(
        auth_settings=EmptyAuthSettings(),
        site_settings=OneDocumentCollection({"auth_integrations": {"mode": "test"}}),
    )

    config = await get_auth_config(db)

    assert config["mode"] == "live"


@pytest.mark.asyncio
async def test_brevo_api_key_enables_live_email_outside_production(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.setenv("BREVO_API_KEY", "test-brevo-key")
    monkeypatch.delenv("SMTP_USER", raising=False)
    monkeypatch.delenv("SMTP_PASS", raising=False)

    class TestingAuthSettings:
        async def find_one(self, *_args, **_kwargs):
            return {"mode": "testing"}

    config = await get_auth_config(SimpleNamespace(auth_settings=TestingAuthSettings()))

    assert config["mode"] == "live"
