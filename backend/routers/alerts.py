"""Exam alerts: follow exams (desk post organisation), in-app feed with unread count, phone OTP via Fast2SMS."""

import hashlib
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException

from lib.auth import require_user
from lib.db import db
from lib.sms import normalize_mobile, send_otp_sms, sms_configured
from models.billing import AlertFeed, AlertItem, AlertPrefs, AlertPrefsIn, OtpRequest, OtpVerify
from models.content import BoardPost

router = APIRouter(prefix="/alerts")
DEFAULT_EXAMS = ["UPSC", "SSC", "State PSC", "IBPS", "RRB", "NTA", "Defence", "Teaching"]
OTP_TTL = timedelta(minutes=5)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _aware(d: datetime) -> datetime:
    return d.replace(tzinfo=timezone.utc) if d.tzinfo is None else d


async def _exams() -> list[str]:
    orgs = [o for o in await db.board_posts.distinct("org") if o]
    return list(dict.fromkeys([*orgs, *DEFAULT_EXAMS]))


def _prefs(user: dict, exams: list[str]) -> AlertPrefs:
    phone = user.get("phone", "")
    return AlertPrefs(exams=user.get("followed_exams", []), email_alerts=user.get("email_alerts", True),
                      phone=f"+91 ••••••{phone[-4:]}" if phone else "", phone_verified=bool(user.get("phone_verified")),
                      available_exams=exams, sms_enabled=sms_configured())


@router.get("/prefs", response_model=AlertPrefs)
async def get_prefs(user: dict = Depends(require_user)):
    return _prefs(user, await _exams())


@router.put("/prefs", response_model=AlertPrefs)
async def put_prefs(body: AlertPrefsIn, user: dict = Depends(require_user)):
    exams = await _exams()
    chosen = [e for e in dict.fromkeys(body.exams) if e in exams][:20]
    await db.users.update_one({"id": user["id"]}, {"$set": {"followed_exams": chosen, "email_alerts": body.email_alerts}})
    user.update(followed_exams=chosen, email_alerts=body.email_alerts)
    return _prefs(user, exams)


@router.get("/feed", response_model=AlertFeed)
async def feed(user: dict = Depends(require_user)):
    followed = user.get("followed_exams", [])
    if not followed:
        return AlertFeed(unread=0, items=[])
    seen = _aware(user["alerts_seen_at"]) if user.get("alerts_seen_at") else datetime.min.replace(tzinfo=timezone.utc)
    posts = await db.board_posts.find({"org": {"$in": followed}}, {"_id": 0}).sort("created_at", -1).to_list(30)
    slugs = {b["id"]: b["slug"] async for b in db.boards.find({}, {"id": 1, "slug": 1})}
    items = [AlertItem(post=BoardPost(**p), board_slug=slugs.get(p["board_id"], ""), unread=_aware(p["created_at"]) > seen) for p in posts]
    return AlertFeed(unread=sum(i.unread for i in items), items=items)


@router.post("/seen")
async def mark_seen(user: dict = Depends(require_user)):
    await db.users.update_one({"id": user["id"]}, {"$set": {"alerts_seen_at": _now()}})
    return {"ok": True}


def _digest(user_id: str, mobile: str, otp: str, salt: str) -> str:
    return hashlib.sha256(f"{user_id}:{mobile}:{otp}:{salt}".encode()).hexdigest()


@router.post("/phone/otp")
async def request_otp(body: OtpRequest, user: dict = Depends(require_user)):
    mobile = normalize_mobile(body.mobile)
    rec = await db.otps.find_one({"user_id": user["id"]}) or {}
    sends = [_aware(t) for t in rec.get("sends", []) if _aware(t) > _now() - timedelta(hours=1)]
    if sends and _now() - sends[-1] < timedelta(seconds=60):
        raise HTTPException(429, "Please wait a minute before requesting another OTP")
    if len(sends) >= 3:
        raise HTTPException(429, "Too many OTP requests — try again in an hour")
    otp, salt = f"{secrets.randbelow(1_000_000):06d}", secrets.token_hex(8)
    await db.otps.update_one({"user_id": user["id"]}, {"$set": {"mobile": mobile, "digest": _digest(user["id"], mobile, otp, salt), "salt": salt,
                                                                "expires_at": _now() + OTP_TTL, "attempts": 0, "sends": [*sends, _now()]}}, upsert=True)
    try:
        await send_otp_sms(mobile, otp)
    except HTTPException:
        await db.otps.update_one({"user_id": user["id"]}, {"$unset": {"digest": ""}})
        raise
    return {"ok": True, "message": "OTP sent — it expires in 5 minutes"}


@router.post("/phone/verify", response_model=AlertPrefs)
async def verify_otp(body: OtpVerify, user: dict = Depends(require_user)):
    mobile = normalize_mobile(body.mobile)
    rec = await db.otps.find_one({"user_id": user["id"]})
    if not rec or not rec.get("digest") or rec.get("mobile") != mobile or _aware(rec["expires_at"]) < _now() or rec.get("attempts", 0) >= 5:
        raise HTTPException(400, "Invalid or expired OTP")
    await db.otps.update_one({"user_id": user["id"]}, {"$inc": {"attempts": 1}})
    if not secrets.compare_digest(rec["digest"], _digest(user["id"], mobile, body.otp.strip(), rec["salt"])):
        raise HTTPException(400, "Invalid or expired OTP")
    await db.otps.update_one({"user_id": user["id"]}, {"$unset": {"digest": ""}})
    await db.users.update_one({"id": user["id"]}, {"$set": {"phone": mobile, "phone_verified": True}})
    user.update(phone=mobile, phone_verified=True)
    return _prefs(user, await _exams())
