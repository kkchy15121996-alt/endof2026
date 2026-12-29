"""Shipping suite (merged from Kapa Ship): courier partners, delivery charges, serviceable pincodes,
hyperlocal pricing, returns policy, carrier status webhooks. Admin routes require the admin role."""

import copy
import math
import re
import uuid
from typing import Any

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel

from lib.auth import require_admin
from lib.db import db
from lib.orders import LABELS, STEPS, event, now_iso

admin_router = APIRouter(prefix="/admin/shipping", dependencies=[Depends(require_admin)])
public_router = APIRouter(prefix="/shipping")
SID = "singleton_shipping"
TIMEOUT = 12

# fields: (key, label, secret, placeholder)
CARRIERS: dict[str, dict[str, Any]] = {
    "shiprocket": {"name": "Shiprocket", "blurb": "Aggregator with 25+ couriers, real-time rates, one-click AWB labels", "fields": [("email", "Account email", False, "you@store.com"), ("password", "API user password", True, ""), ("pickup_location_name", "Pickup location name", False, "Primary")], "verify": "real"},
    "one_delhivery": {"name": "one.delhivery.com", "blurb": "Direct Delhivery B2C Surface & Express, waybill creation, tracking", "fields": [("api_token", "API token", True, ""), ("client_id", "Client ID", False, ""), ("warehouse_name", "Warehouse name", False, "")], "verify": "real"},
    "velocity_shipping": {"name": "Velocity Shipping", "blurb": "Multi-courier aggregator: Delhivery, DTDC, Ekart, XpressBees", "fields": [("api_key", "API key", True, "")], "verify": "format"},
    "shipping_xpress": {"name": "Shipping Xpress", "blurb": "Token-based automated order creation & live tracking", "fields": [("token", "API token", True, "")], "verify": "format"},
    "easypost": {"name": "EasyPost (International)", "blurb": "Cross-border aggregator: USPS, UPS, FedEx, DHL Express", "fields": [("api_key", "API key", True, "EZAK…")], "verify": "real"},
    "shipday": {"name": "Shipday", "blurb": "Local last-mile delivery: auto-create & dispatch orders, live status webhook", "fields": [("api_key", "API key", True, ""), ("pickup_pincode", "Pickup pincode", False, "301019"), ("pickup_label", "Pickup location label", False, "Store Pickup")], "verify": "real", "webhook": True},
    "shipmozo": {"name": "Shipmozo", "blurb": "Multi-courier aggregator with public/private API key pair", "fields": [("public_key", "Public key", False, ""), ("secret_key", "Secret key", True, "")], "verify": "format"},
    "shadowfax": {"name": "Shadowfax", "blurb": "Direct Shadowfax seller-pickup: AWB, live tracking, custom rate cards", "fields": [("token", "API token", True, ""), ("client_id", "Client ID", False, "")], "verify": "real", "webhook": True},
    "fship": {"name": "FShip", "blurb": "Multi-courier aggregator: BlueDart, Xpressbees, Delhivery, Ecom", "fields": [("api_token", "API token", True, "")], "verify": "format"},
    "dtdc": {"name": "DTDC", "blurb": "Direct DTDC account: consignment number, 4x6 labels, live rates", "fields": [("customer_code", "Customer code", False, ""), ("api_key", "API key", True, "")], "verify": "format"},
    "india_post": {"name": "India Post", "blurb": "Speed Post / Registered Parcel, national rural reach", "fields": [("customer_id", "Customer ID", False, ""), ("contract_id", "Contract ID", False, "")], "verify": "format"},
    "nimbuspost": {"name": "NimbusPost", "blurb": "Multi-courier aggregator: live rates, instant AWB, auto-pickup", "fields": [("email", "Account email", False, ""), ("password", "Password", True, "")], "verify": "real"},
    "shipprime": {"name": "ShipPrime", "blurb": "Multi-courier aggregator with API rate estimation", "fields": [("api_key", "API key", True, "")], "verify": "format"},
    "parcelx": {"name": "ParcelX", "blurb": "Multi-courier: Delhivery, Amazon, BlueDart, XpressBees", "fields": [("access_key", "Access key", False, ""), ("secret_key", "Secret key", True, ""), ("warehouse_id", "ParcelX warehouse ID (optional)", False, ""), ("pickup_pincode", "Pickup pincode", False, "400001")], "verify": "real"},
    "sharkship": {"name": "Sharkship", "blurb": "Multi-courier aggregator for surface and air bookings", "fields": [("api_key", "API key", True, "")], "verify": "format"},
}
CARRIER_SECRETS = {k: [f[0] for f in v["fields"] if f[2]] + (["token"] if k in ("shiprocket", "nimbuspost") else []) for k, v in CARRIERS.items()}

