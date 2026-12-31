"""Auth routes: signup / login / logout / me — httpOnly cookie sessions."""

import hashlib
import logging
import os
import secrets
import uuid
from html import escape
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pymongo.errors import DuplicateKeyError, PyMongoError

from lib.auth import (
    COOKIE_NAME,
    SUPER_ADMIN_EMAIL,
    admin_emails,
    add_xp,
    create_session,
    current_user,
    current_user_session,
    destroy_session,
    hash_password,
    require_user,
    role_of,
    seed_admin,
    session_tokens_from_request,
    set_session_cookie,
    touch_activity,
    verify_password,
)
from lib.db import db
from lib.tenant import tenant_id_for_host
from emailer import send_email
from models.auth import AuthResponse, ForgotPassword, PasswordChange, ResetPassword, UserCreate, UserLogin, UserOut
from pydantic import BaseModel, EmailStr, Field
from auth_providers import get_auth_config, send_otp, verify_otp

router = APIRouter(prefix="/auth")
logger = logging.getLogger(__name__)
RESET_MINUTES = 30


class SendOtpIn(BaseModel):
    channel: str
    target: str


class VerifyOtpIn(BaseModel):
    channel: str
    target: str
    otp: str
    name: str = ""
    student_referral_code: str = ""


class GoogleAuthIn(BaseModel):
    credential: str = ""


class AdminQuickResetIn(BaseModel):
    email: EmailStr
    new_password: str = Field(min_length=8, max_length=128)
    recovery_pin: str = Field(min_length=1, max_length=256)


class DemoLoginIn(BaseModel):
    role: str = Field(
        default="student",
        pattern=r"^(student|teacher|youtuber|seller|print_partner|affiliate)$",
    )


DEMO_STUDENT_EMAIL = "demo@kapaglobal.in"
DEMO_STUDENT_NAME = "Shivam Sharma"
DEMO_ROLE_CONFIG = {
    "student": {"name": DEMO_STUDENT_NAME, "email": DEMO_STUDENT_EMAIL, "partner_type": ""},
    "teacher": {"name": "Dr. R.K. Sharma Academy", "email": "demo-teacher@demo.kapaglobal.in", "partner_type": "partner"},
    "youtuber": {"name": "Exam Crackers Official", "email": "demo-youtuber@demo.kapaglobal.in", "partner_type": "partner"},
    "seller": {"name": "BooksDum Demo Seller", "email": "demo-seller@demo.kapaglobal.in", "partner_type": "seller"},
    "print_partner": {"name": "Apex Coaching & Publication Press", "email": "demo-print@demo.kapaglobal.in", "partner_type": "partner"},
    "affiliate": {"name": "Priya Study Vlogs", "email": "demo-creator@demo.kapaglobal.in", "partner_type": "affiliate"},
}


async def _record_auth_event(user: dict, event_type: str, request: Request) -> None:
    now = datetime.now(timezone.utc)
    try:
        await db.user_activities.insert_one({
            "id": str(uuid.uuid4()), "user_id": user["id"], "event_type": event_type,
            "page": "/login", "duration_seconds": 0,
            "metadata": {"user_agent": request.headers.get("user-agent", "")[:300]},
            "created_at": now,
        })
        await db.users.update_one({"id": user["id"]}, {"$set": {"last_login_at": now, "last_seen_at": now}})
    except PyMongoError:
        logger.exception("Failed to record authentication activity for user %s", user.get("id"))


async def _touch_auth_activity(user: dict) -> None:
    try:
        await touch_activity(user)
    except PyMongoError:
        logger.exception("Failed to update study activity for user %s", user.get("id"))


async def ensure_demo_student() -> dict:
    if DEMO_STUDENT_EMAIL in admin_emails():
        raise RuntimeError("Demo student email cannot be configured as an admin")
    user = await db.users.find_one({"email": DEMO_STUDENT_EMAIL})
    if user:
        return user
    user = {
        "id": str(uuid.uuid4()),
        "name": DEMO_STUDENT_NAME,
        "email": DEMO_STUDENT_EMAIL,
        "password_hash": hash_password(secrets.token_urlsafe(32)),
        "created_at": datetime.now(timezone.utc),
        "role": "student",
        "is_admin": False,
        "is_active": True,
        "is_verified": True,
        "email_verified": True,
        "streak_count": 0,
        "streak_last": None,
        "xp": 0,
    }
    try:
        await db.users.insert_one(user)
    except DuplicateKeyError:
        user = await db.users.find_one({"email": DEMO_STUDENT_EMAIL})
        if not user:
            raise
    return user


