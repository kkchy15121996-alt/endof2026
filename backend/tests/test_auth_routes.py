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
            self.document.update(update.get("$set", {}))
            for key in update.get("$unset", {}):
                self.document.pop(key, None)


class MemoryRecoveryAttempts:
    def __init__(self):
        self.records = []

    async def insert_one(self, record):
        self.records.append(record)

    async def count_documents(self, query):
        cutoff = query["created_at"]["$gt"]
        return sum(
            record["key"] == query["key"] and record["created_at"] > cutoff
            for record in self.records
        )


class MemorySessions:
    def __init__(self):
        self.deleted_user_ids = []

    async def delete_many(self, query):
        self.deleted_user_ids.append(query["user_id"])


class MemoryCollection:
    def __init__(self):
        self.documents = []

    async def find_one(self, query, *_args, **_kwargs):
        return next((doc for doc in self.documents if all(doc.get(key) == value for key, value in query.items())), None)

    async def insert_one(self, document):
        self.documents.append(dict(document))

    async def update_one(self, query, update, upsert=False, **_kwargs):
        document = await self.find_one(query)
        if not document and upsert:
            document = dict(query)
            document.update(update.get("$setOnInsert", {}))
            self.documents.append(document)
        if document:
            document.update(update.get("$set", {}))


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
@pytest.mark.parametrize("role", ["student", "teacher", "youtuber", "seller", "print_partner", "affiliate"])
async def test_demo_login_creates_isolated_role_session(monkeypatch, role) -> None:
    monkeypatch.delenv("ADMIN_EMAILS", raising=False)
    users = MemoryCollection()
    _patch_auth_dependencies(monkeypatch, users)
    auth_routes.db.partner_teachers = MemoryCollection()
    auth_routes.db.print_partner_applications = MemoryCollection()

    result = await auth_routes.demo_login(_request(), Response(), auth_routes.DemoLoginIn(role=role))

    assert result.token == "test-session-token"
    assert result.user.demo_role == role
    assert result.user.is_admin is False
    assert result.user.role == ("student" if role == "student" else "partner")
    assert users.documents[0]["is_demo"] is True
    assert users.documents[0]["is_admin"] is False
    if role == "print_partner":
        assert auth_routes.db.print_partner_applications.documents[0]["status"] == "approved"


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
async def test_super_admin_login_accepts_legacy_hash_even_if_current_hash_is_malformed(monkeypatch) -> None:
    monkeypatch.delenv("ADMIN_DEFAULT_PASSWORD", raising=False)
    monkeypatch.delenv("ADMIN_PASSWORD", raising=False)
    users = MemoryUsers({
        "id": "admin-id",
        "name": "Old Admin",
        "email": SUPER_ADMIN_EMAIL,
        "password_hash": "malformed-old-hash",
        "hashed_password": hash_password("correct legacy password"),
        "is_active": True,
        "created_at": datetime.now(timezone.utc),
    })
    _patch_auth_dependencies(monkeypatch, users)

    async def seed_admin():
        return None

    monkeypatch.setattr(auth_routes, "seed_admin", seed_admin)
    result = await auth_routes.login(
        UserLogin(email=f" {SUPER_ADMIN_EMAIL.upper()} ", password="correct legacy password"),
        _request(),
        Response(),
    )

    assert result.user.email == SUPER_ADMIN_EMAIL
    assert result.user.name == "Super Admin"
    assert result.user.role == "admin"
    assert users.document["email_verified"] is True


@pytest.mark.asyncio
async def test_super_admin_quick_reset_sets_new_hash_and_clears_existing_sessions(monkeypatch) -> None:
    monkeypatch.setenv("ADMIN_RECOVERY_PIN", "dedicated-admin-recovery-pin-123")
    users = MemoryUsers({
        "id": "admin-id",
        "name": "Old Admin",
        "email": SUPER_ADMIN_EMAIL,
        "password_hash": "malformed-old-hash",
        "hashed_password": "legacy-hash",
        "role": "student",
        "is_active": False,
    })
    attempts = MemoryRecoveryAttempts()
    sessions = MemorySessions()
    _patch_auth_dependencies(monkeypatch, users)
    auth_routes.db.admin_recovery_attempts = attempts
    auth_routes.db.sessions = sessions

    async def seed_admin():
        return None

    monkeypatch.setattr(auth_routes, "seed_admin", seed_admin)
    response = Response()
    result = await auth_routes.reset_admin_password(
        auth_routes.AdminQuickResetIn(
            email=f" {SUPER_ADMIN_EMAIL.upper()} ",
            new_password="new-secure-admin-password",
            recovery_pin="dedicated-admin-recovery-pin-123",
        ),
        _request(),
        response,
    )

    assert result.user.email == SUPER_ADMIN_EMAIL
    assert result.user.role == "admin"
    assert result.token == "test-session-token"
    assert "kr_session=" in response.headers["set-cookie"]
    assert users.document["name"] == "Super Admin"
    assert users.document["role"] == "admin"
    assert users.document["is_admin"] is True
    assert users.document["is_active"] is True
    assert users.document["email_verified"] is True
    assert "hashed_password" not in users.document
    assert auth_routes.verify_password("new-secure-admin-password", users.document["password_hash"])
    assert sessions.deleted_user_ids == ["admin-id"]


@pytest.mark.asyncio
async def test_admin_quick_reset_fails_closed_without_recovery_pin(monkeypatch) -> None:
    monkeypatch.delenv("ADMIN_RECOVERY_PIN", raising=False)
    _patch_auth_dependencies(monkeypatch, MemoryUsers())

    with pytest.raises(HTTPException) as error:
        await auth_routes.reset_admin_password(
            auth_routes.AdminQuickResetIn(
                email=SUPER_ADMIN_EMAIL,
                new_password="new-secure-admin-password",
                recovery_pin="some-recovery-pin-value",
            ),
            _request(),
            Response(),
        )

    assert error.value.status_code == 503
    assert error.value.detail == "Super Admin password recovery is not configured"


@pytest.mark.asyncio
async def test_admin_recovery_limits_attempts_per_client(monkeypatch) -> None:
    _patch_auth_dependencies(monkeypatch, MemoryUsers())
    attempts = MemoryRecoveryAttempts()
    auth_routes.db.admin_recovery_attempts = attempts
    now = datetime.now(timezone.utc)

    for _ in range(5):
        await auth_routes._check_admin_recovery_rate_limit(_request(), now)
    with pytest.raises(HTTPException) as error:
        await auth_routes._check_admin_recovery_rate_limit(_request(), now)

    assert error.value.status_code == 429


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
