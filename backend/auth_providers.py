import hashlib
import secrets
from datetime import datetime, timedelta, timezone
import os

import httpx
from fastapi import HTTPException

from emailer import send_email


OTP_TTL_MINUTES = 5


async def get_auth_config(db):
    stored = await db.auth_settings.find_one({"key": "main"}, {"_id": 0, "key": 0}) or {}
    site_settings = getattr(db, "site_settings", None)
    site_doc = (
        await site_settings.find_one({"key": "main"}, {"_id": 0, "auth_integrations": 1})
        if site_settings is not None
        else None
    )
    integrations = (site_doc or {}).get("auth_integrations")
    integrations = integrations if isinstance(integrations, dict) else None
    smtp_env = {
        "host": os.getenv("SMTP_HOST", "").strip(),
        "port": os.getenv("SMTP_PORT", "587").strip(),
        "user": os.getenv("SMTP_USER", "").strip(),
        "pass": os.getenv("SMTP_PASS", ""),
        "from_email": (os.getenv("EMAIL_FROM") or os.getenv("FROM_EMAIL", "")).strip(),
        "from_name": os.getenv("FROM_NAME", "KapaGlobal").strip(),
    }
    smtp_env = {key: value for key, value in smtp_env.items() if value}
    google_env_client_id = os.getenv("GOOGLE_CLIENT_ID", "").strip()
    smtp_site = {}
    if integrations:
        smtp_site = {
            "host": integrations.get("smtp_host", ""),
            "port": integrations.get("smtp_port", 587),
            "user": integrations.get("smtp_user", ""),
            "pass": integrations.get("smtp_pass", ""),
            "from_email": integrations.get("smtp_from_email", ""),
            "from_name": integrations.get("smtp_from_name", ""),
        }
        smtp_site = {key: value for key, value in smtp_site.items() if value}
    smtp = {**(stored.get("smtp") or {}), **smtp_site, **smtp_env}
    smtp_ready = bool(os.getenv("BREVO_API_KEY")) or all(
        smtp.get(key) for key in ("user", "pass")
    )
    defaults = {
        "google_enabled": True,
        "email_password": True,
        "email_otp": True,
        "email_enabled": True,
        "sms_otp": True,
        "whatsapp_otp": True,
        "google_client_id": google_env_client_id,
        "google_client_secret": "",
        "google_redirect_uri": "",
        "smtp": smtp,
        "sms": {},
        "whatsapp": {},
        "welcome_email": True,
        "welcome_whatsapp": False,
    }
    defaults.update(stored)
    defaults["smtp"] = smtp
    if integrations:
        provider = str(integrations.get("otp_provider") or "Demo/Test OTP")
        google_client_id = str(integrations.get("google_client_id") or google_env_client_id)
        sms_provider = {
            "MSG91": "msg91",
            "Fast2SMS": "fast2sms",
            "Twilio": "twilio",
            "Meta WhatsApp Cloud": "meta",
            "Demo/Test OTP": "demo",
        }.get(provider, "")
        whatsapp_provider = (
            "twilio whatsapp"
            if integrations.get("whatsapp_provider") == "Twilio"
            else "meta"
        )
        defaults.update({
            "google_enabled": bool(integrations.get("google_login_enabled", bool(google_env_client_id))) and bool(google_client_id),
            "google_client_id": google_client_id,
            "google_client_secret": str(integrations.get("google_client_secret") or ""),
            "email_otp": bool(integrations.get("email_otp_enabled", True)),
            "sms_otp": bool(integrations.get("sms_otp_enabled", False)),
            "whatsapp_otp": bool(integrations.get("whatsapp_otp_enabled", False)),
            "email_provider": str(integrations.get("email_provider") or "SMTP / Gmail App Password"),
            "resend_api_key": str(integrations.get("resend_api_key") or ""),
            "sms": {
                "provider": sms_provider,
                "api_key": str(integrations.get("sms_api_key") or ""),
                "sender": str(
                    (integrations.get("dlt_template_id") or "")
                    if provider == "MSG91"
                    else (integrations.get("sms_sender_id") or "")
                ),
                "account_sid": str(integrations.get("twilio_account_sid") or ""),
            },
            "whatsapp": {
                "provider": whatsapp_provider,
                "token": str(integrations.get("whatsapp_api_key") or ""),
                "phone_number_id": str(integrations.get("whatsapp_phone_number_id") or ""),
                "template": str(integrations.get("whatsapp_template_id") or ""),
                "sender": str(integrations.get("whatsapp_sender_id") or ""),
                "account_sid": str(integrations.get("twilio_account_sid") or ""),
            },
        })
    if (
        os.getenv("APP_ENV", "").lower() == "production"
        or os.getenv("BREVO_API_KEY", "").strip()
    ):
        defaults["mode"] = "live"
    else:
        requested_mode = integrations.get("mode") if integrations else None
        if requested_mode in {"test", "live"}:
            defaults["mode"] = "testing" if requested_mode == "test" else "live"
        else:
            defaults["mode"] = stored.get("mode") or ("live" if smtp_ready else "testing")
    return defaults


