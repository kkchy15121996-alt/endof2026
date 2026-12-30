"""KapaCoins wallet, offers, attribution and settlement APIs."""

from datetime import datetime, timezone, timedelta
import uuid

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from pymongo.errors import DuplicateKeyError

from lib.auth import current_user, require_admin, require_user
from lib.db import db

public = APIRouter()
partner = APIRouter(prefix="/partner")
admin = APIRouter(prefix="/admin")

DEFAULT_RULES = {
    "coin_to_inr_rate": 1.0,
    "max_coin_discount_pct": 50,
    "reel_watch_coins": 2,
    "quiz_complete_coins": 10,
    "mock_test_coins": 25,
    "daily_streak_coins": 5,
    "partner_offer_min_coins": 10,
    "partner_offer_max_coins": 500,
    "referral_visit_coins": 2,
    "referral_conversion_coins": 10,
}

DEFAULT_CATEGORIES = [
    ("exam-course-deals", "Exam & Course Deals", ["Test Series Discounts", "Teacher Batch Coupons", "Free PDF Bundles"]),
    ("student-essentials", "Student Essentials", ["Books & Stationery", "Laptops & Gadgets", "Broadband & SIM Deals"]),
    ("earn-extra-coins", "Earn Extra Coins", ["Partner App Tasks", "Referral & Streak Boosters", "Daily Spin / Quiz Bonus"]),
]


def _now():
    return datetime.now(timezone.utc)


def _id():
    return uuid.uuid4().hex


def _user_id(user):
    return str(user.get("id") or user.get("user_id") or "")


async def _settings():
    doc = await db.site_settings.find_one({"key": "main"}, {"_id": 0}) or {}
    return {**DEFAULT_RULES, **(doc.get("coin_economy") or {}), "partner_revenue_share_pct": float(doc.get("partner_revenue_share_pct", 15) or 0)}


async def ensure_defaults():
    """Create indexes and seed the editable initial folders once."""
    try:
        await db.coin_ledger.create_index("event_key", unique=True, sparse=True)
        await db.coin_wallets.create_index("user_id", unique=True)
        await db.offer_redemptions.create_index("id", unique=True)
    except Exception:
        # Startup must remain available if an older DB contains duplicate rows.
        pass
    for slug, name, children in DEFAULT_CATEGORIES:
        parent = await db.offer_categories.find_one({"slug": slug})
        if not parent:
            parent = {"id": _id(), "slug": slug, "name": name, "parent_id": "", "order": len(await db.offer_categories.find({"parent_id": ""}).to_list(100)), "is_active": True, "created_at": _now()}
            await db.offer_categories.insert_one(parent)
        for order, child_name in enumerate(children):
            if not await db.offer_categories.find_one({"parent_id": parent["id"], "name": child_name}):
                await db.offer_categories.insert_one({"id": _id(), "slug": f"{slug}-{order+1}", "name": child_name, "parent_id": parent["id"], "order": order, "is_active": True, "created_at": _now()})


async def _wallet(user_id):
    return await db.coin_wallets.find_one_and_update(
        {"user_id": user_id},
        {"$setOnInsert": {"user_id": user_id, "balance": 0, "lifetime_earned": 0, "lifetime_redeemed": 0, "created_at": _now()}},
        upsert=True,
        return_document=True,
    )


async def _award(user_id: str, amount: int, activity: str, source: str, event_key: str, partner_id: str = ""):
    if amount <= 0:
        return None
    try:
        await db.coin_ledger.insert_one({"id": _id(), "user_id": user_id, "delta": amount, "activity": activity, "source": source, "event_key": event_key, "partner_id": partner_id, "created_at": _now()})
    except DuplicateKeyError:
        return None
    wallet = await db.coin_wallets.find_one_and_update(
        {"user_id": user_id},
        {"$inc": {"balance": amount, "lifetime_earned": amount}, "$setOnInsert": {"created_at": _now()}},
        upsert=True,
        return_document=True,
    )
    entry = await db.coin_ledger.find_one({"event_key": event_key}, {"_id": 0})
    if entry:
        entry["balance"] = int((wallet or {}).get("balance", 0))
    return entry


