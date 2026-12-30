import json
from types import SimpleNamespace

import httpx
import pytest
from fastapi import FastAPI
from pymongo.errors import PyMongoError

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