async def save_auth_config(db, body: dict):
    await db.auth_settings.update_one({"key": "main"}, {"$set": {**body, "key": "main"}}, upsert=True)


async def _provider_post(client, provider: str, url: str, **kwargs):
    try:
        return await client.post(url, **kwargs)
    except httpx.HTTPError as exc:
        raise HTTPException(502, f"{provider} delivery request failed") from exc


def otp_digest(target: str, channel: str, otp: str, salt: str) -> str:
    return hashlib.sha256(f"{channel}:{target}:{otp}:{salt}".encode()).hexdigest()


def _otp_collection(database):
    collection = getattr(database, "otp_codes", None)
    return collection if collection is not None else database.auth_otps


def _legacy_otp_collection(database, primary):
    legacy = getattr(database, "auth_otps", None)
    return legacy if legacy is not None and legacy is not primary else None


def _as_utc_datetime(value) -> datetime | None:
    if isinstance(value, str):
        try:
            value = datetime.fromisoformat(value)
        except ValueError:
            return None
    if not isinstance(value, datetime):
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


async def send_otp(db, channel: str, target: str, config: dict):
    channel = channel.lower()
    target = target.strip()
    if channel not in {"email", "sms", "whatsapp"}:
        raise HTTPException(422, "channel must be email, sms, or whatsapp")
    if not target:
        raise HTTPException(422, "target is required")

    key = f"{channel}:{target}"
    collection = _otp_collection(db)
    rec = await collection.find_one({"key": key})
    if not rec:
        legacy = _legacy_otp_collection(db, collection)
        rec = await legacy.find_one({"key": key}) if legacy is not None else None
    rec = rec or {}
    now = datetime.now(timezone.utc)
    sends = [
        sent_at
        for value in rec.get("sends", [])
        if (sent_at := _as_utc_datetime(value)) is not None
        and sent_at > now - timedelta(hours=1)
    ]
    if len(sends) >= 10:
        raise HTTPException(429, "Too many OTP requests — try again later")
    expires_at = _as_utc_datetime(rec.get("expires_at"))
    last_sent = _as_utc_datetime(rec.get("last_sent"))
    if expires_at and expires_at > now:
        if last_sent and last_sent > now - timedelta(seconds=60):
            raise HTTPException(429, "Please wait before requesting another OTP")

    otp = f"{secrets.randbelow(1_000_000):06d}"
    salt = secrets.token_hex(12)
    expires = now + timedelta(minutes=OTP_TTL_MINUTES)
    await collection.update_one(
        {"key": key},
        {"$set": {
            "key": key,
            "channel": channel,
            "target": target,
            "digest": otp_digest(target, channel, otp, salt),
            "salt": salt,
            "expires_at": expires.isoformat(),
            "last_sent": now.isoformat(),
            "attempts": 0,
            "sends": [*sends, now.isoformat()],
        }},
        upsert=True,
    )

    if config.get("mode", "testing") == "testing":
        return {"ok": True, "mode": "sandbox", "testing_otp": otp, "expires_in": OTP_TTL_MINUTES * 60}

    # Live delivery uses explicit provider configuration; never claim success when a provider call fails.
    if channel == "email":
        smtp = config.get("smtp", {})
        text = f"Your verification OTP is {otp}. It expires in {OTP_TTL_MINUTES} minutes."
        html = (
            f"<div><p>Your verification OTP is <strong>{otp}</strong>.</p>"
            f"<p>Expires in {OTP_TTL_MINUTES} minutes.</p></div>"
        )
        if str(config.get("email_provider", "")).lower() == "resend api":
            api_key = str(config.get("resend_api_key") or "").strip()
            sender_email = str(smtp.get("from_email") or os.getenv("EMAIL_FROM") or "").strip()
            if not api_key or not sender_email:
                raise HTTPException(503, "Resend API key and sender email are required")
            sender_name = "".join(
                char for char in str(smtp.get("from_name") or "KapaGlobal")
                if char not in "<>\r\n"
            )[:60] or "KapaGlobal"
            async with httpx.AsyncClient(timeout=15) as client:
                response = await _provider_post(
                    client,
                    "Resend",
                    "https://api.resend.com/emails",
                    headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
                    json={
                        "from": f"{sender_name} <{sender_email}>",
                        "to": [target],
                        "subject": "Your verification OTP",
                        "text": text,
                        "html": html,
                    },
                )
            if response.is_error:
                raise HTTPException(502, f"Resend email delivery failed: HTTP {response.status_code}")
            return {"ok": True, "mode": "live", "expires_in": OTP_TTL_MINUTES * 60}
        await send_email(
            to=[target],
            subject="Your verification OTP",
            text=text,
            html=html,
            from_name=str(smtp.get("from_name", "KapaGlobal")),
            smtp_config=smtp,
            force_smtp=str(config.get("email_provider", "")).lower() == "smtp / gmail app password",
        )
        return {"ok": True, "mode": "live", "expires_in": OTP_TTL_MINUTES * 60}

    if channel == "sms":
        sms = config.get("sms", {})
        provider = str(sms.get("provider", "")).lower()
        if provider == "fast2sms":
            api_key = str(sms.get("api_key") or "").strip()
            if not api_key:
                raise HTTPException(503, "Fast2SMS API key is missing")
            from lib.sms import normalize_mobile, send_otp_sms
            await send_otp_sms(normalize_mobile(target), otp, api_key)
            return {"ok": True, "mode": "live", "expires_in": OTP_TTL_MINUTES * 60}
        async with httpx.AsyncClient(timeout=15) as client:
            if provider == "twilio":
                account = sms.get("account_sid")
                token = sms.get("api_key")
                from_number = sms.get("sender")
                if not account or not token or not from_number:
                    raise HTTPException(503, "Twilio SMS settings are incomplete")
                response = await _provider_post(
                    client,
                    "Twilio",
                    f"https://api.twilio.com/2010-04-01/Accounts/{account}/Messages.json",
                    auth=(str(account), str(token)),
                    data={"From": str(from_number), "To": target, "Body": f"Your OTP is {otp}"},
                )
            elif provider == "msg91":
                if not sms.get("api_key") or not sms.get("sender"):
                    raise HTTPException(503, "MSG91 API key and flow template ID are required")
                response = await _provider_post(
                    client,
                    "MSG91",
                    "https://api.msg91.com/api/v5/flow/",
                    headers={"authkey": str(sms["api_key"])},
                    json={"template_id": sms.get("sender", ""), "recipients": [{"mobiles": target, "otp": otp}]},
                )
            else:
                raise HTTPException(501, f"Live SMS provider '{provider or 'unset'}' is not supported")
        if response.is_error:
            raise HTTPException(502, f"SMS delivery failed: HTTP {response.status_code}")
        return {"ok": True, "mode": "live", "expires_in": OTP_TTL_MINUTES * 60}

    whatsapp = config.get("whatsapp", {})
    provider = str(whatsapp.get("provider", "")).lower()
    async with httpx.AsyncClient(timeout=15) as client:
        if provider in {"meta", "meta whatsapp cloud api"}:
            token = whatsapp.get("token")
            phone_id = whatsapp.get("phone_number_id")
            template = whatsapp.get("template")
            if not token or not phone_id or not template:
                raise HTTPException(503, "WhatsApp Cloud API settings are incomplete")
            response = await _provider_post(
                client,
                "Meta WhatsApp",
                f"https://graph.facebook.com/v22.0/{phone_id}/messages",
                headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
                json={
                    "messaging_product": "whatsapp",
                    "to": target,
                    "type": "template",
                    "template": {"name": template, "language": {"code": "en"}, "components": [{"type": "body", "parameters": [{"type": "text", "text": otp}]}]},
                },
            )
        elif provider == "twilio whatsapp":
            account = whatsapp.get("account_sid")
            token = whatsapp.get("token")
            sender = str(whatsapp.get("sender") or "")
            if not account or not token or not sender:
                raise HTTPException(503, "Twilio WhatsApp settings are incomplete")
            source = sender if sender.startswith("whatsapp:") else f"whatsapp:{sender}"
            destination = target if target.startswith("whatsapp:") else f"whatsapp:{target}"
            response = await _provider_post(
                client,
                "Twilio WhatsApp",
                f"https://api.twilio.com/2010-04-01/Accounts/{account}/Messages.json",
                auth=(str(account), str(token)),
                data={"From": source, "To": destination, "Body": f"Your OTP is {otp}"},
            )
        else:
            raise HTTPException(501, f"Live WhatsApp provider '{provider or 'unset'}' is not supported")
    if response.is_error:
        raise HTTPException(502, f"WhatsApp delivery failed: HTTP {response.status_code}")
    return {"ok": True, "mode": "live", "expires_in": OTP_TTL_MINUTES * 60}