async def _spend(user_id: str, amount: int, activity: str, source: str, event_key: str, partner_id: str = ""):
    if amount <= 0:
        raise HTTPException(422, "Coin amount must be positive")
    try:
        await db.coin_ledger.insert_one({"id": _id(), "user_id": user_id, "delta": -amount, "activity": activity, "source": source, "event_key": event_key, "partner_id": partner_id, "created_at": _now()})
    except DuplicateKeyError:
        raise HTTPException(409, "This redemption was already processed")
    result = await db.coin_wallets.update_one({"user_id": user_id, "balance": {"$gte": amount}}, {"$inc": {"balance": -amount, "lifetime_redeemed": amount}})
    if not result.modified_count:
        await db.coin_ledger.delete_one({"event_key": event_key})
        raise HTTPException(400, "Not enough KapaCoins")
    wallet = await db.coin_wallets.find_one({"user_id": user_id}, {"_id": 0, "balance": 1}) or {}
    await db.coin_ledger.update_one({"event_key": event_key}, {"$set": {"balance": wallet.get("balance", 0)}})
    return wallet


async def _claim_daily_login(user):
    uid = _user_id(user)
    today = _now().date().isoformat()
    wallet = await _wallet(uid)
    if wallet.get("last_login_reward_date") != today:
        rules = await _settings()
        claimed = await db.coin_wallets.update_one({"user_id": uid, "last_login_reward_date": {"$ne": today}}, {"$set": {"last_login_reward_date": today}})
        if claimed.modified_count:
            await _award(uid, int(rules["daily_streak_coins"]), "Daily login streak", "daily_login", f"daily-login:{uid}:{today}")


@public.get("/wallet")
async def get_wallet(user: dict = Depends(require_user)):
    await _claim_daily_login(user)
    uid = _user_id(user)
    wallet = await _wallet(uid)
    entries = await db.coin_ledger.find({"user_id": uid}, {"_id": 0}).sort("created_at", -1).to_list(500)
    rules = await _settings()
    breakdown = {"Reels": 0, "CBT Tests": 0, "Offers": 0, "Referrals": 0, "Other": 0}
    saved_coins = 0
    for entry in entries:
        source = str(entry.get("source", ""))
        delta = int(entry.get("delta", 0))
        if delta > 0:
            group = "Reels" if source in {"reel_watch", "reel_quiz"} else "CBT Tests" if source in {"mock_test", "test"} else "Offers" if source.startswith(("partner_offer", "offer")) else "Referrals" if source.startswith("referral") else "Other"
            breakdown[group] += delta
        if delta < 0:
            saved_coins += abs(delta)
    return {"wallet": {"balance": wallet.get("balance", 0), "lifetime_earned": wallet.get("lifetime_earned", 0), "lifetime_redeemed": wallet.get("lifetime_redeemed", 0), "rupee_value": round(wallet.get("balance", 0) * rules["coin_to_inr_rate"], 2)}, "ledger": entries, "rules": rules, "analytics": {"earned_by_category": [{"category": key, "coins": value} for key, value in breakdown.items() if value], "rupees_saved": round(saved_coins * float(rules["coin_to_inr_rate"]), 2)}}


