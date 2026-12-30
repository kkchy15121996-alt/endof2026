"""Cookie-session auth: pbkdf2 password hashing, session tokens, current-user dependency."""

import hashlib
import hmac
import os
import re
import secrets
from datetime import date, datetime, timedelta, timezone

from fastapi import HTTPException, Request, Response
from pymongo.errors import DuplicateKeyError

from lib.dates import today_iso
from lib.db import db

COOKIE_NAME = "kr_session"
SESSION_DAYS = 30
_PBKDF2_ITERATIONS = 120_000
SUPER_ADMIN_EMAIL = "kkchy15121996@gmail.com"


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), _PBKDF2_ITERATIONS)
    return f"pbkdf2${_PBKDF2_ITERATIONS}${salt}${digest.hex()}"


def verify_password(password: str, stored: str) -> bool:
    if not isinstance(password, str) or not isinstance(stored, str) or not stored:
        return False
    try:
        password_bytes = password.encode("utf-8")
    except UnicodeEncodeError:
        return False
    try:
        scheme, iterations, salt, digest = stored.split("$")
        if scheme == "pbkdf2":
            calc = hashlib.pbkdf2_hmac("sha256", password_bytes, salt.encode(), int(iterations))
            return hmac.compare_digest(calc.hex(), digest)
    except (ValueError, AttributeError, TypeError, OverflowError):
        pass

    if stored.startswith(("$2a$", "$2b$", "$2y$")):
        bcrypt_password = password_bytes[:72]
        try:
            import bcrypt

            if bcrypt.checkpw(bcrypt_password, stored.encode("ascii")):
                return True
        except Exception:
            pass
        try:
            from passlib.hash import bcrypt as passlib_bcrypt

            clipped_password = bcrypt_password.decode("utf-8", errors="ignore")
            return passlib_bcrypt.verify(clipped_password, stored)
        except Exception:
            return False

    sha256_digest = ""
    salt = ""
    if re.fullmatch(r"[a-fA-F0-9]{64}", stored):
        sha256_digest = stored.lower()
    elif stored.startswith(("sha256$", "sha256:")):
        parts = re.split(r"[$:]", stored)
        sha256_digest = parts[-1].lower()
        salt = parts[1] if len(parts) == 3 else ""
    if sha256_digest:
        candidates = {
            hashlib.sha256(password_bytes).hexdigest(),
            hashlib.sha256(f"{salt}{password}".encode("utf-8")).hexdigest(),
            hashlib.sha256(f"{password}{salt}".encode("utf-8")).hexdigest(),
        }
        if any(hmac.compare_digest(candidate, sha256_digest) for candidate in candidates):
            return True

    try:
        from passlib.context import CryptContext

        context = CryptContext(
            schemes=["bcrypt", "pbkdf2_sha256", "sha256_crypt"],
            deprecated="auto",
        )
        return context.verify(password, stored)
    except Exception:
        return False


async def create_session(user_id: str) -> str:
    token = secrets.token_urlsafe(32)
    await db.sessions.insert_one(
        {"token": token, "user_id": user_id, "created_at": utcnow(),
         "expires_at": utcnow() + timedelta(days=SESSION_DAYS)}
    )
    return token


def set_session_cookie(response: Response, token: str) -> None:
    cross_site = os.getenv("APP_ENV", "").lower() == "production"
    response.set_cookie(
        COOKIE_NAME, token, httponly=True,
        samesite="none" if cross_site else "lax", secure=cross_site,
        max_age=SESSION_DAYS * 86400, path="/",
    )


async def destroy_session(token: str) -> None:
    await db.sessions.delete_one({"token": token})


def session_tokens_from_request(request: Request) -> list[str]:
    tokens: list[str] = []
    authorization = request.headers.get("authorization", "")
    scheme, separator, credential = authorization.partition(" ")
    if separator and scheme.lower() == "bearer" and credential.strip():
        tokens.append(credential.strip())
    cookie_token = request.cookies.get(COOKIE_NAME)
    if cookie_token and cookie_token not in tokens:
        tokens.append(cookie_token)
    return tokens


async def current_user_session(request: Request) -> tuple[dict, str] | None:
    """Return the logged-in user and the matching valid session token, if any."""
    for token in session_tokens_from_request(request):
        session = await db.sessions.find_one({"token": token})
        if not session:
            continue
        expires = session.get("expires_at")
        if expires and expires.replace(tzinfo=timezone.utc) < utcnow():
            await db.sessions.delete_one({"token": token})
            continue
        user = await db.users.find_one({"id": session["user_id"]})
        if user:
            return user, token
    return None


