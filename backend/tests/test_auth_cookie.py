from fastapi import Response

from lib.auth import set_session_cookie


def test_production_session_cookie_supports_cross_origin_frontend(
    monkeypatch,
) -> None:
    monkeypatch.setenv("APP_ENV", "production")
    response = Response()

    set_session_cookie(response, "test-token")

    cookie = response.headers["set-cookie"].lower()
    assert "samesite=none" in cookie
    assert "secure" in cookie
    assert "httponly" in cookie


def test_development_session_cookie_remains_localhost_compatible(monkeypatch) -> None:
    monkeypatch.setenv("APP_ENV", "development")
    response = Response()

    set_session_cookie(response, "test-token")

    cookie = response.headers["set-cookie"].lower()
    assert "samesite=lax" in cookie
    assert "secure" not in cookie
