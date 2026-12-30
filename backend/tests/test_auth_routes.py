from datetime import datetime, timezone
from types import SimpleNamespace

import pytest
from fastapi import HTTPException, Response
from starlette.requests import Request

import routers.auth as auth_routes
from lib.auth import SUPER_ADMIN_EMAIL, hash_password
from models.auth import UserLogin


class MemoryUsers:
    def __init__(self, document=None):
        self.document = document

    async def find_one(self, query, *_args, **_kwargs):
        if self.document and all(self.document.get(key) == value for key, value in query.items()):
            return self.document
        return None

    async def insert_one(self, document):
        self.document = dict(document)

    async def update_one(self, query, update, **_kwargs):
        if self.document and all(self.document.get(key) == value for key, value in query.items()):
            self.document.update(update["$set"])


def _request() -> Request:
    return Request({
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": "POST",
        "scheme": "https",
        "path": "/api/auth/verify-otp",
        "raw_path": b"/api/auth/verify-otp",
        "query_string": b"",
        "headers": [(b"host", b"kapaglobal.in")],
        "client": ("test", 1234),
        "server": ("test", 443),
    })


def _patch_auth_dependencies(monkeypatch, users, mode="live"):
    async def get_config(_db):
        return {"mode": mode, "email_password": True}

    async def no_op(*_args, **_kwargs):
        return None

    async def create_session(_user_id):
        return "test-session-token"

    monkeypatch.setattr(auth_routes, "db", SimpleNamespace(users=users))
    monkeypatch.setattr(auth_routes, "get_auth_config", get_config)
    monkeypatch.setattr(auth_routes, "create_session", create_session)
    monkeypatch.setattr(auth_routes, "_record_auth_event", no_op)
    monkeypatch.setattr(auth_routes, "touch_activity", no_op)
    monkeypatch.setattr(auth_routes, "tenant_id_for_host", no_op)


@pytest.mark.asyncio
async def test_live_super_admin_email_otp_creates_verified_admin(monkeypatch) -> None:
    users = MemoryUsers()
    _patch_auth_dependencies(monkeypatch, users)

    async def verify_otp(_db, channel, target, otp):
        assert (channel, target, otp) == ("email", SUPER_ADMIN_EMAIL, "123456")

    monkeypatch.setattr(auth_routes, "verify_otp", verify_otp)
    result = await auth_routes.verify_auth_otp(
        auth_routes.VerifyOtpIn(channel="email", target=SUPER_ADMIN_EMAIL, otp="123456"),
        _request(),
        Response(),
    )

    assert result.user.email == SUPER_ADMIN_EMAIL
    assert result.user.role == "admin"
    assert result.user.is_admin is True
    assert users.document["role"] == "admin"
    assert users.document["email_verified"] is True


@pytest.mark.asyncio
async def test_sandbox_email_otp_cannot_promote_super_admin(monkeypatch) -> None:
    users = MemoryUsers()
    _patch_auth_dependencies(monkeypatch, users, mode="testing")
    verify_called = False

    async def verify_otp(*_args):
        nonlocal verify_called
        verify_called = True

    monkeypatch.setattr(auth_routes, "verify_otp", verify_otp)

    with pytest.raises(HTTPException) as error:
        await auth_routes.verify_auth_otp(
            auth_routes.VerifyOtpIn(channel="email", target=SUPER_ADMIN_EMAIL, otp="123456"),
            _request(),
            Response(),
        )

    assert error.value.status_code == 403
    assert verify_called is False
    assert users.document is None


@pytest.mark.asyncio
async def test_sandbox_otp_exposes_dev_code_for_students_when_provider_keys_are_missing(monkeypatch) -> None:
    users = MemoryUsers()
    _patch_auth_dependencies(monkeypatch, users, mode="testing")

    async def send_otp(_db, channel, target, _config):
        return {"ok": True, "mode": "testing", "testing_otp": "123456"}

    monkeypatch.setattr(auth_routes, "send_otp", send_otp)
    result = await auth_routes.send_auth_otp(
        auth_routes.SendOtpIn(channel="email", target="student@example.com"),
    )

    assert result["ok"] is True
    assert result["mode"] == "sandbox"
    assert result["dev_otp"] == "123456"
    assert result["message"] == "Sandbox OTP generated"