@router.post("/send-otp")
async def send_auth_otp(body: SendOtpIn):
    config = await get_auth_config(db)
    channel = body.channel.lower()
    target = body.target.strip().lower() if channel == "email" else body.target.strip()
    if config.get("mode") == "testing":
        if channel == "email" and target.lower() == SUPER_ADMIN_EMAIL:
            raise HTTPException(503, "Super Admin OTP requires live email delivery")
        if channel in {"sms", "whatsapp"}:
            linked_user = await db.users.find_one({"mobile": target})
            if linked_user and role_of(linked_user) == "admin":
                raise HTTPException(503, "Admin OTP requires live delivery")
    enabled = {
        "email": config.get("email_otp", True),
        "sms": config.get("sms_otp", True),
        "whatsapp": config.get("whatsapp_otp", True),
    }
    if not enabled.get(channel, False) and config.get("mode") != "testing":
        raise HTTPException(403, f"{body.channel} OTP is disabled")
    result = await send_otp(db, channel, target, config)
    if result.get("mode") in {"testing", "sandbox"} and result.get("testing_otp"):
        result["dev_otp"] = result["testing_otp"]
        result["mode"] = "sandbox"
        result["message"] = "Sandbox OTP generated"
    return result


@router.post("/verify-otp", response_model=AuthResponse)
async def verify_auth_otp(body: VerifyOtpIn, request: Request, response: Response):
    channel = body.channel.lower()
    target = body.target.strip().lower() if channel == "email" else body.target.strip()
    config = await get_auth_config(db)
    super_admin_otp = channel == "email" and target == SUPER_ADMIN_EMAIL
    if config.get("mode") == "testing":
        if super_admin_otp:
            raise HTTPException(403, "Super Admin OTP verification requires live email delivery")
        if channel in {"sms", "whatsapp"}:
            linked_user = await db.users.find_one({"mobile": target})
            if linked_user and role_of(linked_user) == "admin":
                raise HTTPException(403, "Admin OTP verification requires live delivery")
    await verify_otp(db, channel, target, body.otp)
    lookup = {"email": target} if channel == "email" else {"mobile": target}
    doc = await db.users.find_one(lookup)
    created_new = False
    if not doc:
        tenant_id = await tenant_id_for_host(request.headers.get("origin") or request.headers.get("x-tenant-host") or request.headers.get("host"))
        doc = {
            "id": str(uuid.uuid4()),
            "name": body.name.strip() or ("Aspirant"),
            "email": target if channel == "email" else f"{channel}-{target}@local.invalid",
            "mobile": target if channel in {"sms", "whatsapp"} else "",
            "password_hash": "",
            "created_at": datetime.now(timezone.utc),
            "signup_source": {"email": "Email OTP", "sms": "Mobile OTP", "whatsapp": "WhatsApp OTP"}.get(channel, "OTP"),
            "is_verified": True,
            "email_verified": channel == "email",
            "role": "student",
            "is_admin": False,
            "is_active": True,
            "streak_count": 0,
            "streak_last": None,
            "xp": 0,
            "student_referral_code": f"KG{uuid.uuid4().hex[:8].upper()}",
        }
        inviter = await db.users.find_one({"student_referral_code": body.student_referral_code.strip().upper()[:32], "is_active": True}, {"_id": 0, "id": 1}) if body.student_referral_code.strip() else None
        if inviter and str(inviter.get("id")) != str(doc["id"]):
            doc["referred_by_student_code"] = body.student_referral_code.strip().upper()[:32]
        if super_admin_otp:
            doc.update({
                "name": body.name.strip() or "Super Admin",
                "password_hash": hash_password(secrets.token_urlsafe(32)),
                "role": "admin",
                "is_admin": True,
                "is_active": True,
                "is_verified": True,
                "email_verified": True,
            })
        if tenant_id: doc["tenant_id"] = tenant_id
        try:
            await db.users.insert_one(doc)
            created_new = True
        except DuplicateKeyError:
            doc = await db.users.find_one(lookup)
            if not doc:
                raise
            if super_admin_otp:
                verified_fields = {
                    "is_verified": True,
                    "email_verified": True,
                    "role": "admin",
                    "is_admin": True,
                    "is_active": True,
                }
                await db.users.update_one({"id": doc["id"]}, {"$set": verified_fields})
                doc.update(verified_fields)
    else:
        verified_fields = {"is_verified": True}
        if channel == "email":
            verified_fields["email_verified"] = True
        if super_admin_otp:
            verified_fields.update({
                "role": "admin",
                "is_admin": True,
                "is_active": True,
            })
        await db.users.update_one({"id": doc["id"]}, {"$set": verified_fields})
        doc.update(verified_fields)
    if doc.get("is_active", True) is not True and not super_admin_otp:
        raise HTTPException(status_code=403, detail="This account is inactive")
    if created_new and doc.get("referred_by_student_code"):
        referrer = await db.users.find_one({"student_referral_code": doc["referred_by_student_code"], "id": {"$ne": doc["id"]}}, {"_id": 0, "id": 1})
        settings = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "tax_rules.referral_reward_coins": 1}) or {}
        reward = max(0, min(100000, int(((settings.get("tax_rules") or {}).get("referral_reward_coins", 100)))))
        if referrer and reward:
            row = {"id": str(uuid.uuid4()), "referred_user_id": doc["id"], "referrer_user_id": referrer["id"], "code": doc["referred_by_student_code"], "coins": reward, "created_at": datetime.now(timezone.utc)}
            try:
                await db.student_referrals.insert_one(row)
                from routers.coins import _award
                await _award(str(referrer["id"]), reward, "Student referral signup", "referral_signup", f"student-referral:{doc['id']}:referrer")
                await _award(str(doc["id"]), reward, "Student referral signup", "referral_signup", f"student-referral:{doc['id']}:invitee")
            except DuplicateKeyError:
                pass
    await _record_auth_event(doc, "login", request)
    return await _auth_response(doc, response)


