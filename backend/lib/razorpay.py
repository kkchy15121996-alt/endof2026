"""Razorpay REST client. Keys come from the admin panel (Test / Live boxes) via lib.pay_settings,
falling back to RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET in the environment. Never logged."""

import hashlib
import hmac
import logging

import httpx
from fastapi import HTTPException

from lib.pay_settings import RzpCreds, razorpay_creds

logger = logging.getLogger(__name__)
RZP_API = "https://api.razorpay.com/v1"


def sign(message: str | bytes, secret: str) -> str:
    data = message.encode() if isinstance(message, str) else message
    return hmac.new(secret.encode(), data, hashlib.sha256).hexdigest()


def valid_signature(creds: RzpCreds, message: str, signature: str) -> bool:
    return hmac.compare_digest(sign(message, creds.secret), signature or "")


async def live_creds() -> RzpCreds:
    """Credentials for a real Razorpay call; 503 when the active mode has no real keys."""
    c = await razorpay_creds()
    if not c.enabled or c.demo or not (c.key_id and c.secret):
        raise HTTPException(503, "Online payments are not set up yet")
    return c


async def ping(key_id: str, secret: str) -> tuple[bool, str]:
    if not key_id or not secret:
        return False, "Key ID and Key Secret are required"
    if key_id.lower().startswith("rzp_test_demo"):
        return True, "Dummy test key — checkout runs as DEMO (no real money)"
    try:
        async with httpx.AsyncClient(timeout=10, auth=(key_id, secret)) as client:
            r = await client.get(f"{RZP_API}/items", params={"count": 1})
    except httpx.HTTPError as exc:
        return False, f"Network error: {type(exc).__name__}"
    if r.status_code == 200:
        return True, "Razorpay authenticated successfully"
    if r.status_code == 401:
        return False, "Invalid Key ID or Key Secret"
    return False, f"Razorpay error ({r.status_code})"


async def rzp(method: str, path: str, json: dict | None = None, creds: RzpCreds | None = None) -> dict:
    c = creds or await live_creds()
    async with httpx.AsyncClient(timeout=15, auth=(c.key_id, c.secret)) as client:
        try:
            resp = await client.request(method, f"{RZP_API}{path}", json=json)
        except httpx.HTTPError as exc:
            logger.warning("Razorpay unreachable: %s", type(exc).__name__)
            raise HTTPException(502, "Payment provider is unreachable, try again") from exc
    if resp.status_code in (401, 403):
        logger.error("Razorpay rejected the API keys (%s)", resp.status_code)
        raise HTTPException(502, "Payment provider rejected our credentials")
    if resp.status_code == 429:
        raise HTTPException(429, "Too many payment requests, try again shortly")
    if resp.is_error:
        logger.warning("Razorpay %s %s failed: %s %s", method, path.split("/")[1], resp.status_code, resp.text[:300])
        raise HTTPException(502, "Payment provider error, try again")
    return resp.json()