@public.post("/wallet/earn")
async def earn_coins(body: dict, user: dict = Depends(require_user)):
    source = str(body.get("source", ""))
    rules = await _settings()
    amounts = {"reel_watch": int(rules["reel_watch_coins"]), "reel_quiz": int(rules["quiz_complete_coins"]), "mock_test": int(rules["mock_test_coins"])}
    if source not in amounts:
        raise HTTPException(422, "Unsupported coin earning action")
    ref = str(body.get("reference_id", "")).strip()
    if not ref:
        raise HTTPException(422, "A reference id is required")
    if source == "reel_quiz":
        reel = await db.exam_reels.find_one({"id": ref})
        if not reel or len(reel.get("quiz_questions") or []) < 5:
            raise HTTPException(400, "Only a completed 5-question reel quiz earns coins")
    if source == "mock_test":
        attempt = await db.test_attempts.find_one({"id": ref, "user_id": _user_id(user)})
        if not attempt or not attempt.get("submitted_at"):
            raise HTTPException(400, "Submit the full mock test before claiming coins")
    entry = await _award(_user_id(user), amounts[source], {"reel_watch": "Watched a Reel", "reel_quiz": "Completed a 5-question Reel Quiz", "mock_test": "Completed an NTA CBT mock test"}[source], source, f"{source}:{_user_id(user)}:{ref}")
    return {"earned": entry["delta"] if entry else 0, "duplicate": entry is None}


@public.get("/offers/catalog")
async def offer_catalog():
    categories = await db.offer_categories.find({"is_active": {"$ne": False}}, {"_id": 0}).sort("order", 1).to_list(1000)
    offers = await db.offers_catalog.find({"status": "approved", "is_active": {"$ne": False}}, {"_id": 0}).sort("created_at", -1).to_list(1000)
    return {"categories": categories, "offers": offers}


async def _track_offer_event(offer_id: str, event: str, body: dict | None, user: dict | None):
    offer = await db.offers_catalog.find_one({"id": offer_id, "status": "approved", "is_active": {"$ne": False}})
    if not offer:
        raise HTTPException(404, "Offer not found")
    attribution = {"id": _id(), "offer_id": offer_id, "partner_id": offer.get("partner_id", ""), "source": str((body or {}).get("source", "offers_dropdown")), "user_id": _user_id(user) if user else "", "city": str((body or {}).get("city", (user or {}).get("city", ""))), "state": str((body or {}).get("state", (user or {}).get("state", ""))), "event": event, "created_at": _now()}
    await db.offer_traffic.insert_one(attribution)
    if event == "click":
        await db.offers_catalog.update_one({"id": offer_id}, {"$inc": {"clicks": 1}})
    return {"tracking_url": offer.get("tracking_url") or offer.get("referral_url") or "", "tracked": True}


@public.post("/offers/{offer_id}/view")
async def track_offer_view(offer_id: str, body: dict | None = None, user: dict | None = Depends(current_user)):
    return await _track_offer_event(offer_id, "view", body, user)


@public.post("/offers/{offer_id}/click")
async def track_offer_click(offer_id: str, body: dict | None = None, user: dict | None = Depends(current_user)):
    return await _track_offer_event(offer_id, "click", body, user)