async def current_user(request: Request) -> dict | None:
    """The logged-in user document, or None."""
    session = await current_user_session(request)
    return session[0] if session else None


async def require_user(request: Request) -> dict:
    user = await current_user(request)
    if user is None:
        raise HTTPException(status_code=401, detail="sign in to continue")
    return user


def admin_emails() -> set[str]:
    configured = {e.strip().lower() for e in os.environ.get("ADMIN_EMAILS", "").split(",") if e.strip()}
    return configured | {SUPER_ADMIN_EMAIL}


def role_of(user: dict) -> str:
    # Admin status is tied to both the server allowlist and a verified email, never client input.
    if (
        user.get("email", "").lower() in admin_emails()
        and user.get("is_verified") is True
        and user.get("email_verified") is True
        and user.get("is_active", True) is True
    ):
        return "admin"
    if user.get("partner_id"):
        return "partner"
    return "manager" if user.get("staff_role_id") else "student"


def _saved_portal_role_permissions(settings: dict, role: str) -> dict:
    portal_acl = settings.get("portal_acl")
    if not isinstance(portal_acl, dict):
        return {}
    permissions = portal_acl.get(role)
    return permissions if isinstance(permissions, dict) else {}


async def require_portal_permission(
    user: dict,
    module: str,
    action: str,
    portal_role: str | None = None,
) -> None:
    role = portal_role or user.get("portal_role") or ("partner" if role_of(user) == "partner" else "")
    settings = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "portal_acl": 1}) or {}
    role_permissions = _saved_portal_role_permissions(settings, role)
    module_permissions = role_permissions.get(module)
    if isinstance(module_permissions, dict) and module_permissions.get(action) is False:
        raise HTTPException(status_code=403, detail="This portal action is disabled for your account role")


async def require_any_portal_permission(
    user: dict,
    permissions: list[tuple[str, str]],
    portal_role: str | None = None,
) -> None:
    role = portal_role or user.get("portal_role") or ("partner" if role_of(user) == "partner" else "")
    settings = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "portal_acl": 1}) or {}
    role_permissions = _saved_portal_role_permissions(settings, role)
    if not role_permissions:
        return
    if not any(
        isinstance(role_permissions.get(module), dict)
        and role_permissions[module].get(action) is not False
        for module, action in permissions
    ):
        raise HTTPException(status_code=403, detail="This portal is disabled for your account role")


async def require_admin(request: Request) -> dict:
    user = await require_user(request)
    role = role_of(user)
    if role == "admin":
        return user
    if role != "manager":
        raise HTTPException(status_code=403, detail="admin access only")

    route = request.url.path
    if route.endswith("/access"):
        return user
    if route.endswith("/invoice.pdf"):
        module, action = "gst", "can_export_bills"
    elif "/auth-config" in route or "/payments/settings" in route or "keys" in route:
        module, action = "keys", "can_manage_keys"
    elif request.method == "POST" and "/upload" in route:
        module, action = "media", "can_create"
    elif request.method == "POST" and "/shipping/" in route:
        module, action = "shipping", "can_edit"
    elif "/shipping-status" in route or "/cod-collected" in route:
        module, action = "orders", "can_edit"
    elif request.method == "POST" and ("/cover" in route or "/updates" in route or "/news-quiz" in route):
        module, action = "current-affairs", "can_edit"
    elif "/sync-guardian" in route or "/sync-sarkari" in route:
        module, action = "exam-notifications", "can_edit"
    else:
        module = "overview"
        for fragment, key in (
            ("/customers", "customer-360"), ("/analytics", "analytics"), ("/gst-settings", "gst"),
            ("/exam-eligibility", "exam-notifications"),
            ("/notifications", "exam-notifications"),
            ("/orders", "orders"), ("/payments", "payments"),
            ("/shipping", "shipping"), ("/media", "media"),
            ("/current-affairs", "current-affairs"), ("/questions", "tests"),
            ("/tests", "tests"), ("/mains", "mains-material"),
            ("/materials", "mains-material"), ("/boards", "exam-notifications"),
            ("/board_posts", "exam-notifications"), ("/courses", "courses"),
            ("/products", "store"), ("/site", "theme"), ("/pdf-import", "pdf-converter"),
        ):
            if fragment in route:
                module = key
                break
        action = {"GET": "can_view", "POST": "can_create", "PUT": "can_edit", "PATCH": "can_edit", "DELETE": "can_delete"}.get(request.method, "can_view")

    role_doc = await db.admin_roles.find_one({"id": user["staff_role_id"], "enabled": True})
    permissions = (role_doc or {}).get("permissions", {})
    if not permissions.get(module, {}).get(action, False):
        raise HTTPException(status_code=403, detail="your staff role does not permit this action")
    return user


