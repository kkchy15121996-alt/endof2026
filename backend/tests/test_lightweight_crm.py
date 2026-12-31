import pytest
import server


@pytest.mark.asyncio
async def test_journey_beacon_is_db_free(monkeypatch):
    class NoDatabase:
        def __getattr__(self, name):
            raise AssertionError(f"database access attempted: {name}")

    monkeypatch.setattr(server, "db", NoDatabase())

    assert await server.visitor_journey_beacon() == {"ok": True}


@pytest.mark.asyncio
async def test_startup_purge_drops_only_named_telemetry_collections(monkeypatch):
    dropped = []

    class Collection:
        def __init__(self, name):
            self.name = name

        async def drop(self):
            dropped.append(self.name)

    class Database:
        def __getitem__(self, name):
            return Collection(name)

    monkeypatch.setattr(server, "db", Database())
    await server._purge_visitor_telemetry_collections()

    assert dropped == ["visitor_journeys", "raw_page_views"]


def test_google_apps_script_webhook_requires_deployed_exec_url():
    valid = "https://script.google.com/macros/s/Abc_123/exec"
    assert server._validated_google_script_webhook(valid) == valid
    assert server._validated_google_script_webhook("") == ""

    with pytest.raises(ValueError, match="Google Apps Script"):
        server._validated_google_script_webhook("https://example.com/exec")
    with pytest.raises(ValueError, match="Google Apps Script"):
        server._validated_google_script_webhook("https://script.google.com/macros/s/Abc_123/dev")


@pytest.mark.asyncio
async def test_google_sheets_webhook_is_super_admin_only():
    body = server.PublicSiteSettingsUpdate(crm_google_webhook_url="https://script.google.com/macros/s/Abc_123/exec")
    ordinary_admin = {"email": "admin@example.com", "is_verified": True, "email_verified": True}

    with pytest.raises(server.HTTPException) as error:
        await server.update_public_site_settings(body, ordinary_admin)

    assert error.value.status_code == 403


@pytest.mark.asyncio
async def test_public_cache_returns_copies_and_loads_once():
    server._PUBLIC_RESPONSE_CACHE.clear()
    server._PUBLIC_CACHE_LOCKS.clear()
    calls = 0

    async def load():
        nonlocal calls
        calls += 1
        return {"items": ["one"]}

    first = await server._cached_public_payload("test:cache", load)
    first["items"].append("local mutation")
    second = await server._cached_public_payload("test:cache", load)

    assert calls == 1
    assert second == {"items": ["one"]}
    assert server._PUBLIC_CACHE_TTL_SECONDS == 180