@public.post("/offers/{offer_id}/claim")
async def claim_offer(offer_id: str, body: dict | None = None, user: dict = Depends(require_user)):
    offer = await db.offers_catalog.find_one({"id": offer_id, "status": "approved", "is_active": {"$ne": False}})
    if not offer:
        raise HTTPException(404, "Offer not found")
    uid = _user_id(user)
    redemption_id = _id()
    reward = int(offer.get("coins_earned", 0))
    redeem = int(offer.get("coins_required", 0))
    target_course_id = str(offer.get("target_course_id", ""))
    target_course = None
    if target_course_id:
        target_course = await db.courses.find_one({"id": target_course_id, "published": True}, {"_id": 0})
        if not target_course:
            raise HTTPException(409, "This course reward is no longer available")
        from lib.access import active_course_ids
        if target_course_id in await active_course_ids(user):
            raise HTTPException(409, "You already have access to this course")
    if redeem:
        await _spend(uid, redeem, f"Unlocked offer: {offer['title']}", f"offer:{offer_id}", f"offer-redeem:{uid}:{offer_id}:{redemption_id}")
    if target_course:
        from lib.access import grant
        is_subscription = target_course.get("kind") == "subscription"
        await grant(uid, target_course_id, "subscription" if is_subscription else "course", _now() + timedelta(days=30) if is_subscription else None, f"coins:{redemption_id}")
    redemption = {"id": redemption_id, "offer_id": offer_id, "user_id": uid, "partner_id": offer.get("partner_id", ""), "coins_earned": reward, "coins_redeemed": redeem, "commission_inr": float(offer.get("commission_inr", 0)), "status": "claimed", "created_at": _now()}
    await db.offer_redemptions.insert_one(redemption)
    if reward:
        await _award(uid, reward, f"Claimed offer: {offer['title']}", f"partner_offer:{offer_id}", f"offer-earn:{uid}:{redemption_id}", offer.get("partner_id", ""))
    await db.offer_traffic.insert_one({"id": _id(), "offer_id": offer_id, "partner_id": offer.get("partner_id", ""), "source": str((body or {}).get("source", "offers_dropdown")), "user_id": uid, "event": "claim", "created_at": _now()})
    await db.offers_catalog.update_one({"id": offer_id}, {"$inc": {"claims": 1}})
    return {"redemption": jsonable_encoder(redemption), "tracking_url": offer.get("tracking_url") or offer.get("referral_url") or "", "unlocked_course_id": target_course_id}


@public.post("/wallet/redeem")
async def redeem_catalog_item(body: dict, user: dict = Depends(require_user)):
    offer_id = str(body.get("offer_id", ""))
    offer = await db.offers_catalog.find_one({"id": offer_id, "status": "approved", "is_active": {"$ne": False}})
    if not offer:
        raise HTTPException(404, "Reward not found")
    if not int(offer.get("coins_required", 0)):
        raise HTTPException(400, "This reward does not require coins")
    result = await claim_offer(offer_id, {"source": "wallet"}, user)
    return result


@partner.post("/offers")
async def submit_partner_offer(body: dict, user: dict = Depends(require_user)):
    if not user.get("partner_id"):
        raise HTTPException(403, "partner access only")
    title = str(body.get("title", "")).strip()
    category_id = str(body.get("category_id", "")).strip()
    if not title or not category_id:
        raise HTTPException(422, "Title and category are required")
    rules = await _settings()
    reward = max(int(rules["partner_offer_min_coins"]), min(int(rules["partner_offer_max_coins"]), int(body.get("coins_earned", 10))))
    offer = {"id": _id(), "partner_id": str(user["partner_id"]), "partner_name": user.get("name", "Partner"), "title": title, "description": str(body.get("description", "")), "brand_name": str(body.get("brand_name", user.get("name", "Partner"))), "logo_url": str(body.get("logo_url", "")), "discount_text": str(body.get("discount_text", "")), "category_id": category_id, "tracking_url": str(body.get("tracking_url", "")), "coins_earned": reward, "coins_required": max(0, int(body.get("coins_required", 0))), "commission_inr": max(0, float(body.get("commission_inr", 0))), "status": "pending", "is_active": True, "clicks": 0, "claims": 0, "created_at": _now()}
    await db.offers_catalog.insert_one(offer)
    return {"offer": jsonable_encoder({k: v for k, v in offer.items() if k != "_id"}), "status": "pending"}


