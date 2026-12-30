from email.message import EmailMessage
from types import SimpleNamespace

import pytest
from fastapi import HTTPException

import auth_providers
import emailer


class EmptyOtpCollection:
    def __init__(self) -> None:
        self.saved: dict | None = None

    async def find_one(self, *_args, **_kwargs):
        return None

    async def update_one(self, _query, update, **_kwargs):
        self.saved = update["$set"]


@pytest.mark.asyncio
async def test_brevo_api_sends_kapaglobal_sender_and_recipient(monkeypatch) -> None:
    monkeypatch.setenv("BREVO_API_KEY", "test-brevo-key")
    monkeypatch.setenv("EMAIL_FROM", "citcbhiwadi@gmail.com")
    calls: list[dict] = []

    class Response:
        status_code = 201
        is_error = False
        text = ""

        def json(self):
            return {"messageId": "brevo-message-1"}

    class Client:
        def __init__(self, timeout):
            assert timeout == 30

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return None

        async def post(self, url, *, headers, json):
            calls.append({"url": url, "headers": headers, "json": json})
            return Response()

    monkeypatch.setattr(emailer.httpx, "AsyncClient", Client)

    result = await emailer.send_email(
        to=["student@example.com"],
        subject="Exam alert",
        html="<p>Notification</p>",
    )

    assert result == "brevo-message-1"
    assert calls[0]["url"] == "https://api.brevo.com/v3/smtp/email"
    assert calls[0]["headers"]["api-key"] == "test-brevo-key"
    assert calls[0]["json"]["sender"] == {
        "name": "KapaGlobal",
        "email": "citcbhiwadi@gmail.com",
    }
    assert calls[0]["json"]["to"] == [{"email": "student@example.com"}]


@pytest.mark.asyncio
async def test_brevo_api_failure_logs_provider_status_and_detail(
    monkeypatch, caplog
) -> None:
    monkeypatch.setenv("BREVO_API_KEY", "test-brevo-key")

    class Response:
        status_code = 401
        is_error = True
        text = '{"message":"invalid key"}'

    class Client:
        def __init__(self, timeout):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return None

        async def post(self, *_args, **_kwargs):
            return Response()

    monkeypatch.setattr(emailer.httpx, "AsyncClient", Client)

    with pytest.raises(HTTPException) as error:
        await emailer.send_email(
            to=["student@example.com"],
            subject="Exam alert",
            html="<p>Notification</p>",
        )

    assert error.value.status_code == 502
    assert "status=401" in caplog.text
    assert "invalid key" in caplog.text


@pytest.mark.asyncio
async def test_smtp_fallback_tries_render_compatible_ports_in_order(monkeypatch) -> None:
    monkeypatch.delenv("BREVO_API_KEY", raising=False)
    monkeypatch.setenv("SMTP_HOST", "smtp-relay.brevo.com")
    monkeypatch.setenv("SMTP_USER", "smtp-login@example.com")
    monkeypatch.setenv("SMTP_PASS", "test-smtp-password")
    monkeypatch.setenv("EMAIL_FROM", "citcbhiwadi@gmail.com")
    ports: list[int] = []

    def send_port(message, host, user, password, port):
        ports.append(port)
        assert message["From"] == "KapaGlobal <citcbhiwadi@gmail.com>"
        assert host == "smtp-relay.brevo.com"
        assert user == "smtp-login@example.com"
        assert password == "test-smtp-password"
        if port != 465:
            raise OSError("outbound port blocked")

    monkeypatch.setattr(emailer, "_send_smtp_port", send_port)

    result = await emailer.send_email(
        to=["student@example.com"],
        subject="Exam alert",
        html="<p>Notification</p>",
    )

    assert ports == [2525, 587, 465]
    assert result == "smtp:465"