@pytest.mark.asyncio
async def test_missing_super_admin_is_seeded_before_password_verification(monkeypatch) -> None:
    users = MemoryUsers()
    _patch_auth_dependencies(monkeypatch, users)

    async def seed_admin():
        users.document = {
            "id": "admin-id",
            "name": "Super Admin",
            "email": SUPER_ADMIN_EMAIL,
            "password_hash": "seeded-hash",
            "is_verified": True,
            "email_verified": True,
            "created_at": datetime.now(timezone.utc),
        }

    def verify_password(_password, _stored):
        return True

    monkeypatch.setattr(auth_routes, "seed_admin", seed_admin)
    monkeypatch.setattr(auth_routes, "verify_password", verify_password)
    result = await auth_routes.login(
        UserLogin(email=SUPER_ADMIN_EMAIL, password="configured-admin-password"),
        _request(),
        Response(),
    )

    assert result.user.role == "admin"
    assert users.document["role"] == "admin"
    assert users.document["is_admin"] is True


@pytest.mark.asyncio
async def test_demo_login_creates_only_a_student_account(monkeypatch) -> None:
    monkeypatch.delenv("ADMIN_EMAILS", raising=False)
    users = MemoryUsers()
    _patch_auth_dependencies(monkeypatch, users)
    result = await auth_routes.demo_login(_request(), Response())

    assert result.user.email == "demo@kapaglobal.in"
    assert result.user.name == "Shivam Sharma"
    assert result.user.role == "student"
    assert result.user.is_admin is False
    assert users.document["role"] == "student"
    assert users.document["is_admin"] is False
    assert users.document["is_active"] is True


@pytest.mark.asyncio
async def test_password_login_accepts_legacy_hashed_password_field(monkeypatch) -> None:
    users = MemoryUsers({
        "id": "student-id",
        "name": "Student",
        "email": "student@example.com",
        "hashed_password": hash_password("correct password"),
        "is_verified": True,
        "email_verified": True,
        "created_at": datetime.now(timezone.utc),
    })
    _patch_auth_dependencies(monkeypatch, users)
    result = await auth_routes.login(
        UserLogin(email=" Student@Example.com ", password="correct password"),
        _request(),
        Response(),
    )

    assert result.user.email == "student@example.com"
    assert result.token == "test-session-token"


@pytest.mark.asyncio
async def test_super_admin_wrong_password_returns_clean_401(monkeypatch) -> None:
    monkeypatch.delenv("ADMIN_DEFAULT_PASSWORD", raising=False)
    monkeypatch.delenv("ADMIN_PASSWORD", raising=False)
    users = MemoryUsers({
        "id": "admin-id",
        "name": "Super Admin",
        "email": SUPER_ADMIN_EMAIL,
        "password_hash": hash_password("not-this-password"),
        "is_verified": True,
        "email_verified": True,
        "is_active": True,
        "created_at": datetime.now(timezone.utc),
    })
    _patch_auth_dependencies(monkeypatch, users)

    async def seed_admin():
        return None

    monkeypatch.setattr(auth_routes, "seed_admin", seed_admin)
    with pytest.raises(HTTPException) as error:
        await auth_routes.login(
            UserLogin(email=SUPER_ADMIN_EMAIL, password="wrong-password"),
            _request(),
            Response(),
        )

    assert error.value.status_code == 401
    assert error.value.detail == "Incorrect password. Click Forgot? or use Email OTP to login."


@pytest.mark.asyncio
async def test_super_admin_password_can_match_configured_environment_fallback(monkeypatch) -> None:
    monkeypatch.setenv("ADMIN_DEFAULT_PASSWORD", "configured-admin-password")
    users = MemoryUsers({
        "id": "admin-id",
        "name": "Super Admin",
        "email": SUPER_ADMIN_EMAIL,
        "password_hash": "malformed-legacy-hash",
        "is_verified": True,
        "email_verified": True,
        "is_active": True,
        "created_at": datetime.now(timezone.utc),
    })
    _patch_auth_dependencies(monkeypatch, users)

    async def seed_admin():
        return None

    monkeypatch.setattr(auth_routes, "seed_admin", seed_admin)
    result = await auth_routes.login(
        UserLogin(email=SUPER_ADMIN_EMAIL, password="configured-admin-password"),
        _request(),
        Response(),
    )

    assert result.user.role == "admin"
    assert auth_routes.verify_password("configured-admin-password", users.document["password_hash"])