@router.post("/google", response_model=AuthResponse)
async def google_auth(body: GoogleAuthIn, request: Request, response: Response):
    config = await get_auth_config(db)
    if not config.get("google_enabled", True):
        raise HTTPException(403, "Google login is disabled")
    if config.get("mode", "testing") == "testing":
        email = "test@gmail.com"
        name = "Google Test User"
        email_verified = False
    else:
        if not config.get("google_client_id"):
            raise HTTPException(503, "Google Client ID is not configured")
        if not body.credential:
            raise HTTPException(422, "Google credential is required")
        import httpx
        try:
            async with httpx.AsyncClient(timeout=15) as client:
                token_response = await client.get("https://oauth2.googleapis.com/tokeninfo", params={"id_token": body.credential})
        except httpx.HTTPError as exc:
            raise HTTPException(502, "Google credential verification is unavailable") from exc
        if token_response.is_error:
            raise HTTPException(401, "Invalid Google credential")
        claims = token_response.json()
        if claims.get("aud") != config["google_client_id"]:
            raise HTTPException(401, "Google credential audience mismatch")
        email = str(claims.get("email", "")).lower()
        name = str(claims.get("name", "") or "Google User")
        email_verified = str(claims.get("email_verified", "")).lower() == "true"
        if not email:
            raise HTTPException(401, "Google credential has no email")
    doc = await db.users.find_one({"email": email})
    if not doc:
        tenant_id = await tenant_id_for_host(request.headers.get("origin") or request.headers.get("x-tenant-host") or request.headers.get("host"))
        doc = {"id": str(uuid.uuid4()), "name": name, "email": email, "password_hash": "", "created_at": datetime.now(timezone.utc), "signup_source": "Google", "is_verified": email_verified, "email_verified": email_verified, "is_active": True, "streak_count": 0, "streak_last": None, "xp": 0}
        if tenant_id: doc["tenant_id"] = tenant_id
        await db.users.insert_one(doc)
    elif email_verified:
        await db.users.update_one(
            {"id": doc["id"]},
            {"$set": {"is_verified": True, "email_verified": True}},
        )
        doc["is_verified"] = True
        doc["email_verified"] = True
    await _record_auth_event(doc, "login", request)
    return await _auth_response(doc, response)