INDIAN_STATES = ["Andaman and Nicobar Islands", "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chandigarh", "Chhattisgarh", "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Goa", "Gujarat", "Haryana", "Himachal Pradesh", "Jammu and Kashmir", "Jharkhand", "Karnataka", "Kerala", "Ladakh", "Lakshadweep", "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Puducherry", "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand", "West Bengal"]


def _default_carrier(key: str) -> dict:
    d: dict[str, Any] = {"connected": False, "status": "disconnected", "last_error": ""}
    for f, _, _, ph in CARRIERS[key]["fields"]:
        d[f] = ph if f in ("pickup_pincode", "pickup_label") else ""
    if key in ("shiprocket", "nimbuspost"):
        d["token"] = ""
    if key == "shipday":
        d["webhook_token"] = uuid.uuid4().hex
    return d


DEFAULT: dict = {
    "_id": SID,
    "stats": {"total_shipments_booked": 0},
    "pickup_address": {"label": "Store Pickup", "pincode": "301019", "city": "Bhiwadi", "state": "Rajasthan", "address_line_1": "", "address_line_2": "", "contact_name": "", "contact_phone": ""},
    "courier_partners": {k: _default_carrier(k) for k in CARRIERS},
    "delivery_charge_groups": [{
        "group_id": "grp_all_india", "name": "All of India (everyone else)", "applies_to": "all_india", "selected_states": [],
        "charges": [{"charge_id": "chg_std", "charge_name": "Standard Delivery", "charge_type": "flat", "charge_amount": 49, "free_above_order_value": 499, "min_delivery_days": 3, "max_delivery_days": 7}],
    }],
    "serviceable_area": {"restrict_pincodes": False, "allowed_pincodes": []},
    "hyperlocal_shadowfax": {
        "enabled": False, "environment": "production", "api_token": "", "store_code": "", "store_pincode": "301019",
        "latitude": 28.2014, "longitude": 76.8276, "max_radius_km": 10, "packing_time_mins": 15, "send_cod_orders": True,
        "pricing": {"base_fare": 45, "base_covers_first_km": 3, "then_per_km": 9, "cod_collection_fee": 15, "gst_on_freight_pct": 18, "road_distance_factor": 1.3},
        "eta": {"rider_dispatch_time_mins": 20, "riding_time_per_km_mins": 3},
    },
    "returns_policy": {"enabled": True, "accept_damaged_wrong_only": True, "return_window_days": 7},
}


def mask(v: str | None) -> str:
    if not v:
        return ""
    return "•" * 8 if len(v) <= 4 else v[:4] + "••••••••" + v[-2:]


def _is_masked(v: object) -> bool:
    return isinstance(v, str) and "••" in v


def compute_stats(doc: dict) -> dict:
    pa = doc["pickup_address"]
    return {
        "connected_carriers_count": sum(1 for c in doc["courier_partners"].values() if c.get("connected")),
        "hyperlocal_enabled": bool(doc["hyperlocal_shadowfax"].get("enabled")),
        "pickup_address_configured": bool(pa.get("address_line_1") and pa.get("pincode") and pa.get("contact_phone")),
        "total_shipments_booked": doc.get("stats", {}).get("total_shipments_booked", 0),
    }