@partner.get("/offers/analytics")
async def partner_offer_analytics(user: dict = Depends(require_user)):
    if not user.get("partner_id"):
        raise HTTPException(403, "partner access only")
    pid = str(user["partner_id"])
    offers = await db.offers_catalog.find({"partner_id": pid}, {"_id": 0}).to_list(1000)
    traffic = await db.offer_traffic.find({"partner_id": pid}, {"_id": 0}).to_list(10000)
    redemptions = await db.offer_redemptions.find({"partner_id": pid}, {"_id": 0}).to_list(10000)
    settings = await _settings()
    rate = float(settings.get("partner_revenue_share_pct", 15)) / 100
    gross = sum(float(row.get("commission_inr", 0)) for row in redemptions)
    clicks = [row for row in traffic if row.get("event") == "click"]
    unique = len({row.get("user_id") for row in clicks if row.get("user_id")})
    sources, daily, locations = {}, {}, {}
    for row in traffic:
        source = row.get("source", "unknown")
        if row.get("event") == "click": sources[source] = sources.get(source, 0) + 1
        day = row.get("created_at").date().isoformat() if isinstance(row.get("created_at"), datetime) else "unknown"
        daily.setdefault(day, {"date": day, "views": 0, "clicks": 0, "conversions": 0})
        if row.get("event") in {"view", "click", "claim"}:
            daily[day][{"view":"views","click":"clicks","claim":"conversions"}[row["event"]]] += 1
        place = row.get("city") or row.get("state") or "Not provided"
        locations[place] = locations.get(place, 0) + 1
    return {"offers": offers, "kpis": {"views": sum(1 for row in traffic if row.get("event")=="view"), "clicks": len(clicks), "unique_students": unique, "conversions": len(redemptions), "gross_commission_inr": round(gross, 2), "platform_payable_inr": round(gross * rate, 2), "vendor_earnings_inr": round(gross * (1-rate), 2), "coins_issued": sum(int(x.get("coins_earned", 0)) for x in redemptions), "coins_redeemed": sum(int(x.get("coins_redeemed", 0)) for x in redemptions)}, "daily": sorted(daily.values(), key=lambda x: x["date"]), "sources": [{"source": k, "clicks": v} for k,v in sources.items()], "locations": [{"location": k, "traffic": v} for k,v in locations.items()], "roi": [{"id": o["id"], "title": o["title"], "clicks": o.get("clicks",0), "claims": o.get("claims",0), "commission_inr": round(sum(float(r.get("commission_inr",0)) for r in redemptions if r.get("offer_id")==o["id"]),2)} for o in offers]}


@admin.get("/offer-categories")
async def admin_categories(_admin: dict = Depends(require_admin)):
    return await db.offer_categories.find({}, {"_id": 0}).sort("order", 1).to_list(1000)


@admin.post("/offer-categories")
async def create_category(body: dict, _admin: dict = Depends(require_admin)):
    name = str(body.get("name", "")).strip()
    if not name:
        raise HTTPException(422, "Category name is required")
    item = {"id": _id(), "name": name, "slug": str(body.get("slug", name.lower().replace(" ", "-"))), "parent_id": str(body.get("parent_id", "")), "order": int(body.get("order", 0)), "is_active": bool(body.get("is_active", True)), "created_at": _now()}
    await db.offer_categories.insert_one(item)
    return jsonable_encoder({k:v for k,v in item.items() if k != "_id"})


@admin.put("/offer-categories/{category_id}")
async def update_category(category_id: str, body: dict, _admin: dict = Depends(require_admin)):
    fields = {k:v for k,v in body.items() if k in {"name", "slug", "parent_id", "order", "is_active"}}
    result = await db.offer_categories.update_one({"id": category_id}, {"$set": fields})
    if not result.matched_count: raise HTTPException(404, "Category not found")
    return {"ok": True}


@admin.delete("/offer-categories/{category_id}")
async def delete_category(category_id: str, _admin: dict = Depends(require_admin)):
    if await db.offer_categories.count_documents({"parent_id": category_id}): raise HTTPException(409, "Move or delete sub-categories first")
    await db.offer_categories.delete_one({"id": category_id})
    return {"ok": True}


@admin.get("/offers")
async def admin_offers(_admin: dict = Depends(require_admin)):
    return await db.offers_catalog.find({}, {"_id": 0}).sort("created_at", -1).to_list(2000)


