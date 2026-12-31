import pytest
from pydantic import ValidationError

import server


def test_journey_source_uses_known_campaign_or_exact_referrer_domain():
    assert server._journey_source("youtube", "https://music.youtube.com/watch?v=private")[0] == "YouTube"
    assert server._journey_source("", "https://youtube.com.evil.example/watch")[0] == "Organic Search"
    source, stored_referrer = server._journey_source("", "https://www.booksdom.com/path?token=private")
    assert source == "Booksdom"
    assert stored_referrer == "booksdom.com"


def test_journey_intent_prioritizes_business_path_and_bounds_score():
    reason, score, department = server._journey_intent(
        ["/ecosystem/kapamart", "/seller/apply", "/seller/apply"],
        ["button", "link:/seller/apply"],
    )
    assert reason == "Seller or marketplace interest"
    assert department == "vendors"
    assert 0 <= score <= 100


def test_guest_journey_does_not_infer_region():
    assert server._journey_profile_city_state(None) == "Unknown"
    assert server._journey_profile_city_state({"city": "Pune", "state": "Maharashtra"}) == "Pune, Maharashtra"


def test_journey_beacon_rejects_unbounded_or_invalid_payloads():
    payload = {
        "session_id": "session_" + "x" * 24,
        "device_type": "desktop",
        "page_timeline": [{
            "path": "/",
            "entered_at": "2026-12-31T12:00:00Z",
            "dwell_seconds": 0,
        }],
    }
    with pytest.raises(ValidationError):
        server.JourneyBeaconIn.model_validate(payload)