@pytest.mark.asyncio
async def test_smtp_uses_brevo_host_and_sender_fallbacks(monkeypatch) -> None:
    monkeypatch.delenv("BREVO_API_KEY", raising=False)
    monkeypatch.delenv("SMTP_HOST", raising=False)
    monkeypatch.delenv("EMAIL_FROM", raising=False)
    monkeypatch.setenv("SMTP_USER", "smtp-login@example.com")
    monkeypatch.setenv("SMTP_PASS", "test-smtp-password")
    attempted: list[tuple[str, int, str]] = []

    def send_port(message, host, _user, _password, port):
        attempted.append((host, port, message["From"]))

    monkeypatch.setattr(emailer, "_send_smtp_port", send_port)

    result = await emailer.send_email(
        to=["student@example.com"],
        subject="Exam alert",
        html="<p>Notification</p>",
    )

    assert attempted == [
        ("smtp-relay.brevo.com", 2525, "KapaGlobal <smtp-login@example.com>")
    ]
    assert result == "smtp:2525"


def test_smtp_ports_use_starttls_except_ssl_port(monkeypatch) -> None:
    events: list[tuple] = []
    ssl_context = object()

    class FakeServer:
        def __init__(self, port):
            self.port = port

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return None

        def ehlo(self):
            events.append(("ehlo", self.port))

        def starttls(self, *, context):
            events.append(("starttls", self.port, context))

        def login(self, user, password):
            events.append(("login", self.port, user, password))

        def send_message(self, _message):
            events.append(("send", self.port))

    def smtp_factory(_host, port, *, timeout):
        events.append(("smtp", port, timeout))
        return FakeServer(port)

    def smtp_ssl_factory(_host, port, *, timeout, context):
        events.append(("smtp_ssl", port, timeout, context))
        return FakeServer(port)

    monkeypatch.setattr(emailer.smtplib, "SMTP", smtp_factory)
    monkeypatch.setattr(emailer.smtplib, "SMTP_SSL", smtp_ssl_factory)
    monkeypatch.setattr(emailer.ssl, "create_default_context", lambda: ssl_context)
    message = EmailMessage()
    message.set_content("Test message")

    for port in emailer.SMTP_PORTS:
        emailer._send_smtp_port(message, "smtp.example.test", "login", "password", port)

    assert ("smtp", 2525, 15) in events
    assert ("smtp", 587, 15) in events
    assert ("smtp_ssl", 465, 15, ssl_context) in events
    assert events.count(("starttls", 2525, ssl_context)) == 1
    assert events.count(("starttls", 587, ssl_context)) == 1
    assert not any(event[0] == "starttls" and event[1] == 465 for event in events)


@pytest.mark.asyncio
async def test_smtp_failure_logs_each_port_and_returns_delivery_error(
    monkeypatch, caplog
) -> None:
    monkeypatch.delenv("BREVO_API_KEY", raising=False)
    monkeypatch.setenv("SMTP_USER", "smtp-login@example.com")
    monkeypatch.setenv("SMTP_PASS", "test-smtp-password")

    def fail_port(_message, _host, _user, _password, port):
        raise OSError(f"blocked port {port}")

    monkeypatch.setattr(emailer, "_send_smtp_port", fail_port)

    with pytest.raises(HTTPException) as error:
        await emailer.send_email(
            to=["student@example.com"],
            subject="Exam alert",
            html="<p>Notification</p>",
        )

    assert error.value.status_code == 502
    assert "ports 2525, 587, and 465" in error.value.detail
    for port in emailer.SMTP_PORTS:
        assert f"port={port}" in caplog.text


@pytest.mark.asyncio
async def test_live_email_otp_uses_shared_delivery_helper(monkeypatch) -> None:
    sent: list[dict] = []
    otp_collection = EmptyOtpCollection()

    async def send_mail(**kwargs):
        sent.append(kwargs)
        return "smtp:2525"

    monkeypatch.setattr(auth_providers, "send_email", send_mail)
    db = SimpleNamespace(otp_codes=otp_collection, auth_otps=EmptyOtpCollection())

    result = await auth_providers.send_otp(
        db,
        "email",
        "student@example.com",
        {
            "mode": "live",
            "smtp": {"user": "smtp-login@example.com", "pass": "test-smtp-password"},
        },
    )

    assert result["mode"] == "live"
    assert sent[0]["to"] == ["student@example.com"]
    assert "verification OTP" in sent[0]["subject"]
    assert sent[0]["smtp_config"]["user"] == "smtp-login@example.com"
    assert otp_collection.saved is not None


