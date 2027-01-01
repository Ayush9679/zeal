from datetime import UTC
from unittest.mock import Mock

from providers.email import (
    ProviderResult,
    _send_http,
    _send_smtp,
    configured_order,
    is_safe_failover,
)


def test_brevo_is_primary_and_works_alone(monkeypatch):
    monkeypatch.setenv("BREVO_ENABLED", "true")
    monkeypatch.setenv("BREVO_API_KEY", "test-key")
    monkeypatch.setenv("RESEND_ENABLED", "false")
    monkeypatch.setenv("SES_ENABLED", "false")
    assert configured_order() == ["brevo"]


def test_configured_priority(monkeypatch):
    for key, value in {"BREVO_ENABLED":"true", "BREVO_API_KEY":"k", "RESEND_ENABLED":"true", "RESEND_API_KEY":"r", "SES_ENABLED":"true", "AWS_REGION":"ap-south-1"}.items():
        monkeypatch.setenv(key, value)
    monkeypatch.setenv("EMAIL_PRIMARY_PROVIDER", "brevo")
    monkeypatch.setenv("EMAIL_SECONDARY_PROVIDER", "resend")
    monkeypatch.setenv("EMAIL_TERTIARY_PROVIDER", "ses")
    assert configured_order() == ["brevo", "resend", "ses"]


def test_smtp_can_be_selected_from_management_configuration(monkeypatch):
    monkeypatch.setenv("SMTP_ENABLED", "true")
    monkeypatch.setenv("SMTP_HOST", "smtp.example.test")
    monkeypatch.setenv("ZEAL_EMAIL_FROM", "ZEAL <no-reply@example.test>")
    monkeypatch.setenv("EMAIL_PRIMARY_PROVIDER", "smtp")
    monkeypatch.setenv("EMAIL_SECONDARY_PROVIDER", "")
    monkeypatch.setenv("EMAIL_TERTIARY_PROVIDER", "")
    assert configured_order() == ["smtp"]


def test_smtp_delivery_uses_tls_auth_and_stable_message_id(monkeypatch):
    from unittest.mock import MagicMock

    import providers.email as email_module

    monkeypatch.setenv("SMTP_HOST", "smtp.example.test")
    monkeypatch.setenv("SMTP_PORT", "587")
    monkeypatch.setenv("SMTP_USER", "smtp-user")
    monkeypatch.setenv("SMTP_PASSWORD", "smtp-password")
    monkeypatch.setenv("SMTP_TIMEOUT_SECONDS", "20")
    monkeypatch.setenv("SMTP_USE_TLS", "true")
    monkeypatch.setenv("ZEAL_EMAIL_FROM", "ZEAL <no-reply@example.test>")
    server = MagicMock()
    monkeypatch.setattr(email_module.smtplib, "SMTP", lambda *args, **kwargs: server)

    result = _send_smtp("student@example.test", "Receipt", "<p>Receipt</p>", "Receipt", "registration:123")

    assert result.accepted
    assert result.provider == "smtp"
    assert result.message_id.endswith("@example.test>")
    server.starttls.assert_called_once()
    server.login.assert_called_once_with("smtp-user", "smtp-password")
    server.send_message.assert_called_once()


def test_smtp_submission_timeout_is_unknown_and_blocks_failover(monkeypatch):

    import providers.email as email_module

    monkeypatch.setenv("SMTP_HOST", "smtp.example.test")
    monkeypatch.setenv("SMTP_PORT", "465")
    monkeypatch.setenv("ZEAL_EMAIL_FROM", "no-reply@example.test")

    class TimedOutSmtp:
        def __init__(self, *args, **kwargs):
            pass
        def send_message(self, *args, **kwargs):
            raise TimeoutError("network timed out")
        def close(self):
            pass

    monkeypatch.setattr(email_module.smtplib, "SMTP_SSL", TimedOutSmtp)
    result = _send_smtp("student@example.test", "Receipt", "<p>Receipt</p>", "Receipt", "registration:123")
    assert result.uncertain and result.category == "timeout"
    assert not is_safe_failover(result)


def test_success_records_provider_message_id(monkeypatch):
    monkeypatch.setenv("BREVO_API_KEY", "test-key")
    response = Mock(status_code=201, content=b'{"messageId":"m-1"}', headers={})
    response.json.return_value = {"messageId": "m-1"}
    post = Mock(return_value=response)
    monkeypatch.setattr("requests.post", post)
    result = _send_http("brevo", "student@example.test", "subject", "<p>hi</p>", "hi", "stable-key")
    assert result.accepted and result.message_id == "m-1"
    assert post.call_args.kwargs["json"]["to"] == [{"email":"student@example.test"}]
    assert post.call_args.kwargs["json"]["tags"][1] == "zeal-stable-key"


def test_http_429_respects_retry_after(monkeypatch):
    monkeypatch.setenv("BREVO_API_KEY", "test-key")
    monkeypatch.setattr("requests.post", Mock(return_value=Mock(status_code=429, content=b"", headers={"Retry-After":"90"})))
    result = _send_http("brevo", "student@example.test", "s", "h", "t", "key")
    assert result.category == "rate_limit" and result.retry_after_seconds == 90
    assert not is_safe_failover(result)


def test_http_429_accepts_http_date_retry_after(monkeypatch):
    from datetime import datetime, timedelta
    from email.utils import format_datetime
    monkeypatch.setenv("BREVO_API_KEY", "test-key")
    retry_at = datetime.now(UTC) + timedelta(seconds=75)
    monkeypatch.setattr("requests.post", Mock(return_value=Mock(status_code=429, content=b"", headers={"Retry-After": format_datetime(retry_at)})))
    result = _send_http("brevo", "student@example.test", "s", "h", "t", "key")
    assert 0 < result.retry_after_seconds <= 75