def mask_doc(doc: dict) -> dict:
    out = copy.deepcopy(doc)
    out.pop("_id", None)
    for k, secrets in CARRIER_SECRETS.items():
        c = out["courier_partners"].get(k, {})
        for f in secrets:
            if c.get(f):
                c[f] = mask(c[f])
    if out["hyperlocal_shadowfax"].get("api_token"):
        out["hyperlocal_shadowfax"]["api_token"] = mask(out["hyperlocal_shadowfax"]["api_token"])
    out["stats"] = compute_stats(doc)
    return out


async def get_shipping() -> dict:
    doc = await db.shipping_settings.find_one({"_id": SID})
    if not doc:
        doc = copy.deepcopy(DEFAULT)
        await db.shipping_settings.insert_one(copy.deepcopy(doc))
    for k in CARRIERS:
        doc["courier_partners"].setdefault(k, _default_carrier(k))
    for k, v in DEFAULT.items():
        doc.setdefault(k, copy.deepcopy(v))
    return doc


def serviceable(doc: dict, pincode: str) -> tuple[bool, str]:
    sa = doc["serviceable_area"]
    if pincode and not re.fullmatch(r"\d{6}", pincode):
        return False, "Enter a valid 6-digit pincode"
    if sa.get("restrict_pincodes") and pincode and pincode not in sa.get("allowed_pincodes", []):
        return False, "Sorry, we don't deliver to this pincode yet"
    return True, ""


# ---------- settings ----------
class ShippingUpdate(BaseModel):
    pickup_address: dict[str, Any] | None = None
    courier_partners: dict[str, Any] | None = None
    delivery_charge_groups: list[dict[str, Any]] | None = None
    serviceable_area: dict[str, Any] | None = None
    hyperlocal_shadowfax: dict[str, Any] | None = None
    returns_policy: dict[str, Any] | None = None


@admin_router.get("/settings")
async def get_settings():
    return mask_doc(await get_shipping())


@admin_router.get("/catalogue")
async def carrier_catalogue():
    return {
        "carriers": [{"key": k, "name": v["name"], "blurb": v["blurb"], "verify": v["verify"], "webhook": v.get("webhook", False),
                      "fields": [{"key": f, "label": lb, "secret": s, "placeholder": p} for f, lb, s, p in v["fields"]]} for k, v in CARRIERS.items()],
        "states": INDIAN_STATES,
    }


@admin_router.put("/settings")
async def update_settings(payload: ShippingUpdate):
    stored = await get_shipping()
    data = payload.model_dump(exclude_none=True)
    if "courier_partners" in data:
        merged = copy.deepcopy(stored["courier_partners"])
        for k, v in data["courier_partners"].items():
            if k in CARRIERS:
                for f in CARRIER_SECRETS[k]:
                    if f in v and (_is_masked(v[f]) or v[f] == ""):
                        v[f] = stored["courier_partners"].get(k, {}).get(f, "")
                merged.setdefault(k, _default_carrier(k)).update(v)
        data["courier_partners"] = merged
    hl = data.get("hyperlocal_shadowfax")
    if hl is not None and (_is_masked(hl.get("api_token", "")) or hl.get("api_token", "") == ""):
        hl["api_token"] = stored["hyperlocal_shadowfax"].get("api_token", "")
    if "serviceable_area" in data:
        pins = data["serviceable_area"].get("allowed_pincodes", [])
        if isinstance(pins, str):
            pins = re.split(r"[\s,]+", pins)
        data["serviceable_area"]["allowed_pincodes"] = sorted({p.strip() for p in pins if re.fullmatch(r"\d{6}", p.strip())})
    data["updated_at"] = now_iso()
    await db.shipping_settings.update_one({"_id": SID}, {"$set": data}, upsert=True)
    return mask_doc(await get_shipping())


