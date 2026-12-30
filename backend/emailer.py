import asyncio
import logging
import os
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import formataddr

import httpx
from fastapi import HTTPException

from email_guard import _assert_safe_email

logger = logging.getLogger(__name__)
EMAIL_FROM_NAME = "KapaGlobal"
SMTP_PORTS = (2525, 587, 465)


def _send_smtp_port(
    message: EmailMessage,
    host: str,
    user: str,
    password: str,
    port: int,
) -> None:
    if port == 465:
        with smtplib.SMTP_SSL(
            host, port, timeout=15, context=ssl.create_default_context()
        ) as server:
            server.login(user, password)
            server.send_message(message)
        return

    with smtplib.SMTP(host, port, timeout=15) as server:
        server.ehlo()
        server.starttls(context=ssl.create_default_context())
        server.ehlo()
        server.login(user, password)
        server.send_message(message)


def _send_smtp_with_fallback(
    message: EmailMessage,
    host: str,
    user: str,
    password: str,
    preferred_port: int | None = None,
) -> int:
    failures: list[str] = []
    ports = (
        (preferred_port, *(port for port in SMTP_PORTS if port != preferred_port))
        if preferred_port and 1 <= preferred_port <= 65535
        else SMTP_PORTS
    )
    for port in ports:
        try:
            _send_smtp_port(message, host, user, password, port)
            return port
        except (OSError, smtplib.SMTPException, ssl.SSLError) as exc:
            detail = f"{port}: {type(exc).__name__}: {exc}"
            failures.append(detail)
            logger.warning(
                "SMTP delivery attempt failed host=%s port=%s error=%s",
                host,
                port,
                exc,
            )
    raise RuntimeError("; ".join(failures))


async def send_email(
    *,
    to: list[str],
    subject: str,
    html: str,
    bcc: list[str] | None = None,
    from_name: str | None = None,
    idempotency_key: str | None = None,
    text: str | None = None,
    smtp_config: dict | None = None,
    force_smtp: bool = False,
) -> str:
    """Send one email via Brevo's API or SMTP and return a provider/transport id."""
    _assert_safe_email(subject, html)

    api_key = os.getenv("BREVO_API_KEY", "").strip()
    if api_key and not force_smtp:
        payload: dict = {
            "sender": {
                "name": EMAIL_FROM_NAME,
                "email": os.getenv("EMAIL_FROM") or "citcbhiwadi@gmail.com",
            },
            "to": [{"email": address} for address in to],
            "subject": subject,
            "htmlContent": html,
        }
        if text:
            payload["textContent"] = text
        if bcc:
            payload["bcc"] = [{"email": address} for address in bcc]
        headers = {"api-key": api_key, "Content-Type": "application/json"}
        if idempotency_key:
            headers["idempotency-key"] = idempotency_key
        try:
            async with httpx.AsyncClient(timeout=30) as client:
                response = await client.post(
                    "https://api.brevo.com/v3/smtp/email",
                    headers=headers,
                    json=payload,
                )
        except httpx.HTTPError as exc:
            logger.exception("Brevo API email request failed: %s", exc)
            raise HTTPException(502, "Brevo API email delivery failed") from exc
        if response.is_error:
            logger.error(
                "Brevo API email delivery failed status=%s response=%s",
                response.status_code,
                response.text[:1000],
            )
            raise HTTPException(502, "Brevo API email delivery failed")
        return str(response.json().get("messageId", ""))

    config = smtp_config or {}
    host = os.getenv("SMTP_HOST") or str(config.get("host") or "smtp-relay.brevo.com")
    user = os.getenv("SMTP_USER") or str(config.get("user") or "")
    password = os.getenv("SMTP_PASS") or str(config.get("pass") or "")
    if not user or not password:
        logger.error(
            "SMTP email delivery is not configured: SMTP_USER and SMTP_PASS are required"
        )
        raise HTTPException(503, "SMTP email settings are incomplete")

    sender_email = (
        os.getenv("EMAIL_FROM")
        or str(config.get("from_email") or "")
        or os.getenv("SMTP_USER")
        or "citcbhiwadi@gmail.com"
    )
    safe_name = "".join(
        char for char in (from_name or EMAIL_FROM_NAME) if char not in "<>\r\n"
    )[:60] or EMAIL_FROM_NAME
    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = formataddr((safe_name, sender_email))
    message["To"] = ", ".join(to)
    if bcc:
        message["Bcc"] = ", ".join(bcc)
    message.set_content(text or "This message requires an HTML-capable email client.")
    message.add_alternative(html, subtype="html")

    try:
        configured_port = os.getenv("SMTP_PORT") or config.get("port")
        preferred_port = int(configured_port) if str(configured_port or "").isdigit() else None
        port = await asyncio.to_thread(
            _send_smtp_with_fallback, message, host, user, password, preferred_port
        )
    except RuntimeError as exc:
        logger.error("SMTP email delivery failed host=%s attempts=%s", host, exc)
        detail = "SMTP delivery failed on ports 2525, 587, and 465"
        if preferred_port and preferred_port not in SMTP_PORTS:
            detail += f" and configured port {preferred_port}"
        raise HTTPException(502, detail) from exc
    return f"smtp:{port}"