def _out(doc: dict) -> UserOut:
    role = role_of(doc)
    portal_role = str(doc.get("portal_role") or doc.get("partner_type") or "").strip().lower()
    if portal_role not in {"partner", "seller", "vendor", "affiliate"}:
        portal_role = "partner" if role == "partner" else ""
    return UserOut(
        id=doc["id"],
        name=doc["name"],
        email=doc["email"],
        streak_count=doc.get("streak_count", 0),
        streak_last=doc.get("streak_last"),
        xp=doc.get("xp", 0),
        role=role,
        portal_role=portal_role or None,
        demo_role=doc.get("demo_role") if doc.get("is_demo") else None,
        is_admin=role == "admin",
        created_at=doc.get("created_at") or datetime.now(timezone.utc),
    )


async def _auth_response(doc: dict, response: Response) -> AuthResponse:
    try:
        token = await create_session(doc["id"])
    except PyMongoError as exc:
        logger.exception("Failed to create authentication session for user %s", doc.get("id"))
        raise HTTPException(status_code=503, detail="Authentication service is temporarily unavailable") from exc
    set_session_cookie(response, token)
    return AuthResponse(token=token, user=_out(doc))


@router.post("/register", response_model=AuthResponse, include_in_schema=False)
@router.post("/signup", response_model=AuthResponse)
async def signup(input: UserCreate, request: Request, response: Response):
    config = await get_auth_config(db)
    if not config.get("email_password", True):
        raise HTTPException(403, "Email/password signup is disabled")
    if len(input.password) < 8:
        raise HTTPException(status_code=422, detail="password must be at least 8 characters")
    email = input.email.strip().lower()
    if email == SUPER_ADMIN_EMAIL:
        raise HTTPException(status_code=409, detail="This email is reserved for Super Admin access")
    if await db.users.find_one({"email": email}):
        raise HTTPException(status_code=409, detail="an account with this email already exists")
    tenant_id = await tenant_id_for_host(request.headers.get("origin") or request.headers.get("x-tenant-host") or request.headers.get("host"))
    doc = {
        "id": str(uuid.uuid4()),
        "name": input.name.strip() or "Aspirant",
        "email": email,
        "password_hash": hash_password(input.password),
        "created_at": datetime.now(timezone.utc),
        "signup_source": "Email",
        "is_verified": False,
        "email_verified": False,
        "is_active": True,
        "streak_count": 0,
        "streak_last": None,
        "xp": 0,
        "student_referral_code": f"KG{uuid.uuid4().hex[:8].upper()}",
    }
    referral_code = input.student_referral_code.strip().upper()[:32]
    if referral_code:
        inviter = await db.users.find_one({"student_referral_code": referral_code, "is_active": True}, {"_id": 0, "id": 1})
        if inviter and str(inviter.get("id")) != str(doc["id"]):
            doc["referred_by_student_code"] = referral_code
    if tenant_id: doc["tenant_id"] = tenant_id
    try:
        await db.users.insert_one(doc)
    except DuplicateKeyError as exc:
        raise HTTPException(status_code=409, detail="an account with this email already exists") from exc
    if doc.get("referred_by_student_code"):
        rules_doc = await db.site_settings.find_one({"key": "main"}, {"_id": 0, "tax_rules.referral_reward_coins": 1}) or {}
        reward = max(0, min(100000, int(((rules_doc.get("tax_rules") or {}).get("referral_reward_coins", 100)))))
        inviter = await db.users.find_one({"student_referral_code": doc["referred_by_student_code"], "id": {"$ne": doc["id"]}}, {"_id": 0, "id": 1})
        if inviter and reward:
            referral_reward = {"id": str(uuid.uuid4()), "referred_user_id": doc["id"], "referrer_user_id": inviter["id"], "code": doc["referred_by_student_code"], "coins": reward, "created_at": datetime.now(timezone.utc)}
            try:
                await db.student_referrals.insert_one(referral_reward)
                from routers.coins import _award
                await _award(str(inviter["id"]), reward, "Student referral signup", "referral_signup", f"student-referral:{doc['id']}:referrer")
                await _award(str(doc["id"]), reward, "Student referral signup", "referral_signup", f"student-referral:{doc['id']}:invitee")
            except DuplicateKeyError:
                # A previously recorded reward is never issued twice.
                pass
    await _record_auth_event(doc, "signup", request)
    return await _auth_response(doc, response)