@pytest.mark.asyncio
async def test_sandbox_otp_uses_otp_codes_and_stores_only_a_digest(monkeypatch) -> None:
    class OtpCollection(EmptyOtpCollection):
        async def find_one(self, *_args, **_kwargs):
            return self.saved

        async def delete_one(self, _query):
            self.saved = None

    collection = OtpCollection()
    monkeypatch.setattr(auth_providers.secrets, "randbelow", lambda _limit: 1234)
    monkeypatch.setattr(auth_providers.secrets, "token_hex", lambda _size: "fixed-salt")

    result = await auth_providers.send_otp(
        SimpleNamespace(otp_codes=collection, auth_otps=EmptyOtpCollection()),
        "email",
        "student@example.com",
        {"mode": "testing"},
    )

    assert result["mode"] == "sandbox"
    assert result["testing_otp"] == "001234"
    assert collection.saved["digest"] == auth_providers.otp_digest(
        "student@example.com", "email", "001234", "fixed-salt"
    )
    assert "otp" not in collection.saved
    assert await auth_providers.verify_otp(
        SimpleNamespace(otp_codes=collection, auth_otps=EmptyOtpCollection()),
        "email",
        "student@example.com",
        "001234",
    )
    assert collection.saved is None


@pytest.mark.asyncio
async def test_fast2sms_otp_uses_otp_route_and_normalized_mobile(monkeypatch) -> None:
    calls: list[dict] = []

    class Response:
        status_code = 200
        is_error = False

        def json(self):
            return {"return": True}

    class Client:
        def __init__(self, timeout):
            assert timeout.connect == 5.0

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return None

        async def post(self, url, *, headers, json):
            calls.append({"url": url, "headers": headers, "json": json})
            return Response()

    monkeypatch.setattr(auth_providers.httpx, "AsyncClient", Client)
    result = await auth_providers.send_otp(
        SimpleNamespace(auth_otps=EmptyOtpCollection()),
        "sms",
        "+91 98765 43210",
        {"mode": "live", "sms": {"provider": "fast2sms", "api_key": "fast2sms-key"}},
    )

    assert result["mode"] == "live"
    assert calls[0]["url"] == "https://www.fast2sms.com/dev/bulkV2"
    assert calls[0]["headers"]["authorization"] == "fast2sms-key"
    assert calls[0]["json"]["route"] == "otp"
    assert calls[0]["json"]["numbers"] == "9876543210"


@pytest.mark.asyncio
async def test_resend_email_otp_uses_server_key_and_configured_sender(monkeypatch) -> None:
    calls: list[dict] = []

    class Response:
        status_code = 200
        is_error = False

    class Client:
        def __init__(self, timeout):
            assert timeout == 15

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return None

        async def post(self, url, *, headers, json):
            calls.append({"url": url, "headers": headers, "json": json})
            return Response()

    monkeypatch.setattr(auth_providers.httpx, "AsyncClient", Client)
    result = await auth_providers.send_otp(
        SimpleNamespace(auth_otps=EmptyOtpCollection()),
        "email",
        "student@example.com",
        {
            "mode": "live",
            "email_provider": "Resend API",
            "resend_api_key": "resend-key",
            "smtp": {"from_email": "verified@example.com", "from_name": "KapaGlobal"},
        },
    )

    assert result["mode"] == "live"
    assert calls[0]["url"] == "https://api.resend.com/emails"
    assert calls[0]["headers"]["Authorization"] == "Bearer resend-key"
    assert calls[0]["json"]["from"] == "KapaGlobal <verified@example.com>"
    assert calls[0]["json"]["to"] == ["student@example.com"]
