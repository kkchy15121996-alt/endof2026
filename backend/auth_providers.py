import hashlib
import secrets
from datetime import datetime, timedelta, timezone
import asyncio
import os
import smtplib
from email.message import EmailMessage

import httpx
from fastapi import HTTPException


OTP_TTL_MINUTES = 5


async def get_auth_config(db):
    stored = await db.auth_settings.find_one({"key": "main"}, {"_id": 0, "key": 0}) or {}
    smtp_env = {
        "host": os.getenv("SMTP_HOST", "").strip(),
        "port": os.getenv("SMTP_PORT", "587").strip(),
        "user": os.getenv("SMTP_USER", "").strip(),
        "pass": os.getenv("SMTP_PASS", ""),
        "from_email": os.getenv("FROM_EMAIL", "").strip(),
        "from_name": os.getenv("FROM_NAME", "KapaNation").strip(),
    }
    smtp_env = {key: value for key, value in smtp_env.items() if value}
    smtp = {**(stored.get("smtp") or {}), **smtp_env}
    smtp_ready = all(smtp.get(key) for key in ("host", "user", "pass"))
    defaults = {
        "google_enabled": True,
        "email_password": True,
        "email_otp": True,
        "email_enabled": True,
        "sms_otp": True,
        "whatsapp_otp": True,
        "google_client_id": "",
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
    if os.getenv("APP_ENV", "").lower() == "production":
        defaults["mode"] = "live"
    else:
        defaults["mode"] = stored.get("mode") or ("live" if smtp_ready else "testing")
    return defaults


async def save_auth_config(db, body: dict):
    await db.auth_settings.update_one({"key": "main"}, {"$set": {**body, "key": "main"}}, upsert=True)


def otp_digest(target: str, channel: str, otp: str, salt: str) -> str:
    return hashlib.sha256(f"{channel}:{target}:{otp}:{salt}".encode()).hexdigest()


async def send_otp(db, channel: str, target: str, config: dict):
    channel = channel.lower()
    target = target.strip()
    if channel not in {"email", "sms", "whatsapp"}:
        raise HTTPException(422, "channel must be email, sms, or whatsapp")
    if not target:
        raise HTTPException(422, "target is required")

    key = f"{channel}:{target}"
    rec = await db.auth_otps.find_one({"key": key}) or {}
    now = datetime.now(timezone.utc)
    sends = rec.get("sends", [])
    sends = [value for value in sends if datetime.fromisoformat(value) > now - timedelta(hours=1)]
    if len(sends) >= 10:
        raise HTTPException(429, "Too many OTP requests — try again later")
    if rec.get("expires_at") and datetime.fromisoformat(rec["expires_at"]) > now:
        if rec.get("last_sent") and datetime.fromisoformat(rec["last_sent"]) > now - timedelta(seconds=60):
            raise HTTPException(429, "Please wait before requesting another OTP")

    otp = f"{secrets.randbelow(1_000_000):06d}"
    salt = secrets.token_hex(12)
    expires = now + timedelta(minutes=OTP_TTL_MINUTES)
    await db.auth_otps.update_one(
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
        return {"ok": True, "mode": "testing", "testing_otp": otp, "expires_in": OTP_TTL_MINUTES * 60}

    # Live delivery uses explicit provider configuration; never claim success when a provider call fails.
    if channel == "email":
        smtp = config.get("smtp", {})
        if not smtp.get("host") or not smtp.get("user") or not smtp.get("pass"):
            raise HTTPException(503, "Live SMTP settings are incomplete")

        def send_mail():
            message = EmailMessage()
            message["Subject"] = "Your verification OTP"
            message["From"] = f"{smtp.get('from_name', 'Account') } <{smtp.get('from_email', smtp['user'])}>"
            message["To"] = target
            message.set_content(f"Your verification OTP is {otp}. It expires in {OTP_TTL_MINUTES} minutes.")
            message.add_alternative(
                f"<div><p>Your verification OTP is <strong>{otp}</strong>.</p><p>Expires in {OTP_TTL_MINUTES} minutes.</p></div>",
                subtype="html",
            )
            with smtplib.SMTP(str(smtp["host"]), int(smtp.get("port", 587)), timeout=15) as server:
                server.starttls()
                server.login(str(smtp["user"]), str(smtp["pass"]))
                server.send_message(message)

        try:
            await asyncio.to_thread(send_mail)
        except Exception as exc:
            raise HTTPException(502, f"SMTP delivery failed: {exc}") from exc
        return {"ok": True, "mode": "live", "expires_in": OTP_TTL_MINUTES * 60}

    if channel == "sms":
        sms = config.get("sms", {})
        provider = str(sms.get("provider", "")).lower()
        async with httpx.AsyncClient(timeout=15) as client:
            if provider == "twilio":
                account = sms.get("account_sid")
                token = sms.get("api_key")
                from_number = sms.get("sender")
                if not account or not token or not from_number:
                    raise HTTPException(503, "Twilio SMS settings are incomplete")
                response = await client.post(
                    f"https://api.twilio.com/2010-04-01/Accounts/{account}/Messages.json",
                    auth=(str(account), str(token)),
                    data={"From": str(from_number), "To": target, "Body": f"Your OTP is {otp}"},
                )
            elif provider == "msg91":
                if not sms.get("api_key"):
                    raise HTTPException(503, "MSG91 API key is missing")
                response = await client.post(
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
            response = await client.post(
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
            raise HTTPException(501, "Twilio WhatsApp live delivery requires account SID and sender configuration")
        else:
            raise HTTPException(501, f"Live WhatsApp provider '{provider or 'unset'}' is not supported")
    if response.is_error:
        raise HTTPException(502, f"WhatsApp delivery failed: HTTP {response.status_code}")
    return {"ok": True, "mode": "live", "expires_in": OTP_TTL_MINUTES * 60}


async def verify_otp(db, channel: str, target: str, code: str):
    key = f"{channel.lower()}:{target.strip()}"
    rec = await db.auth_otps.find_one({"key": key})
    if not rec:
        raise HTTPException(400, "Invalid or expired OTP")
    if datetime.fromisoformat(rec["expires_at"]) < datetime.now(timezone.utc):
        raise HTTPException(400, "Invalid or expired OTP")
    if rec.get("attempts", 0) >= 5:
        raise HTTPException(429, "Too many OTP attempts")
    if not secrets.compare_digest(rec["digest"], otp_digest(target.strip(), channel.lower(), code.strip(), rec["salt"])):
        await db.auth_otps.update_one({"key": key}, {"$inc": {"attempts": 1}})
        raise HTTPException(400, "Invalid OTP")
    await db.auth_otps.delete_one({"key": key})
    return True