@admin.post("/offers")
async def create_offer(body: dict, _admin: dict = Depends(require_admin)):
    offer = {**body, "id": _id(), "status": str(body.get("status", "approved")), "is_active": bool(body.get("is_active", True)), "clicks": 0, "claims": 0, "created_at": _now()}
    if not str(offer.get("title", "")).strip() or not str(offer.get("category_id", "")).strip(): raise HTTPException(422, "Title and category are required")
    await db.offers_catalog.insert_one(offer)
    return jsonable_encoder({k:v for k,v in offer.items() if k != "_id"})


@admin.put("/offers/{offer_id}")
async def update_offer(offer_id: str, body: dict, _admin: dict = Depends(require_admin)):
    fields = {k:v for k,v in body.items() if k not in {"id", "_id", "created_at", "partner_id"}}
    result = await db.offers_catalog.update_one({"id": offer_id}, {"$set": fields})
    if not result.matched_count: raise HTTPException(404, "Offer not found")
    return {"ok": True}


@admin.delete("/offers/{offer_id}")
async def delete_offer(offer_id: str, _admin: dict = Depends(require_admin)):
    await db.offers_catalog.delete_one({"id": offer_id})
    return {"ok": True}


@admin.get("/coin-analytics")
async def coin_analytics(_admin: dict = Depends(require_admin)):
    partners = await db.users.find({"partner_id": {"$exists": True, "$ne": ""}}, {"_id": 0, "password_hash": 0}).to_list(2000)
    settings = await _settings()
    share = float(settings.get("partner_revenue_share_pct", 15)) / 100
    rows = []
    for p in partners:
        pid = str(p.get("partner_id"))
        offers = await db.offers_catalog.find({"partner_id": pid}).to_list(1000)
        redemptions = await db.offer_redemptions.find({"partner_id": pid}).to_list(10000)
        clicks = sum(int(o.get("clicks",0)) for o in offers)
        gross = sum(float(r.get("commission_inr",0)) for r in redemptions)
        paid_doc = await db.partner_commission_settlements.find_one({"partner_id":pid}) or {}
        rows.append({"partner_id":pid,"vendor_name":p.get("name") or p.get("email"),"clicks":clicks,"claims":len(redemptions),"commission_owed_inr":round(gross*share,2),"commission_paid_inr":float(paid_doc.get("paid_inr",0)),"settled":bool(paid_doc.get("settled",False)),"coins_issued":sum(int(r.get("coins_earned",0)) for r in redemptions),"coins_redeemed":sum(int(r.get("coins_redeemed",0)) for r in redemptions)})
    return {"partners":rows,"total_wallets":await db.coin_wallets.count_documents({}),"total_issued":int((await db.coin_ledger.aggregate([{"$match":{"delta":{"$gt":0}}},{"$group":{"_id":None,"total":{"$sum":"$delta"}}}]).to_list(1) or [{}])[0].get("total",0)),"total_redeemed":int((await db.coin_ledger.aggregate([{"$match":{"delta":{"$lt":0}}},{"$group":{"_id":None,"total":{"$sum":"$delta"}}}]).to_list(1) or [{}])[0].get("total",0))}


@admin.put("/partner-commission/{partner_id}/settlement")
async def settle_partner(partner_id: str, body: dict, _admin: dict = Depends(require_admin)):
    await db.partner_commission_settlements.update_one({"partner_id":partner_id},{"$set":{"settled":bool(body.get("settled")),"paid_inr":float(body.get("paid_inr",0)),"updated_at":_now()}},upsert=True)
    return {"ok":True}


@admin.put("/site-settings/coin-economy")
async def update_coin_rules(body: dict, _admin: dict = Depends(require_admin)):
    updates = {key: body[key] for key in DEFAULT_RULES if key in body}
    for key, value in updates.items():
        if not isinstance(value, (int,float)) or value < 0 or value > (10000 if key.endswith("inr_rate") else 100):
            raise HTTPException(422, f"Invalid value for {key}")
    await db.site_settings.update_one({"key":"main"},{"$set":{"coin_economy":{**await _settings(),**updates}}},upsert=True)
    return {"coin_economy":await _settings()}
