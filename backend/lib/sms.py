"""Fast2SMS OTP delivery (user's own account). The server generates + verifies the OTP."""

import logging
import os
import re

import httpx
from fastapi import HTTPException

logger = logging.getLogger(__name__)


def sms_configured() -> bool:
    return bool(os.environ.get("FAST2SMS_API_KEY"))


def normalize_mobile(value: str) -> str:
    digits = re.sub(r"\D", "", value or "")
    if len(digits) == 12 and digits.startswith("91"):
        digits = digits[2:]
    if not re.fullmatch(r"[6-9]\d{9}", digits):
        raise HTTPException(422, "Enter a valid 10-digit Indian mobile number")
    return digits


async def send_otp_sms(mobile: str, otp: str, api_key: str | None = None) -> None:
    api_key = api_key or os.environ.get("FAST2SMS_API_KEY", "")
    if not api_key:
        raise HTTPException(503, "SMS verification is not set up yet")
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(10.0, connect=5.0)) as client:
            resp = await client.post("https://www.fast2sms.com/dev/bulkV2",
                                     headers={"authorization": api_key},
                                     json={"route": "otp", "variables_values": otp, "numbers": mobile})
        data = resp.json()
    except (httpx.HTTPError, ValueError) as exc:
        logger.warning("Fast2SMS transport failure: %s", type(exc).__name__)
        raise HTTPException(502, "SMS service temporarily unavailable") from exc
    if data.get("return") is not True:
        logger.warning("Fast2SMS rejected OTP: status_code=%s http=%s", data.get("status_code"), resp.status_code)
        if resp.status_code in (401, 403) or data.get("status_code") in (412, 990):
            raise HTTPException(502, "SMS provider rejected our API key")
        raise HTTPException(502, "Could not send the OTP SMS right now")