# ---------- carrier test connection ----------
def _fmt(ok: bool, msg: str, verified: bool = True) -> dict:
    return {"success": ok, "message": msg, "verified": verified}


def _need(c: dict, *fields: str) -> None:
    missing = [f for f in fields if not str(c.get(f, "")).strip()]
    if missing:
        raise ValueError(f"Missing: {', '.join(missing)}")


async def _real_test(key: str, c: dict, h: httpx.AsyncClient) -> tuple[dict, dict]:
    if key == "shiprocket":
        _need(c, "email", "password")
        r = await h.post("https://apiv2.shiprocket.in/v1/external/auth/login", json={"email": c["email"], "password": c["password"]})
        j = r.json() if r.content else {}
        if r.status_code == 200 and j.get("token"):
            return _fmt(True, "Shiprocket token generated & verified"), {"token": j["token"]}
        raise ValueError(j.get("message") or f"Shiprocket login failed (HTTP {r.status_code})")
    if key == "shipday":
        _need(c, "api_key")
        r = await h.get("https://api.shipday.com/orders", headers={"Authorization": f"Basic {c['api_key']}"})
        if r.status_code == 200:
            return _fmt(True, "Shipday API connected"), {}
        raise ValueError(f"Shipday rejected the key (HTTP {r.status_code})")
    if key == "parcelx":
        _need(c, "access_key", "secret_key")
        r = await h.get("https://app.parcelx.in/api/v1/warehouse", headers={"x-access-key": c["access_key"], "x-secret-key": c["secret_key"]})
        if r.status_code == 200:
            return _fmt(True, "ParcelX authenticated"), {}
        raise ValueError(f"ParcelX authentication failed (HTTP {r.status_code})")
    if key == "shadowfax":
        _need(c, "token")
        r = await h.get("https://api.shadowfax.in/v2/clients/stores", headers={"Authorization": f"Token {c['token']}"})
        if r.status_code == 200:
            return _fmt(True, "Shadowfax connected"), {}
        raise ValueError(f"Shadowfax rejected the token (HTTP {r.status_code})")
    if key == "easypost":
        _need(c, "api_key")
        r = await h.get("https://api.easypost.com/v2/addresses", params={"page_size": 1}, auth=(c["api_key"], ""))
        if r.status_code == 200:
            return _fmt(True, "EasyPost API key verified"), {}
        raise ValueError(f"EasyPost rejected the key (HTTP {r.status_code})")
    if key == "nimbuspost":
        _need(c, "email", "password")
        r = await h.post("https://api.nimbuspost.com/v1/users/login", json={"email": c["email"], "password": c["password"]})
        j = r.json() if r.content else {}
        if r.status_code == 200 and j.get("status") and j.get("data"):
            return _fmt(True, "NimbusPost login verified"), {"token": j["data"]}
        raise ValueError(j.get("message") or f"NimbusPost login failed (HTTP {r.status_code})")
    # one_delhivery
    _need(c, "api_token")
    r = await h.get("https://track.delhivery.com/c/api/pin-codes/json/", params={"filter_codes": "110001"}, headers={"Authorization": f"Token {c['api_token']}"})
    if r.status_code == 200:
        return _fmt(True, "Delhivery token verified"), {}
    raise ValueError(f"Delhivery rejected the token (HTTP {r.status_code})")


def _format_test(key: str, c: dict) -> tuple[dict, dict]:
    required = [f for f, _, _, _ in CARRIERS[key]["fields"] if f not in ("warehouse_id", "warehouse_name", "client_id", "pickup_location_name")]
    _need(c, *required)
    for f in required:
        if len(str(c[f]).strip()) < 6 and f not in ("pickup_pincode", "pickup_label", "customer_code", "customer_id", "contract_id"):
            raise ValueError(f"{f} looks too short to be valid")
    return _fmt(True, f"{CARRIERS[key]['name']} saved — format valid, not verified live (no public auth endpoint)", verified=False), {}


class TestReq(BaseModel):
    carrier: str
    credentials: dict[str, Any] | None = None


