import json
from copy import deepcopy
from types import SimpleNamespace

import httpx
import pytest
from fastapi import FastAPI
from pymongo.errors import PyMongoError

import lib.auth as auth
import server


@pytest.mark.parametrize(
    ("method", "path", "expected"),
    [
        ("GET", "/api/partner/my-reels", ("sync", "can_view")),
        ("POST", "/api/partner/reels", ("sync", "can_create")),
        ("PUT", "/api/partner/reels/reel-1/quiz", ("quiz", "can_edit")),
        ("POST", "/api/partner/articles", ("blog", "can_create")),
        ("DELETE", "/api/partner/folders/folder-1", ("folders", "can_delete")),
        ("GET", "/api/partner/deals", ("seller-offers", "can_view")),
        ("POST", "/api/partner/deals/import-url", ("seller-offers", "can_create")),
        ("POST", "/api/partner/offer-sync/key", ("seller-offers", "can_edit")),
        ("POST", "/api/partner/tenants", ("storefront", "can_create")),
        ("POST", "/api/reels/reel-1/reply", ("sync", "can_edit")),
    ],
)
def test_partner_routes_map_to_portal_permissions(method: str, path: str, expected: tuple[str, str]) -> None:
    request = server.Request({
        "type": "http",
        "method": method,
        "scheme": "https",
        "path": path,
        "raw_path": path.encode(),
        "query_string": b"",
        "headers": [],
        "server": ("test", 443),
        "client": ("test", 1),
    })

    assert server._partner_request_permission(request) == expected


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


def test_public_site_settings_merge_theme_controls_and_portal_acl_defaults() -> None:
    settings = server._public_site_settings_response({
        "ui_controls": {"nav_offers": False},
        "theme_presets": {
            **deepcopy(server.DEFAULT_THEME_PRESETS),
            "default_id": "apple-glass",
        },
        "portal_acl": {"seller": {"seller-offers": {"can_view": False}}},
    })

    assert settings["ui_controls"]["nav_offers"] is False
    assert settings["ui_controls"]["nav_exams"] is True
    assert settings["theme_presets"]["default_id"] == "apple-glass"
    assert len(settings["theme_presets"]["presets"]) == 7
    assert settings["portal_acl"]["seller"]["seller-offers"]["can_view"] is False
    assert settings["portal_acl"]["partner"]["sync"]["can_view"] is True


def test_theme_preset_validation_requires_enabled_default_and_safe_colors() -> None:
    presets = deepcopy(server.DEFAULT_THEME_PRESETS)
    presets["default_id"] = "apple-glass"

    assert server._validated_theme_presets(presets)["default_id"] == "apple-glass"

    disabled_default = deepcopy(presets)
    disabled_default["presets"][1]["enabled"] = False
    with pytest.raises(server.HTTPException) as exc:
        server._validated_theme_presets(disabled_default)
    assert exc.value.status_code == 422

    invalid_color = deepcopy(presets)
    invalid_color["presets"][0]["primary"] = "url(https://example.com)"
    with pytest.raises(server.HTTPException) as exc:
        server._validated_theme_presets(invalid_color)
    assert exc.value.status_code == 422


@pytest.mark.asyncio
async def test_portal_acl_enforces_saved_permissions_without_breaking_unconfigured_roles(monkeypatch) -> None:
    settings = MemoryCollection({
        "portal_acl": {"seller": {"seller-offers": {"can_create": False}}},
    })
    monkeypatch.setattr(auth, "db", SimpleNamespace(site_settings=settings))

    with pytest.raises(auth.HTTPException) as exc:
        await auth.require_portal_permission(
            {"portal_role": "seller"},
            "seller-offers",
            "can_create",
        )
    assert exc.value.status_code == 403
    await auth.require_portal_permission(
        {"portal_role": "partner"},
        "seller-offers",
        "can_create",
    )


@pytest.mark.asyncio
async def test_admin_server_status_reports_uptime_and_recent_heartbeats(monkeypatch) -> None:
    async def ping(command):
        assert command == "ping"
        return {"ok": 1}

    monkeypatch.setattr(server, "db", SimpleNamespace(command=ping))
    server._KEEP_ALIVE_LOGS.clear()
    server._record_keep_alive("ok", 12.5, "test")

    result = await server.get_admin_server_status(_super_admin())

    assert result["status"] == "online"
    assert result["db_connected"] is True
    assert result["uptime_seconds"] >= 0
    assert result["keep_alive_logs"][0]["source"] == "test"