async def verify_otp(db, channel: str, target: str, code: str):
    key = f"{channel.lower()}:{target.strip()}"
    collection = _otp_collection(db)
    rec = await collection.find_one({"key": key})
    if not rec:
        legacy = _legacy_otp_collection(db, collection)
        if legacy is not None:
            rec = await legacy.find_one({"key": key})
            if rec:
                collection = legacy
    if not rec:
        raise HTTPException(400, "Invalid or expired OTP")
    expires_at = _as_utc_datetime(rec.get("expires_at"))
    if expires_at is None or expires_at < datetime.now(timezone.utc):
        raise HTTPException(400, "Invalid or expired OTP")
    try:
        attempts = int(rec.get("attempts", 0))
    except (TypeError, ValueError, OverflowError):
        attempts = 5
    if attempts >= 5:
        raise HTTPException(429, "Too many OTP attempts")
    digest = rec.get("digest")
    salt = rec.get("salt")
    if (
        not isinstance(digest, str)
        or not isinstance(salt, str)
        or not secrets.compare_digest(
            digest, otp_digest(target.strip(), channel.lower(), code.strip(), salt)
        )
    ):
        await collection.update_one({"key": key}, {"$inc": {"attempts": 1}})
        raise HTTPException(400, "Invalid OTP")
    await collection.delete_one({"key": key})
    return True