async def _resolve(carrier: str, creds: dict | None) -> dict:
    merged = dict((await get_shipping())["courier_partners"].get(carrier, {}))
    for k, v in (creds or {}).items():
        if not (_is_masked(v) or v == ""):
            merged[k] = v
    return merged


async def _run_test(carrier: str, creds: dict) -> dict:
    if carrier not in CARRIERS:
        raise HTTPException(404, "Unknown carrier")
    try:
        if CARRIERS[carrier]["verify"] == "real":
            async with httpx.AsyncClient(timeout=TIMEOUT) as h:
                res, extra = await _real_test(carrier, creds, h)
        else:
            res, extra = _format_test(carrier, creds)
    except httpx.HTTPError as e:
        res, extra = _fmt(False, f"Network error reaching {CARRIERS[carrier]['name']}: {e.__class__.__name__}"), {}
    except ValueError as e:
        res, extra = _fmt(False, str(e)), {}
    status = "unverified" if res["success"] and not res["verified"] else "healthy" if res["success"] else "error"
    upd = {f"courier_partners.{carrier}.status": status, f"courier_partners.{carrier}.last_error": "" if res["success"] else res["message"],
           f"courier_partners.{carrier}.last_tested_at": now_iso()}
    upd.update({f"courier_partners.{carrier}.{k}": v for k, v in extra.items()})
    await db.shipping_settings.update_one({"_id": SID}, {"$set": upd})
    return res


@admin_router.post("/test-connection")
async def test_connection(req: TestReq):
    return await _run_test(req.carrier, await _resolve(req.carrier, req.credentials))


@admin_router.post("/connect/{carrier}")
async def connect_carrier(carrier: str, req: TestReq):
    if carrier not in CARRIERS:
        raise HTTPException(404, "Unknown carrier")
    creds = await _resolve(carrier, req.credentials)
    save = {k: v for k, v in creds.items() if k not in ("connected", "status", "last_error", "last_tested_at")}
    await db.shipping_settings.update_one({"_id": SID}, {"$set": {f"courier_partners.{carrier}.{k}": v for k, v in save.items()}})
    res = await _run_test(carrier, creds)
    if res["success"]:
        await db.shipping_settings.update_one({"_id": SID}, {"$set": {f"courier_partners.{carrier}.connected": True}})
    return {**res, "settings": mask_doc(await get_shipping())}


@admin_router.post("/disconnect/{carrier}")
async def disconnect_carrier(carrier: str):
    if carrier not in CARRIERS:
        raise HTTPException(404, "Unknown carrier")
    await db.shipping_settings.update_one({"_id": SID}, {"$set": {f"courier_partners.{carrier}": _default_carrier(carrier)}})
    return mask_doc(await get_shipping())


# ---------- hyperlocal ----------
def quote(hl: dict, distance_km: float, cod: bool = True) -> dict:
    p, e = hl["pricing"], hl["eta"]
    road = distance_km * float(p["road_distance_factor"])
    freight = float(p["base_fare"]) + max(0.0, road - float(p["base_covers_first_km"])) * float(p["then_per_km"])
    total = (freight + (float(p["cod_collection_fee"]) if cod else 0)) * (1 + float(p["gst_on_freight_pct"]) / 100)
    eta = int(hl["packing_time_mins"]) + int(e["rider_dispatch_time_mins"]) + road * float(e["riding_time_per_km_mins"])
    return {"distance_km": distance_km, "road_km": round(road, 2), "freight": round(freight, 2), "total": round(total, 2), "eta_mins": math.ceil(eta)}


@public_router.get("/hyperlocal/quote")
async def hyperlocal_quote(distance_km: float = 5, cod: bool = True):
    return quote((await get_shipping())["hyperlocal_shadowfax"], distance_km, cod)


class GeocodeReq(BaseModel):
    query: str


