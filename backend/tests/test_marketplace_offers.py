import pytest
from fastapi import HTTPException

import server


def test_marketplace_url_allowlist_and_https_requirement() -> None:
    assert server._validated_marketplace_url(
        "https://www.amazon.in/dp/example",
        {},
    )[1] == "Amazon"
    assert server._validated_marketplace_url(
        "https://www.flipkart.com/item",
        {},
    )[1] == "Flipkart"

    with pytest.raises(HTTPException) as unsupported:
        server._validated_marketplace_url("https://example.org/item", {})
    assert unsupported.value.status_code == 422

    with pytest.raises(HTTPException) as insecure:
        server._validated_marketplace_url("http://amazon.in/item", {})
    assert insecure.value.status_code == 422

    with pytest.raises(HTTPException):
        server._validated_marketplace_url("https://127.0.0.1/item", {})


def test_extra_marketplace_domain_is_admin_configurable() -> None:
    settings = {
        "marketplace_affiliates": {
            "extra_marketplaces": [
                {"name": "Local Store", "base_domain": "store.example"}
            ]
        }
    }
    assert server._validated_marketplace_url(
        "https://shop.store.example/product/123",
        settings,
    )[1] == "Local Store"


def test_offer_import_metadata_reads_open_graph_and_jsonld() -> None:
    parser = server._OfferMetadataParser()
    parser.feed(
        '<meta property="og:title" content="Exam Prep Book">'
        '<meta property="og:image" content="https://cdn.example/book.jpg">'
        '<script type="application/ld+json">'
        '{"@type":"Product","offers":{"price":"499","highPrice":"799"}}'
        "</script>"
    )
    result = server._offer_url_import_values(
        parser,
        "https://www.amazon.in/dp/example",
        "Amazon",
    )
    assert result["title"] == "Exam Prep Book"
    assert result["image_url"] == "https://cdn.example/book.jpg"
    assert result["offer_price"] == 499
    assert result["mrp"] == 799


def test_offer_discount_and_price_validation() -> None:
    values = server._offer_input_values({
        "title": "Discounted study guide",
        "marketplace": "BooksDum",
        "product_url": "https://booksdum.com/book/1",
        "mrp": 1000,
        "offer_price": 700,
    })
    assert values["discount_pct"] == 30
    assert values["status"] == "pending"

    with pytest.raises(HTTPException) as invalid:
        server._offer_input_values({
            "title": "Bad deal",
            "marketplace": "Amazon",
            "product_url": "https://amazon.in/item",
            "mrp": 500,
            "offer_price": 600,
        })
    assert invalid.value.status_code == 422


@pytest.mark.asyncio
async def test_marketplace_controls_require_verified_super_admin() -> None:
    body = server.PublicSiteSettingsUpdate(ui_controls={"nav_partners": False})

    with pytest.raises(HTTPException) as error:
        await server.update_public_site_settings(
            body,
            {"email": "manager@example.com", "is_verified": True, "email_verified": True},
        )

    assert error.value.status_code == 403
