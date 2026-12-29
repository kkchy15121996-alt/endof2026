from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

from fastapi import Response
from starlette.requests import Request

import lib.auth as auth
from routers import auth as auth_routes
from lib.auth import set_session_cookie


def _request(headers: list[tuple[bytes, bytes]]) -> Request:
    return Request({
        "type": "http",
        "method": "GET",
        "path": "/api/auth/me",
        "headers": headers,
        "query_string": b"",
        "server": ("testserver", 80),
        "client": ("testclient", 1234),
        "scheme": "http",
    })


def test_production_session_cookie_supports_cross_origin_frontend(
    monkeypatch,
) -> None:
    monkeypatch.setenv("APP_ENV", "production")
    response = Response()

    set_session_cookie(response, "test-token")

    cookie = response.headers["set-cookie"].lower()
    assert "samesite=none" in cookie
    assert "secure" in cookie
    assert "httponly" in cookie


def test_development_session_cookie_remains_localhost_compatible(monkeypatch) -> None:
    monkeypatch.setenv("APP_ENV", "development")
    response = Response()

    set_session_cookie(response, "test-token")

    cookie = response.headers["set-cookie"].lower()
    assert "samesite=lax" in cookie
    assert "secure" not in cookie


async def test_current_user_accepts_bearer_and_cookie_sessions(monkeypatch) -> None:
    user = {"id": "user-1", "name": "Aspirant"}
    sessions = {
        "bearer-token": {"token": "bearer-token", "user_id": "user-1", "expires_at": datetime.now(timezone.utc) + timedelta(days=1)},
        "cookie-token": {"token": "cookie-token", "user_id": "user-1", "expires_at": datetime.now(timezone.utc) + timedelta(days=1)},
    }

    class Sessions:
        async def find_one(self, query):
            return sessions.get(query["token"])

        async def delete_one(self, query):
            sessions.pop(query["token"], None)

    class Users:
        async def find_one(self, query):
            return user if query["id"] == user["id"] else None

    monkeypatch.setattr(auth, "db", SimpleNamespace(sessions=Sessions(), users=Users()))

    bearer_user = await auth.current_user(_request([(b"authorization", b"Bearer bearer-token")]))
    cookie_user = await auth.current_user(_request([(b"cookie", b"kr_session=cookie-token")]))

    assert bearer_user == user
    assert cookie_user == user


async def test_auth_response_returns_user_and_session_token(monkeypatch) -> None:
    async def create_session(user_id: str) -> str:
        assert user_id == "user-1"
        return "issued-token"

    monkeypatch.setattr(auth_routes, "create_session", create_session)
    monkeypatch.setattr(auth_routes, "set_session_cookie", lambda response, token: None)
    doc = {
        "id": "user-1",
        "name": "Aspirant",
        "email": "aspirant@example.com",
        "created_at": datetime.now(timezone.utc),
    }

    result = await auth_routes._auth_response(doc, Response())

    assert result.token == "issued-token"
    assert result.user.id == "user-1"
    assert result.user.email == "aspirant@example.com"
