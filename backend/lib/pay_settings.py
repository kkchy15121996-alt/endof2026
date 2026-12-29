"""Payment settings singleton (merged from Kapa Pay suite). Admin enters gateway keys in the panel;
secrets are stored server-side, masked on every read and preserved when a masked value is sent back."""

import copy
import os
from dataclasses import dataclass

from lib.db import db

SID = "singleton_config"
DEMO_PREFIX = "rzp_test_demo"  # the dummy test key: checkout runs as a clearly-labelled DEMO payment

SECRET_FIELDS: dict[str, list[str]] = {
    "razorpay": ["test_key_secret", "live_key_secret", "webhook_secret"],
    "cashfree": ["secret_key", "webhook_secret"],
    "phonepe": ["client_secret", "salt_key"],
    "paytm": ["merchant_key"],
    "payu": ["merchant_salt"],
    "zoho": ["client_secret", "refresh_token"],
    "stripe": ["secret_key", "webhook_secret"],
    "paypal": ["client_secret"],
    "gokwik": ["app_secret"],
    "upi_direct": ["webhook_secret"],
}
INDIA = ["razorpay", "cashfree", "phonepe", "paytm", "payu", "zoho"]
INTL = ["stripe", "paypal"]

DEFAULT: dict = {
    "_id": SID,
    "cod": {"enabled": True, "extra_fee": 0, "allow_customer_cancellation": True},
    "india_gateways": {
        "active_provider": "razorpay",
        "razorpay": {"enabled": True, "mode": "test",
                     "test_key_id": "rzp_test_DEMO00000000", "test_key_secret": "demo_secret_not_real",
                     "live_key_id": "", "live_key_secret": "", "webhook_secret": "",
                     "status_test": "demo", "status_live": "disconnected"},
        "cashfree": {"enabled": False, "app_id": "", "secret_key": "", "webhook_secret": "", "status": "disconnected"},
        "phonepe": {"enabled": False, "merchant_id": "", "client_id": "", "client_secret": "", "salt_key": "", "salt_index": "1", "status": "disconnected"},
        "paytm": {"enabled": False, "mid": "", "merchant_key": "", "website_name": "DEFAULT", "industry_type": "Retail", "status": "disconnected"},
        "payu": {"enabled": False, "merchant_key": "", "merchant_salt": "", "status": "disconnected"},
        "zoho": {"enabled": False, "account_id": "", "client_id": "", "client_secret": "", "refresh_token": "", "status": "disconnected"},
    },
    "international_gateways": {
        "active_provider": "stripe",
        "stripe": {"enabled": False, "publishable_key": "", "secret_key": "", "webhook_secret": "", "settlement_currency": "USD", "status": "disconnected"},
        "paypal": {"enabled": False, "client_id": "", "client_secret": "", "status": "disconnected"},
    },
    "gokwik": {"enabled": False, "mid": "", "app_id": "", "app_secret": "", "environment": "production", "status": "disconnected"},
    "upi_direct": {
        "enabled": True, "vpa": "kapabookbazaar69179.rzpx@icici", "merchant_name": "KAPA BOOK BAZAAR",
        "time_to_pay_mins": 15, "verification_mode": "with_confirmation", "webhook_secret": "",
    },
}


def mask(v: str | None) -> str:
    if not v:
        return ""
    return "•" * 8 if len(v) <= 4 else v[:4] + "••••••••" + v[-2:]


def is_masked(v: object) -> bool:
    return isinstance(v, str) and "••" in v


def _section(doc: dict, provider: str) -> dict:
    if provider in INDIA:
        return doc.setdefault("india_gateways", {}).setdefault(provider, {})
    if provider in INTL:
        return doc.setdefault("international_gateways", {}).setdefault(provider, {})
    return doc.setdefault(provider, {})


def provider_section(doc: dict, provider: str) -> dict:
    return _section(doc, provider)


def mask_doc(doc: dict) -> dict:
    out = copy.deepcopy(doc)
    out.pop("_id", None)
    for provider, fields in SECRET_FIELDS.items():
        sec = _section(out, provider)
        for f in fields:
            if sec.get(f):
                sec[f] = mask(sec[f])
    return out


def preserve(incoming: dict, stored: dict) -> dict:
    """A masked or empty secret coming back from the form keeps the stored value."""
    for provider, fields in SECRET_FIELDS.items():
        top = "india_gateways" if provider in INDIA else "international_gateways" if provider in INTL else provider
        if top not in incoming:
            continue
        sec = _section(incoming, provider)
        old = _section(copy.deepcopy(stored), provider)
        for f in fields:
            if f in sec and (is_masked(sec[f]) or sec[f] == ""):
                sec[f] = old.get(f, "")
    return incoming


def _merge(base: dict, extra: dict) -> dict:
    for k, v in extra.items():
        if isinstance(v, dict) and isinstance(base.get(k), dict):
            _merge(base[k], v)
        else:
            base[k] = v
    return base


async def get_settings() -> dict:
    doc = await db.payment_settings.find_one({"_id": SID})
    if not doc:
        doc = copy.deepcopy(DEFAULT)
        await db.payment_settings.insert_one(copy.deepcopy(doc))
    return _merge(copy.deepcopy(DEFAULT), doc)  # newly-added defaults appear on old docs


@dataclass
class RzpCreds:
    key_id: str
    secret: str
    mode: str  # test | live
    demo: bool  # test mode with the dummy (or no) key → simulated payment, no money moves
    webhook_secret: str
    enabled: bool

    @property
    def usable(self) -> bool:
        return self.enabled and (self.demo or bool(self.key_id and self.secret))


async def razorpay_creds() -> RzpCreds:
    r = (await get_settings())["india_gateways"]["razorpay"]
    mode = "live" if r.get("mode") == "live" else "test"
    kid, sec = (r.get(f"{mode}_key_id") or "").strip(), (r.get(f"{mode}_key_secret") or "").strip()
    env_id = os.environ.get("RAZORPAY_KEY_ID", "")
    if not (kid and sec) and env_id.startswith(f"rzp_{mode}_"):  # keys added through the platform key card
        kid, sec = env_id, os.environ.get("RAZORPAY_KEY_SECRET", "")
    demo = mode == "test" and (not (kid and sec) or kid.lower().startswith(DEMO_PREFIX))
    wh = r.get("webhook_secret") or os.environ.get("RAZORPAY_WEBHOOK_SECRET", "")
    return RzpCreds(kid, sec, mode, demo, wh, bool(r.get("enabled", True)))