@pytest.mark.asyncio
async def test_health_endpoint_reports_database_connectivity(monkeypatch) -> None:
    async def ping(command):
        assert command == "ping"
        return {"ok": 1}

    monkeypatch.setattr(server, "db", SimpleNamespace(command=ping))
    transport = httpx.ASGITransport(app=server.app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get("/api/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "db_connected": True}


@pytest.mark.asyncio
async def test_health_endpoint_reports_database_failure_without_leaking_details(monkeypatch) -> None:
    async def ping(_command):
        raise PyMongoError("sensitive connection details")

    monkeypatch.setattr(server, "db", SimpleNamespace(command=ping))
    transport = httpx.ASGITransport(app=server.app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get("/api/health")

    assert response.status_code == 503
    assert response.json() == {
        "status": "degraded",
        "db_connected": False,
        "db_error": "PyMongoError",
    }


@pytest.mark.asyncio
async def test_cors_headers_are_present_on_unhandled_500_responses() -> None:
    app = FastAPI()
    server.install_api_cors_middleware(app)

    @app.get("/failure")
    async def failure():
        raise RuntimeError("backend failure")

    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get(
            "/failure",
            headers={"Origin": "https://preview-123.vercel.app"},
        )

    assert response.status_code == 500
    assert response.headers["access-control-allow-origin"] == "https://preview-123.vercel.app"
    assert response.headers["access-control-allow-credentials"] == "true"
    assert response.json() == {
        "detail": "Internal server error",
        "error_type": "RuntimeError",
    }


@pytest.mark.asyncio
async def test_database_errors_return_retryable_json_with_cors() -> None:
    app = FastAPI()
    app.add_exception_handler(PyMongoError, server.database_error_handler)
    server.install_api_cors_middleware(app)

    @app.get("/database-failure")
    async def database_failure():
        raise PyMongoError("connection details must not be exposed")

    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.get(
            "/database-failure",
            headers={"Origin": "https://kapaglobal.in"},
        )

    assert response.status_code == 503
    assert response.headers["access-control-allow-origin"] == "https://kapaglobal.in"
    assert response.json() == {
        "detail": "Database temporarily unavailable. Please try again shortly."
    }


@pytest.mark.asyncio
async def test_cors_allows_production_and_local_login_origins() -> None:
    app = FastAPI()
    server.install_api_cors_middleware(app)

    @app.get("/login-check")
    async def login_check():
        return {"ok": True}

    transport = httpx.ASGITransport(app=app)
    origins = (
        "https://kapaglobal.in",
        "https://www.kapaglobal.in",
        "http://localhost:3000",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
    )
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        for origin in origins:
            response = await client.get("/login-check", headers={"Origin": origin})
            assert response.status_code == 200
            assert response.headers["access-control-allow-origin"] == origin
            assert response.headers["access-control-allow-credentials"] == "true"


@pytest.mark.asyncio
async def test_cors_preflight_allows_loopback_vite_preview() -> None:
    app = FastAPI()
    server.install_api_cors_middleware(app)

    @app.post("/auth-check")
    async def auth_check():
        return {"ok": True}

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        response = await client.options(
            "/auth-check",
            headers={
                "Origin": "http://127.0.0.1:4173",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type",
            },
        )

    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://127.0.0.1:4173"
    assert "POST" in response.headers["access-control-allow-methods"]


def test_render_deploy_hook_validator_only_accepts_render_deploy_urls() -> None:
    hook = "https://api.render.com/deploy/srv-ab12CD?key=private-token"

    assert server._validated_render_deploy_hook(hook) == hook
    assert server._validated_render_deploy_hook("") is None
    for invalid in (
        "https://evil.example/deploy/srv-ab12?key=token",
        "http://api.render.com/deploy/srv-ab12?key=token",
        "https://api.render.com/deploy/srv-ab12",
        "https://api.render.com/deploy/srv-ab12?key=token&url=https://127.0.0.1",
    ):
        with pytest.raises(ValueError):
            server._validated_render_deploy_hook(invalid)


@pytest.mark.asyncio
async def test_render_hook_is_stored_but_never_returned(monkeypatch) -> None:
    hook = "https://api.render.com/deploy/srv-ab12?key=private-token"
    site_settings = MemoryCollection()
    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.delenv("BREVO_API_KEY", raising=False)
    monkeypatch.setattr(
        server,
        "db",
        SimpleNamespace(
            site_settings=site_settings,
            auth_settings=MemoryCollection(),
            apk_downloads=MemoryCollection(),
        ),
    )

    response = await server.update_public_site_settings(
        server.PublicSiteSettingsUpdate(render_deploy_hook_url=hook),
        _super_admin(),
    )
    admin_response = await server.get_admin_site_settings(_super_admin())
    public_settings = server._public_site_settings_response(site_settings.document)

    assert site_settings.document["render_deploy_hook_url"] == hook
    assert "private-token" not in str(response)
    assert b"private-token" not in admin_response.body
    assert json.loads(admin_response.body)["render_deploy_hook_configured"] is True
    assert "render_deploy_hook_url" not in public_settings


@pytest.mark.asyncio
async def test_render_deploy_uses_saved_hook_without_returning_it(monkeypatch) -> None:
    hook = "https://api.render.com/deploy/srv-ab12?key=private-token"
    monkeypatch.setattr(
        server,
        "db",
        SimpleNamespace(site_settings=MemoryCollection({"render_deploy_hook_url": hook})),
    )
    requested_urls = []

    class FakeResponse:
        is_error = False
        status_code = 202

    class FakeClient:
        def __init__(self, **_kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return None

        async def post(self, url):
            requested_urls.append(url)
            return FakeResponse()

    monkeypatch.setattr(server.httpx, "AsyncClient", FakeClient)
    result = await server.trigger_render_deploy(_super_admin())

    assert requested_urls == [hook]
    assert result == {"ok": True, "message": "Render deploy triggered"}