@admin_router.post("/geocode")
async def geocode(req: GeocodeReq):
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT) as h:
            r = await h.get("https://nominatim.openstreetmap.org/search", params={"q": req.query, "format": "json", "limit": 1, "countrycodes": "in"},
                            headers={"User-Agent": "KalamRobot/1.0 (shipping-settings)"})
        data = r.json()
    except Exception as e:
        raise HTTPException(502, f"Geocoder unreachable: {e.__class__.__name__}")
    if not data:
        raise HTTPException(404, "No match for that address")
    return {"latitude": round(float(data[0]["lat"]), 6), "longitude": round(float(data[0]["lon"]), 6), "display_name": data[0].get("display_name")}


# ---------- carrier webhooks ----------
STATUS_MAP = {
    "shipday": {"ORDER_ASSIGNED": "courier_assigned", "ASSIGNED": "courier_assigned", "STARTED": "out_for_delivery", "PICKED_UP": "out_for_delivery", "ORDER_COMPLETED": "delivered", "DELIVERED": "delivered", "ORDER_FAILED": "rto", "FAILED_DELIVERY": "rto", "INCOMPLETE": "rto"},
    "shadowfax": {"allocated": "courier_assigned", "rider_allocated": "courier_assigned", "picked_up": "out_for_delivery", "out_for_delivery": "out_for_delivery", "delivered": "delivered", "rto": "rto", "cancelled": "rto"},
}
GENERIC = {"confirmed": "order_confirmed", "packed": "packed", "ready": "packed", "pickup": "courier_assigned", "picked": "out_for_delivery", "in_transit": "out_for_delivery", "transit": "out_for_delivery", "out for delivery": "out_for_delivery", "delivered": "delivered", "rto": "rto", "returned": "rto"}


def map_status(carrier: str, raw: str) -> str:
    m = STATUS_MAP.get(carrier, {})
    if not raw:
        return "courier_assigned"
    if raw in m or raw.upper() in m:
        return m.get(raw) or m[raw.upper()]
    low = raw.lower().replace("-", "_")
    return next((v for k, v in GENERIC.items() if k in low), "courier_assigned")


def _extract(carrier: str, p: dict) -> dict:
    def g(*ks: str):
        return next((p.get(k) for k in ks if p.get(k) not in (None, "")), None)
    if carrier == "shipday":
        rider = p.get("carrier") or {}
        return {"order_id": g("orderNumber", "order_id"), "raw_status": g("status", "event"), "awb": g("orderId", "awb"), "rider_name": rider.get("name"), "rider_phone": rider.get("phoneNumber"), "tracking_url": g("trackingLink", "tracking_url")}
    if carrier == "shadowfax":
        return {"order_id": g("client_order_id", "order_id"), "raw_status": g("status"), "awb": g("awb_number", "awb"), "rider_name": g("rider_name"), "rider_phone": g("rider_contact", "rider_phone"), "tracking_url": g("tracking_url")}
    return {"order_id": g("order_id", "orderId", "orderNumber", "client_order_id", "reference"), "raw_status": g("status", "current_status", "shipment_status", "event"), "awb": g("awb", "awb_number", "awb_code", "waybill", "tracking_number"), "rider_name": g("rider_name"), "rider_phone": g("rider_phone"), "tracking_url": g("tracking_url", "track_url")}


async def apply_status(order_id: str, status: str, carrier: str = "", extra: dict | None = None, note: str = "") -> bool:
    sets = {"shipping.status": status, "shipping.updated_at": now_iso()}
    if carrier:
        sets["shipping.carrier"] = carrier
    sets.update({f"shipping.{k}": v for k, v in (extra or {}).items() if v})
    via = f" · via {CARRIERS[carrier]['name']}" if carrier in CARRIERS else ""
    res = await db.orders.update_one({"order_id": order_id}, {"$set": sets, "$push": {"shipping.timeline": event(status, f"{LABELS.get(status, status)}{via}{f' · {note}' if note else ''}")}})
    if res.matched_count and status == "courier_assigned":
        await db.shipping_settings.update_one({"_id": SID}, {"$inc": {"stats.total_shipments_booked": 1}})
    return bool(res.matched_count)