@router.post("/login", response_model=AuthResponse)
async def login(input: UserLogin, request: Request, response: Response):
    config = await get_auth_config(db)
    if not config.get("email_password", True):
        raise HTTPException(403, "Email/password login is disabled")
    email = input.email.strip().lower()
    if email == SUPER_ADMIN_EMAIL:
        await seed_admin()
    doc = await db.users.find_one({"email": email})
    stored_hashes = (
        (doc.get("password_hash"), doc.get("hashed_password"))
        if doc
        else ()
    )
    password_matches = any(
        verify_password(input.password, stored_hash)
        for stored_hash in stored_hashes
        if isinstance(stored_hash, str) and stored_hash
    )
    if email == SUPER_ADMIN_EMAIL:
        admin_password = os.getenv("ADMIN_DEFAULT_PASSWORD") or os.getenv("ADMIN_PASSWORD", "")
        environment_password_matches = bool(admin_password) and secrets.compare_digest(input.password, admin_password)
        if environment_password_matches and not password_matches and doc:
            password_hash = hash_password(input.password)
            await db.users.update_one(
                {"id": doc["id"]},
                {"$set": {"password_hash": password_hash}},
            )
            doc["password_hash"] = password_hash
            password_matches = True
        if not doc:
            raise HTTPException(status_code=503, detail="Super Admin account could not be initialized")
    if not doc or not password_matches:
        detail = (
            "Incorrect password. Click Forgot? or use Email OTP to login."
            if email == SUPER_ADMIN_EMAIL
            else "invalid email or password"
        )
        raise HTTPException(status_code=401, detail=detail)
    if doc.get("is_active", True) is not True:
        raise HTTPException(status_code=403, detail="This account is inactive")
    if email == SUPER_ADMIN_EMAIL:
        admin_fields = {
            "name": "Super Admin",
            "role": "admin",
            "is_admin": True,
            "is_active": True,
            "is_verified": True,
            "email_verified": True,
        }
        await db.users.update_one({"id": doc["id"]}, {"$set": admin_fields})
        doc.update(admin_fields)
    await _touch_auth_activity(doc)
    await _record_auth_event(doc, "login", request)
    return await _auth_response(doc, response)


@router.post("/demo-login", response_model=AuthResponse)
@router.post("/demo", response_model=AuthResponse, include_in_schema=False)
async def demo_login(request: Request, response: Response, body: DemoLoginIn | None = None):
    role = body.role if body else "student"
    config = DEMO_ROLE_CONFIG[role]
    if config["email"] in admin_emails():
        raise HTTPException(status_code=503, detail="Demo account is not configured for public access")
    if role == "student":
        doc = await ensure_demo_student()
    else:
        doc = await db.users.find_one({"email": config["email"]})
        if doc and (not doc.get("is_demo") or doc.get("demo_role") != role):
            raise HTTPException(status_code=503, detail="Demo account is not configured for public access")
        if not doc:
            doc = {
                "id": str(uuid.uuid4()),
                "name": config["name"],
                "email": config["email"],
                "password_hash": hash_password(secrets.token_urlsafe(32)),
                "created_at": datetime.now(timezone.utc),
            }
    partner_id = f"demo-{role}" if role != "student" else ""
    fields = {
        "name": config["name"],
        "role": "partner" if partner_id else "student",
        "partner_id": partner_id,
        "partner_type": config["partner_type"],
        "portal_role": config["partner_type"],
        "demo_role": role,
        "is_demo": True,
        "is_admin": False,
        "is_active": True,
        "is_verified": True,
        "email_verified": True,
    }
    if partner_id:
        await db.partner_teachers.update_one(
            {"id": partner_id},
            {"$setOnInsert": {
                "id": partner_id,
                "email": config["email"],
                "teacher_name": config["name"],
                "brand_name": config["name"],
                "vertical": {"teacher": "Educator", "youtuber": "YouTube / Education", "seller": "Books & Publishing", "print_partner": "Print & Publish", "affiliate": "Social Creator"}[role],
                "trusted_partner": True,
                "is_active": True,
                "created_at": datetime.now(timezone.utc),
            }},
            upsert=True,
        )
    await db.users.update_one(
        {"id": doc["id"]},
        {"$set": fields, "$setOnInsert": {
            "id": doc["id"],
            "email": config["email"],
            "password_hash": doc.get("password_hash", hash_password(secrets.token_urlsafe(32))),
            "created_at": doc.get("created_at", datetime.now(timezone.utc)),
            "streak_count": 0,
            "xp": 0,
        }},
        upsert=True,
    )
    doc.update(fields)
    if role == "print_partner":
        await db.print_partner_applications.update_one(
            {"id": "demo-print-partner"},
            {"$setOnInsert": {
                "id": "demo-print-partner",
                "user_id": doc["id"],
                "email": config["email"],
                "institute_name": config["name"],
                "contact_name": config["name"],
                "phone": "9000000000",
                "services": ["Books & Study Modules", "Notebooks & Custom Copies"],
                "storefront_url": "",
                "upi_id": "",
                "status": "approved",
                "created_at": datetime.now(timezone.utc),
            }},
            upsert=True,
        )
    await _touch_auth_activity(doc)
    await _record_auth_event(doc, "login", request)
    return await _auth_response(doc, response)


