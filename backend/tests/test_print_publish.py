import pytest
from fastapi import HTTPException

import server


def test_print_quote_applies_bulk_discount_shipping_and_gst():
    quote = server.PrintQuoteIn(
        size="A5",
        pages=100,
        quantity=100,
        print_mode="bw",
        paper_gsm=70,
        binding="none",
        lamination="none",
    )

    result = server._calculate_print_quote(quote, server.PRINT_PUBLISH_DEFAULTS)

    assert result["printing_cost"] == 2600
    assert result["bulk_discount"] == 260
    assert result["shipping"] == 460
    assert result["gst"] == 140
    assert result["total"] == 2940


def test_print_quote_caps_coin_discount_at_admin_limit():
    quote = server.PrintQuoteIn(
        size="A5",
        pages=10,
        quantity=1,
        coins_to_redeem=1000,
    )

    result = server._calculate_print_quote(quote, server.PRINT_PUBLISH_DEFAULTS)

    assert result["coins_discount"] == 0.52


def test_print_quote_uses_longest_matching_delivery_pin_prefix():
    quote = server.PrintQuoteIn(size="A5", pages=1, quantity=2, pincode="110001")
    settings = {
        **server.PRINT_PUBLISH_DEFAULTS,
        "shipping_rules": [
            {"label": "Standard", "pin_prefix": "", "base_fee": 60, "per_copy_fee": 4},
            {"label": "Delhi", "pin_prefix": "11", "base_fee": 20, "per_copy_fee": 2},
            {"label": "Central Delhi", "pin_prefix": "110", "base_fee": 10, "per_copy_fee": 1},
        ],
    }

    result = server._calculate_print_quote(quote, settings)

    assert result["shipping_rule"] == "Central Delhi"
    assert result["shipping"] == 12


def test_print_quote_rejects_unsupported_gsm():
    quote = server.PrintQuoteIn(size="A5", pages=10, quantity=1, paper_gsm=75)

    with pytest.raises(HTTPException) as error:
        server._calculate_print_quote(quote, server.PRINT_PUBLISH_DEFAULTS)

    assert error.value.status_code == 422


@pytest.mark.parametrize(
    ("url", "expected"),
    [
        ("https://drive.google.com/file/d/example/view", True),
        ("https://www.dropbox.com/s/example/print.pdf", True),
        ("https://1drv.ms/b/example", True),
        ("https://example.com/print.pdf", False),
        ("http://drive.google.com/file/d/example/view", False),
        ("https://user:pass@drive.google.com/file/d/example/view", False),
    ],
)
def test_print_file_intake_only_accepts_https_cloud_share_links(url, expected):
    assert server._is_allowed_print_file_url(url) is expected