async def _ingest(carrier: str, payload: dict, source: str, auth_ok: bool | None) -> dict:
    ex = _extract(carrier, payload)
    status = map_status(carrier, str(ex["raw_status"] or ""))
    found = bool(ex["order_id"]) and bool(await db.orders.find_one({"order_id": ex["order_id"]}, {"_id": 1}))
    result = "rejected" if auth_ok is False else ("unmatched" if not found else "applied")
    if result == "applied":
        await apply_status(ex["order_id"], status, carrier, {k: ex[k] for k in ("awb", "rider_name", "rider_phone", "tracking_url")})
    ev = {"id": str(uuid.uuid4()), "carrier": carrier, "source": source, "received_at": now_iso(),
          "auth": "valid" if auth_ok else ("invalid" if auth_ok is False else "not_required"), "result": result,
          "order_id": ex["order_id"], "status": status, "raw_status": ex["raw_status"], "awb": ex["awb"], "body": payload}
    await db.shipping_webhook_events.insert_one(dict(ev))
    return ev


@public_router.post("/webhook/{carrier}")
async def shipping_webhook(carrier: str, request: Request):
    if carrier not in CARRIERS:
        raise HTTPException(404, "Unknown carrier")
    try:
        payload = await request.json()
    except Exception:
        payload = {}
    auth_ok = None
    if carrier == "shipday":
        token = (await get_shipping())["courier_partners"]["shipday"].get("webhook_token", "")
        sent = request.headers.get("x-webhook-token") or request.headers.get("x-api-key") or ""
        auth_ok = bool(token) and sent == token
    ev = await _ingest(carrier, payload if isinstance(payload, dict) else {}, "live", auth_ok)
    return {"received": True, "result": ev["result"], "event_id": ev["id"]}


@admin_router.get("/webhook-events")
async def list_ship_events(carrier: str | None = None, limit: int = 20):
    q = {"carrier": carrier} if carrier else {}
    return await db.shipping_webhook_events.find(q, {"_id": 0}).sort("received_at", -1).limit(min(limit, 100)).to_list(100)


@admin_router.delete("/webhook-events")
async def clear_ship_events(carrier: str | None = None):
    r = await db.shipping_webhook_events.delete_many({"carrier": carrier} if carrier else {})
    return {"deleted": r.deleted_count}


class TestShipCallback(BaseModel):
    carrier: str = "shipday"
    order_id: str = ""


@admin_router.post("/webhook-events/test")
async def test_ship_callback(req: TestShipCallback):
    """DEMO helper: simulates the courier pushing the next milestone for an order (latest shippable one if none given)."""
    q = {"order_id": req.order_id} if req.order_id else {"needs_shipping": True}
    order = await db.orders.find_one(q, sort=[("created_at", -1)])
    if not order:
        raise HTTPException(404, "Place an order with a delivery item first")
    cur = order.get("shipping", {}).get("status", "order_confirmed")
    nxt = STEPS[min(STEPS.index(cur) + 1, len(STEPS) - 1)] if cur in STEPS else "courier_assigned"
    if req.carrier == "shipday":
        raw = {"courier_assigned": "ORDER_ASSIGNED", "out_for_delivery": "STARTED", "delivered": "ORDER_COMPLETED"}.get(nxt, nxt)
        payload = {"orderNumber": order["order_id"], "status": raw, "orderId": f"SD{uuid.uuid4().hex[:8].upper()}",
                   "carrier": {"name": "Ravi Kumar (demo rider)", "phoneNumber": "+919876543210"}}
        auth: bool | None = True
    else:
        payload = {"order_id": order["order_id"], "status": nxt, "awb": f"AWB{uuid.uuid4().hex[:10].upper()}"}
        auth = None
    return await _ingest(req.carrier, payload, "test", auth)