@router.post("/logout")
async def logout(request: Request, response: Response):
    for token in session_tokens_from_request(request):
        await destroy_session(token)
    cross_site = os.getenv("APP_ENV", "").lower() == "production"
    response.delete_cookie(
        COOKIE_NAME,
        path="/",
        samesite="none" if cross_site else "lax",
        secure=cross_site,
    )
    return {"ok": True}


@router.post("/change-password")
async def change_password(input: PasswordChange, request: Request, user: dict = Depends(require_user)):
    stored_hash = user.get("password_hash") or user.get("hashed_password", "")
    if not verify_password(input.current_password, stored_hash):
        raise HTTPException(status_code=400, detail="current password is incorrect")
    if len(input.new_password) < 8:
        raise HTTPException(status_code=422, detail="new password must be at least 8 characters")
    await db.users.update_one(
        {"id": user["id"]},
        {
            "$set": {"password_hash": hash_password(input.new_password)},
            "$unset": {"hashed_password": ""},
        },
    )
    # sign out every other device; keep this one
    await db.sessions.delete_many({
        "user_id": user["id"],
        "token": {"$nin": session_tokens_from_request(request)},
    })
    return {"ok": True}


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


@router.post("/forgot-password")
async def forgot_password(input: ForgotPassword):
    """Always answers ok, so the response never reveals whether an email has an account."""
    now = datetime.now(timezone.utc)
    user = await db.users.find_one({"email": input.email.lower()})
    base = (os.environ.get("APP_URL") or "").rstrip("/")
    if not user or not base.startswith("https://"):
        return {"ok": True}
    # one reset email per account per minute
    if await db.password_resets.find_one({"user_id": user["id"], "created_at": {"$gt": now - timedelta(minutes=1)}}):
        return {"ok": True}
    token = secrets.token_urlsafe(32)
    await db.password_resets.insert_one({
        "token_hash": _token_hash(token), "user_id": user["id"], "created_at": now,
        "expires_at": now + timedelta(minutes=RESET_MINUTES), "used": False,
    })
    site = await db.site_settings.find_one({"key": "main"}, {"brand_name": 1}) or {}
    brand = site.get("brand_name") or "KalamRobot"
    url = f"{base}/reset-password?token={token}"
    html = (
        '<table role="presentation" width="100%" style="background:#f8fafc"><tr><td style="padding:24px;font-family:Arial,sans-serif">'
        f'<h2 style="margin:0 0 12px;color:#0f172a">Reset your {escape(brand)} password</h2>'
        f'<p style="margin:0 0 18px;color:#334155">Hi {escape(user.get("name", "there"))}, use the button below to choose a new password. '
        f'The link works once and expires in {RESET_MINUTES} minutes.</p>'
        f'<a href="{escape(url)}" style="background:#0284c7;color:#fff;padding:10px 20px;border-radius:999px;text-decoration:none">Choose a new password</a>'
        f'<p style="font-size:12px;color:#94a3b8;margin-top:24px">If you did not ask for this, ignore this email and your password stays the same. '
        f'Sent by {escape(brand)}.</p>'
        '</td></tr></table>'
    )
    try:
        await send_email(to=[user["email"]], subject=f"Reset your {brand} password", html=html, from_name=brand)
    except Exception as exc:  # never leak send failures (or account existence) to the caller
        logger.warning("password reset email failed: %s", exc)
    return {"ok": True}


