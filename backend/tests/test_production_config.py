from types import SimpleNamespace

import pytest

from auth_providers import get_auth_config


class EmptyAuthSettings:
    async def find_one(self, *_args, **_kwargs):
        return None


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
