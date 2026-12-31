from types import SimpleNamespace

import pytest

import server


class MemoryCollection:
    def __init__(self, rows=None):
        self.rows = list(rows or [])
        self.inserts = 0

    async def find_one(self, query, projection=None):
        return next(
            (
                dict(row)
                for row in self.rows
                if all(row.get(key) == value for key, value in query.items())
            ),
            None,
        )

    async def insert_one(self, row):
        self.rows.append(dict(row))
        self.inserts += 1

    def find(self, query, projection=None):
        rows = []
        for row in self.rows:
            matched = True
            for key, value in query.items():
                if isinstance(value, dict) and "$in" in value:
                    matched = row.get(key) in value["$in"]
                elif row.get(key) != value:
                    matched = False
                if not matched:
                    break
            if matched:
                rows.append(dict(row))
        return MemoryCursor(rows)


class MemoryCursor:
    def __init__(self, rows):
        self.rows = rows

    def sort(self, *args, **kwargs):
        return self

    async def to_list(self, length):
        return self.rows[:length]


@pytest.mark.asyncio
async def test_affiliate_profile_is_created_automatically_and_reused(monkeypatch):
    profiles = MemoryCollection()
    settings = MemoryCollection([{
        "key": "main",
        "affiliate_creator_settings": {"default_creator_commission_share_pct": 72},
    }])
    monkeypatch.setattr(server, "db", SimpleNamespace(
        affiliate_profiles=profiles,
        site_settings=settings,
        offer_clicks=MemoryCollection(),
        offer_conversions=MemoryCollection(),
        affiliate_payouts=MemoryCollection(),
        marketplace_offers=MemoryCollection(),
        users=MemoryCollection(),
    ))
    async def allow_affiliate_permission(*args, **kwargs):
        return None

    monkeypatch.setattr(server, "_require_any_portal_permission", allow_affiliate_permission)

    user = {"id": "user-1", "name": "Aspirant Creator"}
    response = await server.affiliate_me(user=user)
    created = response["profile"]
    reused = await server._ensure_affiliate_profile(user)

    assert created["affiliate_code"].startswith("KG-ASPIRANTC")
    assert response["joined"] is True
    assert response["kpis"]["clicks"] == 0
    assert created["tier"] == "Rising Creator"
    assert created["commission_share_pct"] == 72
    assert reused["id"] == created["id"]
    assert profiles.inserts == 1


@pytest.mark.asyncio
async def test_affiliate_can_request_payout_to_saved_bank_account(monkeypatch):
    profiles = MemoryCollection([{
        "user_id": "user-2",
        "affiliate_code": "KG-CREATOR123",
        "upi_id": "",
        "payout_details": {
            "account_holder_name": "Creator",
            "bank_name": "Example Bank",
            "account_number": "1234567890",
            "ifsc_code": "EXAM0001234",
        },
    }])
    payouts = MemoryCollection()
    monkeypatch.setattr(server, "db", SimpleNamespace(
        affiliate_profiles=profiles,
        affiliate_payouts=payouts,
        offer_conversions=MemoryCollection([{
            "affiliate_code": "KG-CREATOR123",
            "creator_commission_inr": 800,
        }]),
        site_settings=MemoryCollection([{
            "key": "main",
            "affiliate_creator_settings": {"minimum_payout_inr": 500},
        }]),
    ))

    async def allow_affiliate_permission(*args, **kwargs):
        return None

    monkeypatch.setattr(server, "_require_portal_permission", allow_affiliate_permission)

    payout = await server.affiliate_request_payout(body={}, user={"id": "user-2"})

    assert payout["payout_method"] == "bank"
    assert payout["upi_id"] == ""
    assert payout["status"] == "pending"
