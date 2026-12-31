import pytest
from fastapi import HTTPException

from routers.teacher_batches import (
    _CoursePageParser,
    _commission_split,
    _clean_batch_fields,
    _clean_page_layout,
    _encrypt_payout_details,
    _extract_course_metadata,
    _max_batch_coins,
    _public_payout,
    _read_payout_details,
    _safe_fetch_url,
)


def test_batch_price_and_external_lesson_validation() -> None:
    with pytest.raises(HTTPException) as invalid_price:
        _clean_batch_fields({"title": "Course", "mrp": 1000, "offer_price": 1100})
    assert invalid_price.value.status_code == 422

    with pytest.raises(HTTPException) as invalid_lesson:
        _clean_batch_fields({"title": "Course", "lessons": [{"title": "Lesson", "url": "https://example.org/video"}]})
    assert invalid_lesson.value.status_code == 422

    clean = _clean_batch_fields({
        "title": "Course",
        "mrp": "1000",
        "offer_price": "750",
        "lessons": [{"title": "Lesson", "url": "https://youtu.be/abcdefghijk"}],
    })
    assert clean["offer_price"] == 750
    assert clean["lessons"][0]["url"] == "https://youtu.be/abcdefghijk"


def test_course_url_requires_public_https() -> None:
    assert _safe_fetch_url("https://courses.example.org/catalog") == "https://courses.example.org/catalog"
    with pytest.raises(HTTPException):
        _safe_fetch_url("http://courses.example.org/catalog")
    with pytest.raises(HTTPException):
        _safe_fetch_url("https://127.0.0.1/private")


def test_course_metadata_reads_open_graph_and_jsonld_without_media_upload() -> None:
    parser = _CoursePageParser()
    parser.feed(
        '<meta property="og:title" content="Public Service Course">'
        '<meta property="og:image" content="https://cdn.example/course.jpg">'
        '<script type="application/ld+json">'
        '{"@type":"Course","description":"Complete course",'
        '"offers":{"price":"499","highPrice":"999"},'
        '"syllabus":["Polity","History"]}'
        "</script>"
        '<a href="https://www.youtube.com/watch?v=abcdefghijk">Lesson 1</a>'
    )
    result = _extract_course_metadata(parser, "https://courses.example.org/catalog")

    assert result["title"] == "Public Service Course"
    assert result["cover_image_url"] == "https://cdn.example/course.jpg"
    assert result["mrp"] == 999
    assert result["offer_price"] == 499
    assert [item["title"] for item in result["modules"]] == ["Lesson 1", "Polity", "History"]
    assert result["lessons"] == [{"title": "Lesson 1", "url": "https://www.youtube.com/watch?v=abcdefghijk"}]


def test_commission_split_conserves_gross_value() -> None:
    assert _commission_split(1000, 15) == (150, 850)
    assert _commission_split(20, 100) == (20, 0)
    assert _commission_split(20, -5) == (0, 20)
    assert _max_batch_coins(1000, 1000, 1, 50) == 500
    assert _max_batch_coins(1000, 1000, 1, 0) == 0
    assert _max_batch_coins(1000, 100, 0, 50) == 0


def test_page_layout_rich_text_removes_unsafe_markup_and_rejects_insecure_links() -> None:
    layout = _clean_page_layout({
        "blocks": [{
            "type": "rich-text",
            "content": '<p>Learn <strong>fast</strong><script>alert(1)</script><a href="javascript:alert(2)">bad link</a></p>',
        }]
    })
    content = layout["blocks"][0]["content"]
    assert "<strong>fast</strong>" in content
    assert "alert" not in content
    assert "javascript:" not in content

    with pytest.raises(HTTPException) as invalid_url:
        _clean_page_layout({"blocks": [{"type": "hero", "cta_url": "javascript:alert(1)"}]})
    assert invalid_url.value.status_code == 422


def test_payout_vault_encrypts_at_rest_and_masks_account_number(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("PAYOUT_ENCRYPTION_KEY", "a" * 64)
    details = {
        "account_holder_name": "A Teacher",
        "account_number": "123456789012",
        "ifsc_code": "ABCD0123456",
        "upi_id": "teacher@example",
    }
    document = {"payout_details_enc": _encrypt_payout_details(details)}

    assert "123456789012" not in document["payout_details_enc"]
    assert _read_payout_details(document) == details
    assert _public_payout(document)["account_number_masked"] == "••••9012"


def test_payout_vault_requires_a_configured_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("PAYOUT_ENCRYPTION_KEY", raising=False)
    with pytest.raises(HTTPException) as missing_key:
        _encrypt_payout_details({"account_number": "123456"})
    assert missing_key.value.status_code == 503