async def _check_admin_recovery_rate_limit(request: Request, now: datetime) -> None:
    client_ip = request.client.host if request.client else "unknown"
    rate_key = hashlib.sha256(client_ip.encode("utf-8")).hexdigest()
    await db.admin_recovery_attempts.insert_one({"key": rate_key, "created_at": now})
    recent_attempts = await db.admin_recovery_attempts.count_documents({
        "key": rate_key,
        "created_at": {"$gt": now - timedelta(minutes=15)},
    })
    if recent_attempts > 5:
        raise HTTPException(status_code=429, detail="Too many recovery attempts. Try again later.")


@router.post("/reset-admin-password", response_model=AuthResponse)
@router.post("/admin-quick-reset", response_model=AuthResponse)
async def reset_admin_password(input: AdminQuickResetIn, request: Request, response: Response):
    email = input.email.strip().lower()
    if email != SUPER_ADMIN_EMAIL:
        raise HTTPException(status_code=403, detail="Admin password recovery is only available for Super Admin")

    expected_pin = os.getenv("ADMIN_RECOVERY_PIN", "").strip()
    if len(expected_pin) < 16:
        raise HTTPException(status_code=503, detail="Super Admin password recovery is not configured")
    bootstrap_password = os.getenv("ADMIN_DEFAULT_PASSWORD") or os.getenv("ADMIN_PASSWORD", "")
    if bootstrap_password and secrets.compare_digest(expected_pin, bootstrap_password):
        raise HTTPException(status_code=503, detail="Admin recovery PIN must differ from the bootstrap password")

    now = datetime.now(timezone.utc)
    await _check_admin_recovery_rate_limit(request, now)
    if not secrets.compare_digest(input.recovery_pin.strip(), expected_pin):
        raise HTTPException(status_code=401, detail="Invalid admin recovery credentials")

    await seed_admin()
    admin = await db.users.find_one({"email": SUPER_ADMIN_EMAIL})
    if not admin:
        raise HTTPException(status_code=503, detail="Super Admin account could not be initialized")
    fields = {
        "name": "Super Admin",
        "email": SUPER_ADMIN_EMAIL,
        "password_hash": hash_password(input.new_password),
        "role": "admin",
        "is_admin": True,
        "is_active": True,
        "is_verified": True,
        "email_verified": True,
    }
    await db.users.update_one(
        {"id": admin["id"]},
        {"$set": fields, "$unset": {"hashed_password": ""}},
    )
    await db.sessions.delete_many({"user_id": admin["id"]})
    admin.update(fields)
    return await _auth_response(admin, response)


@router.post("/reset-password")
async def reset_password(input: ResetPassword):
    if len(input.new_password) < 8:
        raise HTTPException(status_code=422, detail="new password must be at least 8 characters")
    now = datetime.now(timezone.utc)
    # atomic single-use claim
    rec = await db.password_resets.find_one_and_update(
        {"token_hash": _token_hash(input.token), "used": False, "expires_at": {"$gt": now}},
        {"$set": {"used": True, "used_at": now}},
    )
    if not rec:
        raise HTTPException(status_code=400, detail="this reset link is invalid or has expired — request a new one")
    await db.users.update_one(
        {"id": rec["user_id"]},
        {
            "$set": {"password_hash": hash_password(input.new_password)},
            "$unset": {"hashed_password": ""},
        },
    )
    await db.sessions.delete_many({"user_id": rec["user_id"]})  # sign out everywhere
    return {"ok": True}


@router.get("/me", response_model=AuthResponse | None)
async def me(request: Request):
    session = await current_user_session(request)
    if not session:
        return None  # 200 + null when signed out: public pages stay error-free
    user, token = session
    return AuthResponse(token=token, user=_out(user))
