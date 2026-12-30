import hashlib
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import bcrypt
from passlib.context import CryptContext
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


def test_admin_role_requires_allowlisted_verified_email(monkeypatch) -> None:
    monkeypatch.setenv("ADMIN_EMAILS", "admin@example.com")

    assert auth.role_of({
        "email": "admin@example.com",
        "is_verified": True,
        "email_verified": True,
    }) == "admin"
    assert auth.role_of({
        "email": "admin@example.com",
        "is_verified": False,
        "email_verified": False,
    }) == "student"
    assert auth.role_of({
        "email": "other@example.com",
        "is_verified": True,
        "email_verified": True,
    }) == "student"
    assert auth.SUPER_ADMIN_EMAIL in auth.admin_emails()
    assert auth.role_of({
        "email": auth.SUPER_ADMIN_EMAIL,
        "is_verified": True,
        "email_verified": True,
    }) == "admin"
    assert auth.role_of({
        "email": auth.SUPER_ADMIN_EMAIL,
        "is_verified": True,
        "email_verified": True,
        "is_active": False,
    }) == "student"


def test_verify_password_handles_legacy_bcrypt_sha256_and_passlib_hashes() -> None:
    password = "long-password-" + ("é" * 40)
    bcrypt_hash = bcrypt.hashpw(password.encode("utf-8")[:72], bcrypt.gensalt()).decode()
    sha256_hash = hashlib.sha256(password.encode("utf-8")).hexdigest()
    passlib_hash = CryptContext(schemes=["pbkdf2_sha256"]).hash(password)

    assert auth.verify_password(password, bcrypt_hash)
    assert not auth.verify_password("different-password", bcrypt_hash)
    assert auth.verify_password(password, sha256_hash)
    assert auth.verify_password(password, f"sha256$salt${hashlib.sha256(('salt' + password).encode()).hexdigest()}")
    assert auth.verify_password(password, passlib_hash)
    assert not auth.verify_password(password, "malformed-hash")


async def test_seed_admin_uses_configured_password_and_sets_verified_admin_fields(
    monkeypatch,
) -> None:
    email = "admin@example.com"
    password = "test-only-generated-secret"
    monkeypatch.setenv("ADMIN_EMAILS", email)
    monkeypatch.delenv("ADMIN_DEFAULT_PASSWORD", raising=False)
    monkeypatch.setenv("ADMIN_PASSWORD", password)
    inserted_users = []
    settings = {}

    class Users:
        async def find_one(self, _query):
            return None

        async def insert_one(self, document):
            inserted_users.append(document)

    class Settings:
        async def find_one(self, query):
            return settings.get(query["_id"])

        async def update_one(self, query, update, upsert=False):
            settings[query["_id"]] = update["$set"]

    class Sessions:
        async def delete_many(self, _query):
            return None

    monkeypatch.setattr(
        auth,
        "db",
        SimpleNamespace(users=Users(), app_settings=Settings(), sessions=Sessions()),
    )

    await auth.seed_admin()

    seeded = inserted_users[0]
    assert seeded["role"] == "admin"
    assert seeded["is_admin"] is True
    assert seeded["is_active"] is True
    assert seeded["is_verified"] is True
    assert seeded["email_verified"] is True
    assert auth.verify_password(password, seeded["password_hash"])
    assert auth.role_of(seeded) == "admin"
    assert any(user["email"] == auth.SUPER_ADMIN_EMAIL for user in inserted_users)


async def test_seed_admin_creates_unverified_super_admin_placeholder_without_password(
    monkeypatch,
) -> None:
    monkeypatch.delenv("ADMIN_PASSWORD", raising=False)
    monkeypatch.delenv("ADMIN_DEFAULT_PASSWORD", raising=False)
    monkeypatch.delenv("ADMIN_EMAILS", raising=False)
    document = None

    class Users:
        async def find_one(self, _query):
            return document

        async def insert_one(self, value):
            nonlocal document
            document = dict(value)

        async def update_one(self, _query, update):
            document.update(update["$set"])

    monkeypatch.setattr(auth, "db", SimpleNamespace(users=Users()))

    await auth.seed_admin()

    assert document["email"] == auth.SUPER_ADMIN_EMAIL
    assert document["name"] == "Super Admin"
    assert document["role"] == "admin"
    assert document["is_admin"] is True
    assert document["is_active"] is True
    assert document["is_verified"] is False
    assert document["email_verified"] is False
    assert auth.role_of(document) == "student"


async def test_me_returns_the_valid_session_token_and_admin_fields(monkeypatch) -> None:
    monkeypatch.setenv("ADMIN_EMAILS", "admin@example.com")
    doc = {
        "id": "admin-1",
        "name": "Admin",
        "email": "admin@example.com",
        "is_verified": True,
        "email_verified": True,
        "created_at": datetime.now(timezone.utc),
    }

    async def current_session(_request):
        return doc, "valid-session-token"

    monkeypatch.setattr(auth_routes, "current_user_session", current_session)

    result = await auth_routes.me(_request([]))

    assert result is not None
    assert result.token == "valid-session-token"
    assert result.user.email == "admin@example.com"
    assert result.user.role == "admin"
    assert result.user.is_admin is True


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