async def touch_activity(user: dict) -> dict:
    """Advance the daily streak on any authenticated study action."""
    today = today_iso()
    last = user.get("streak_last")
    if last == today:
        return user
    yesterday = (date.fromisoformat(today) - timedelta(days=1)).isoformat()
    streak = user.get("streak_count", 0) + 1 if last == yesterday else 1
    await db.users.update_one(
        {"id": user["id"]}, {"$set": {"streak_last": today, "streak_count": streak}}
    )
    user["streak_last"], user["streak_count"] = today, streak
    return user


async def add_xp(user: dict, amount: int) -> None:
    await db.users.update_one({"id": user["id"]}, {"$inc": {"xp": amount}})


async def seed_admin() -> None:
    """Ensure allowlisted admins are active and apply the configured bootstrap password once."""
    import hashlib
    import uuid
    password = os.environ.get("ADMIN_DEFAULT_PASSWORD") or os.environ.get("ADMIN_PASSWORD", "")
    if not password:
        if admin_emails():
            import logging

            logging.getLogger(__name__).warning(
                "Admin password bootstrap skipped: ADMIN_DEFAULT_PASSWORD/ADMIN_PASSWORD is not configured"
            )
        admin = await db.users.find_one({"email": SUPER_ADMIN_EMAIL})
        fields = {
            "name": "Super Admin",
            "role": "admin",
            "is_admin": True,
            "is_active": True,
            "is_verified": bool((admin or {}).get("is_verified", False)),
            "email_verified": bool((admin or {}).get("email_verified", False)),
        }
        if admin:
            await db.users.update_one({"id": admin["id"]}, {"$set": fields})
        else:
            placeholder = {
                "id": str(uuid.uuid4()),
                "name": "Super Admin",
                "email": SUPER_ADMIN_EMAIL,
                "password_hash": hash_password(secrets.token_urlsafe(48)),
                "created_at": utcnow(),
                **fields,
                "streak_count": 0,
                "streak_last": None,
                "xp": 0,
            }
            try:
                await db.users.insert_one(placeholder)
            except DuplicateKeyError:
                existing = await db.users.find_one({"email": SUPER_ADMIN_EMAIL})
                if not existing:
                    raise
                await db.users.update_one({"id": existing["id"]}, {"$set": fields})
        return
    for email in sorted(admin_emails()):
        fingerprint = hashlib.sha256(f"{email}:{password}".encode()).hexdigest()
        marker = await db.app_settings.find_one({"_id": f"admin_seed:{email}"})
        user = await db.users.find_one({"email": email})
        password_changed = not user or not marker or marker.get("fingerprint") != fingerprint
        if user:
            fields = {
                "role": "admin",
                "is_admin": True,
                "is_active": True,
                "is_verified": True,
                "email_verified": True,
            }
            if email == SUPER_ADMIN_EMAIL:
                fields["name"] = "Super Admin"
            if password_changed:
                fields["password_hash"] = hash_password(password)
                await db.sessions.delete_many({"user_id": user["id"]})
            await db.users.update_one({"id": user["id"]}, {"$set": fields})
        else:
            await db.users.insert_one({
                "id": str(uuid.uuid4()),
                "name": "Super Admin" if email == SUPER_ADMIN_EMAIL else "Admin",
                "email": email,
                "password_hash": hash_password(password), "created_at": utcnow(),
                "role": "admin", "is_admin": True, "is_verified": True,
                "is_active": True, "email_verified": True,
                "streak_count": 0, "streak_last": None, "xp": 0,
            })
        if password_changed:
            await db.app_settings.update_one(
                {"_id": f"admin_seed:{email}"},
                {"$set": {"fingerprint": fingerprint}},
                upsert=True,
            )