def test_http_5xx_retries_without_cross_provider_failover(monkeypatch):
    monkeypatch.setenv("BREVO_API_KEY", "test-key")
    monkeypatch.setattr("requests.post", Mock(return_value=Mock(status_code=503, content=b"", headers={})))
    result = _send_http("brevo", "student@example.test", "s", "h", "t", "key")
    assert result.category == "temporary" and not result.uncertain
    assert not is_safe_failover(result)


def test_uncertain_timeout_blocks_failover(monkeypatch):
    import requests
    monkeypatch.setenv("BREVO_API_KEY", "test-key")
    monkeypatch.setattr("requests.post", Mock(side_effect=requests.exceptions.ReadTimeout()))
    result = _send_http("brevo", "student@example.test", "s", "h", "t", "key")
    assert result.uncertain and not is_safe_failover(result)


def test_definite_pre_submission_connect_failure_allows_failover(monkeypatch):
    import requests
    monkeypatch.setenv("BREVO_API_KEY", "test-key")
    error = requests.exceptions.ConnectionError("Failed to establish a new connection")
    monkeypatch.setattr("requests.post", Mock(side_effect=error))
    result = _send_http("brevo", "student@example.test", "s", "h", "t", "key")
    assert result.category == "connect_failure" and is_safe_failover(result)


def test_auth_and_permanent_recipient_errors_are_not_failover(monkeypatch):
    monkeypatch.setenv("BREVO_API_KEY", "test-key")
    monkeypatch.setattr("requests.post", Mock(return_value=Mock(status_code=401, content=b"", headers={})))
    assert _send_http("brevo", "student@example.test", "s", "h", "t", "key").category == "auth"
    invalid = Mock(status_code=400, content=b'{"code":"invalid_email","message":"invalid email address"}', headers={})
    invalid.json.return_value = {"code":"invalid_email","message":"invalid email address"}
    monkeypatch.setattr("requests.post", Mock(return_value=invalid))
    result = _send_http("brevo", "invalid", "s", "h", "t", "key")
    assert result.category == "invalid_recipient" and not is_safe_failover(result)


def test_brevo_delivery_uses_sender_key_and_stable_idempotency(monkeypatch):
    monkeypatch.setenv("BREVO_API_KEY", "secret-test-key")
    monkeypatch.setenv("ZEAL_EMAIL_FROM", "ZEAL <no-reply@example.test>")
    response = Mock(status_code=201, content=b'{"messageId":"brevo-123"}', headers={})
    response.json.return_value = {"messageId": "brevo-123"}
    post = Mock(return_value=response)
    monkeypatch.setattr("requests.post", post)

    result = _send_http("brevo", "student@example.test", "Receipt", "<p>Receipt</p>", "Receipt", "registration:123")

    assert result == ProviderResult("brevo", True, message_id="brevo-123")
    assert post.call_args.args == ("https://api.brevo.com/v3/smtp/email",)
    assert post.call_args.kwargs["headers"]["Idempotency-Key"] == "registration:123"
    assert post.call_args.kwargs["headers"]["api-key"] == "secret-test-key"
    assert post.call_args.kwargs["json"]["sender"] == {"email": "no-reply@example.test", "name": "ZEAL"}
    assert "secret-test-key" not in repr(result)


def test_brevo_rejection_is_sanitized_and_permanent(monkeypatch):
    monkeypatch.setenv("BREVO_API_KEY", "secret-test-key")
    monkeypatch.setenv("ZEAL_EMAIL_FROM", "no-reply@example.test")
    response = Mock(status_code=400, content=b'{"code":"invalid_email"}', headers={})
    response.json.return_value = {"code": "invalid_email", "message": "secret-test-key invalid email"}
    monkeypatch.setattr("requests.post", Mock(return_value=response))

    result = _send_http("brevo", "bad", "s", "h", "t", "key")

    assert result.category == "invalid_recipient"
    assert not result.accepted and not result.uncertain
    assert not is_safe_failover(result)
    assert "secret-test-key" not in repr(result)


def test_brevo_network_failure_with_uncertain_submission(monkeypatch):
    import requests

    monkeypatch.setenv("BREVO_API_KEY", "secret-test-key")
    monkeypatch.setenv("ZEAL_EMAIL_FROM", "no-reply@example.test")
    monkeypatch.setattr("requests.post", Mock(side_effect=requests.exceptions.ConnectionError("connection reset by peer")))

    result = _send_http("brevo", "student@example.test", "s", "h", "t", "key")

    assert result.uncertain and result.category == "timeout"
    assert not is_safe_failover(result)


def test_brevo_malformed_success_is_unknown_for_reconciliation(monkeypatch):
    monkeypatch.setenv("BREVO_API_KEY", "secret-test-key")
    monkeypatch.setenv("ZEAL_EMAIL_FROM", "no-reply@example.test")
    response = Mock(status_code=201, content=b"not-json", headers={})
    response.json.side_effect = ValueError("malformed JSON")
    monkeypatch.setattr("requests.post", Mock(return_value=response))

    result = _send_http("brevo", "student@example.test", "s", "h", "t", "key")

    assert not result.accepted and result.uncertain
    assert result.category == "malformed_response" and result.message_id is None
    assert not is_safe_failover(result)
