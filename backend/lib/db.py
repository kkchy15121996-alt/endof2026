"""Shared Mongo handle — import `client`/`db` from here (server.py, routers, seed.py)."""

import logging
import os
from pathlib import Path

import certifi
from dotenv import load_dotenv
from pymongo import ASCENDING, DESCENDING, IndexModel

load_dotenv(Path(__file__).parent.parent / ".env")

mongo_url = os.getenv("MONGO_URL", "").strip()
database_name = os.getenv("DB_NAME", "").strip()

if not database_name:
    raise RuntimeError("DB_NAME must be configured")

if mongo_url:
    from motor.motor_asyncio import AsyncIOMotorClient

    client = AsyncIOMotorClient(mongo_url, tlsCAFile=certifi.where())
elif os.getenv("APP_ENV", "development").lower() in {"development", "test"}:
    from mongomock_motor import AsyncMongoMockClient

    client = AsyncMongoMockClient()
else:
    raise RuntimeError("MONGO_URL must be configured outside development and test environments")

db = client[database_name]

logger = logging.getLogger(__name__)

# One entry per collection: every field a route filters, sorts, or dedupes on. Applied by ensure_indexes() at startup.
INDEXES: dict[str, list[IndexModel]] = {
    "print_catalog": [IndexModel([("key", ASCENDING)], name="print_catalog_key", unique=True)],
    "status_checks": [IndexModel([("timestamp", DESCENDING)], name="timestamp_desc")],
    "users": [
        IndexModel([("email", ASCENDING)], name="email", unique=True),
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel([("student_referral_code", ASCENDING)], name="student_referral_code_unique", unique=True, sparse=True),
    ],
    "user_activities": [IndexModel([("user_id", ASCENDING), ("created_at", DESCENDING)], name="user_activity_recent")],
    "visitor_journeys": [
        IndexModel([("session_id", ASCENDING)], name="visitor_journey_session", unique=True),
        IndexModel([("updated_at", DESCENDING)], name="visitor_journey_recent"),
        IndexModel([("expires_at", ASCENDING)], name="visitor_journey_ttl", expireAfterSeconds=0),
        IndexModel([("pipeline_stage", ASCENDING), ("next_follow_up_at", ASCENDING)], name="visitor_journey_followups"),
    ],
    "staff_users": [IndexModel([("user_id", ASCENDING)], name="staff_user", unique=True),
                    IndexModel([("email", ASCENDING)], name="staff_email", unique=True)],
    "admin_roles": [IndexModel([("id", ASCENDING)], name="role_id", unique=True)],
    "exam_rules": [IndexModel([("id", ASCENDING)], name="exam_rule_id", unique=True),
                   IndexModel([("exam_group", ASCENDING), ("name", ASCENDING)], name="exam_group_name")],
    "password_resets": [IndexModel([("token_hash", ASCENDING)], name="token_hash", unique=True),
                        IndexModel([("user_id", ASCENDING), ("created_at", DESCENDING)], name="user_recent")],
    "admin_recovery_attempts": [
        IndexModel([("key", ASCENDING), ("created_at", DESCENDING)], name="key_recent"),
        IndexModel([("created_at", ASCENDING)], name="attempt_ttl", expireAfterSeconds=3600),
    ],
    "orders": [IndexModel([("order_id", ASCENDING)], name="order_id", unique=True),
               IndexModel([("user_id", ASCENDING), ("created_at", DESCENDING)], name="user_recent"),
               IndexModel([("payment.status", ASCENDING)], name="pay_status")],
    "products": [IndexModel([("id", ASCENDING)], name="id", unique=True)],
    "payment_callbacks": [IndexModel([("received_at", DESCENDING)], name="recent")],
    "shipping_webhook_events": [IndexModel([("received_at", DESCENDING)], name="recent")],
    "sessions": [IndexModel([("token", ASCENDING)], name="token", unique=True)],
    "student_referrals": [IndexModel([("referred_user_id", ASCENDING)], name="student_referral_once", unique=True), IndexModel([("referrer_user_id", ASCENDING), ("created_at", DESCENDING)], name="student_referrer_recent")],
    "tax_profiles": [IndexModel([("user_id", ASCENDING)], name="tax_profile_owner", unique=True)],
    "tax_statements": [IndexModel([("id", ASCENDING)], name="tax_statement_id", unique=True), IndexModel([("user_id", ASCENDING), ("created_at", DESCENDING)], name="tax_statement_owner_recent")],
    "attribution_receipts": [IndexModel([("receipt_id", ASCENDING)], name="attribution_receipt_unique", unique=True), IndexModel([("created_at", DESCENDING)], name="attribution_receipt_recent")],
    "audit_logs": [IndexModel([("created_at", DESCENDING)], name="audit_recent")],
    "support_tickets": [IndexModel([("user_id", ASCENDING), ("created_at", DESCENDING)], name="support_ticket_owner_recent")],
    "help_guides": [IndexModel([("guide_id", ASCENDING)], name="help_guide_id_unique", unique=True), IndexModel([("active", ASCENDING), ("role", ASCENDING), ("order", ASCENDING)], name="help_guides_role_order")],
    "help_center_meta": [IndexModel([("key", ASCENDING)], name="help_center_meta_key_unique", unique=True)],
    "help_callbacks": [IndexModel([("id", ASCENDING)], name="help_callback_id_unique", unique=True), IndexModel([("user_id", ASCENDING), ("created_at", DESCENDING)], name="help_callback_owner_recent"), IndexModel([("status", ASCENDING), ("created_at", DESCENDING)], name="help_callback_queue")],
    "abandoned_checkouts": [IndexModel([("checkout_id", ASCENDING)], name="abandoned_checkout_unique", unique=True), IndexModel([("partner_id", ASCENDING), ("created_at", DESCENDING)], name="abandoned_partner_recent")],
    "current_affairs": [IndexModel([("date", DESCENDING)], name="date_desc")],
    "questions": [
        IndexModel([("id", ASCENDING)], name="id", unique=True),
        IndexModel([("kind", ASCENDING), ("year", DESCENDING)], name="kind_year"),
        IndexModel([("ca_id", ASCENDING)], name="ca_id"),
        IndexModel([("created_by", ASCENDING), ("created_at", DESCENDING)], name="creator_recent"),
    ],
    "attempts": [
        IndexModel([("user_id", ASCENDING), ("created_at", DESCENDING)], name="user_recent"),
        IndexModel([("question_id", ASCENDING)], name="question"),
    ],
    "tests": [IndexModel([("kind", ASCENDING)], name="kind")],
    "test_attempts": [
        IndexModel([("idempotency_key", ASCENDING)], name="test_attempt_idempotency", unique=True, sparse=True),
        IndexModel([("user_id", ASCENDING), ("submitted_at", DESCENDING)], name="user_recent"),
        IndexModel([("test_id", ASCENDING)], name="test"),
    ],
    "mains_questions": [IndexModel([("date", DESCENDING)], name="date_desc")],
    "mains_answers": [
        IndexModel([("user_id", ASCENDING), ("submitted_at", DESCENDING)], name="user_recent"),
        IndexModel([("question_id", ASCENDING)], name="question"),
    ],
    "ca_reads": [
        IndexModel([("user_id", ASCENDING), ("ca_id", ASCENDING)], name="user_ca", unique=True),
    ],
    "mentor_messages": [IndexModel([("user_id", ASCENDING), ("created_at", ASCENDING)], name="user_timeline")],
    "media": [IndexModel([("storage_path", ASCENDING)], name="storage_path")],
    "materials": [IndexModel([("created_at", DESCENDING)], name="created_desc")],
    "translations": [IndexModel([("key", ASCENDING)], name="key", unique=True)],
    "daily_quizzes": [IndexModel([("date", ASCENDING)], name="date", unique=True)],
    "boards": [IndexModel([("slug", ASCENDING)], name="slug", unique=True)],
    "board_posts": [IndexModel([("board_id", ASCENDING), ("created_at", DESCENDING)], name="board_recent"),
                    IndexModel([("slug", ASCENDING)], name="slug"), IndexModel([("source_key", ASCENDING)], name="source_key", sparse=True),
                    IndexModel([("state", ASCENDING), ("updated_at", DESCENDING)], name="state_updated")],
    "courses": [IndexModel([("created_at", ASCENDING)], name="created")],
    "entitlements": [IndexModel([("user_id", ASCENDING), ("course_id", ASCENDING)], name="user_course", unique=True)],
    "payments": [IndexModel([("order_id", ASCENDING)], name="order", sparse=True), IndexModel([("subscription_id", ASCENDING)], name="sub", sparse=True)],
    "webhook_events": [IndexModel([("event_id", ASCENDING)], name="event", unique=True)],
    "rzp_plans": [IndexModel([("course_id", ASCENDING), ("amount", ASCENDING)], name="course_amount", unique=True)],
    "otps": [IndexModel([("user_id", ASCENDING)], name="user", unique=True)],
    "otp_codes": [IndexModel([("key", ASCENDING)], name="key", unique=True)],
    "notif_categories": [IndexModel([("name", ASCENDING)], name="name", unique=True)],
    "sync_logs": [IndexModel([("at", DESCENDING)], name="at")],
    "admin_logs": [IndexModel([("at", DESCENDING)], name="at")],
    "notif_history": [IndexModel([("post_id", ASCENDING), ("at", DESCENDING)], name="post_at")],
    "site_settings": [IndexModel([("key", ASCENDING)], name="key", unique=True)],
    "site_config": [IndexModel([("key", ASCENDING)], name="key", unique=True)],
    "reel_telemetry_events": [
        IndexModel([("reel_id", ASCENDING), ("timestamp", DESCENDING)], name="reel_recent"),
        IndexModel([("partner_id", ASCENDING), ("timestamp", DESCENDING)], name="partner_recent"),
        IndexModel([("user_id", ASCENDING), ("timestamp", DESCENDING)], name="user_recent"),
    ],
    "marketplace_offers": [
        IndexModel([("id", ASCENDING)], name="offer_id", unique=True),
        IndexModel([("status", ASCENDING), ("marketplace", ASCENDING), ("discount_pct", DESCENDING)], name="offer_marketplace_status"),
        IndexModel([("partner_id", ASCENDING), ("created_at", DESCENDING)], name="seller_offers"),
    ],
    "affiliate_profiles": [
        IndexModel([("user_id", ASCENDING)], name="affiliate_user", unique=True),
        IndexModel([("affiliate_code", ASCENDING)], name="affiliate_code", unique=True),
    ],
    "offer_clicks": [
        IndexModel([("id", ASCENDING)], name="offer_click_id", unique=True),
        IndexModel([("offer_id", ASCENDING), ("created_at", DESCENDING)], name="offer_clicks_recent"),
        IndexModel([("affiliate_code", ASCENDING), ("created_at", DESCENDING)], name="affiliate_clicks_recent"),
        IndexModel([("offer_id", ASCENDING), ("visitor_fingerprint", ASCENDING), ("affiliate_code", ASCENDING), ("click_window", ASCENDING)], name="offer_click_dedupe_window", unique=True, sparse=True),
    ],
    "offer_impressions": [
        IndexModel([("offer_id", ASCENDING), ("session_id", ASCENDING), ("day", ASCENDING)], name="daily_offer_impression", unique=True),
        IndexModel([("partner_id", ASCENDING), ("created_at", DESCENDING)], name="seller_impressions_recent"),
    ],
    "offer_shares": [IndexModel([("id", ASCENDING)], name="offer_share_id", unique=True)],
    "offer_conversions": [
        IndexModel([("partner_id", ASCENDING), ("order_id", ASCENDING)], name="seller_order_id", unique=True),
        IndexModel([("affiliate_code", ASCENDING), ("created_at", DESCENDING)], name="affiliate_conversions_recent"),
    ],
    "teacher_batches": [
        IndexModel([("id", ASCENDING)], name="teacher_batch_id", unique=True),
        IndexModel([("partner_id", ASCENDING), ("status", ASCENDING), ("category", ASCENDING)], name="partner_batch_catalog"),
    ],
    "batch_enrollments": [
        IndexModel([("id", ASCENDING)], name="batch_enrollment_id", unique=True),
        IndexModel([("user_id", ASCENDING), ("batch_id", ASCENDING)], name="user_batch_enrollment", unique=True),
        IndexModel([("partner_id", ASCENDING), ("payment_status", ASCENDING), ("settled", ASCENDING)], name="partner_batch_settlements"),
    ],
    "batch_settlements": [IndexModel([("id", ASCENDING)], name="batch_settlement_id", unique=True)],
    "coupon_redemptions": [IndexModel([("offer_id", ASCENDING), ("user_id", ASCENDING)], name="user_offer_coupon", unique=True)],
    "affiliate_payouts": [
        IndexModel([("id", ASCENDING)], name="affiliate_payout_id", unique=True),
        IndexModel([("affiliate_code", ASCENDING), ("status", ASCENDING)], name="affiliate_payout_status"),
    ],
    "user_activity_profiles": [IndexModel([("user_id", ASCENDING)], name="user_profile", unique=True)],
    "saas_tenants": [
        IndexModel([("tenant_id", ASCENDING)], name="tenant_id", unique=True),
        IndexModel([("slug", ASCENDING)], name="tenant_slug", unique=True),
        IndexModel([("custom_domain", ASCENDING)], name="tenant_domain", sparse=True),
        IndexModel([("approval_status", ASCENDING), ("created_at", DESCENDING)], name="tenant_approval_queue"),
    ],
}


async def ensure_indexes() -> None:
    for collection, models in INDEXES.items():
        for model in models:  # one at a time so a bad spec skips only itself
            try:
                await db[collection].create_indexes([model])
            except Exception as exc:  # never block boot on an index; the log line names what to fix
                logger.error("ensure_indexes(%s.%s): %s", collection, model.document["name"], exc)
