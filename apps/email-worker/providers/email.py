import hashlib
import os
import smtplib
import socket
import ssl
from dataclasses import dataclass
from datetime import UTC, datetime
from email.message import EmailMessage
from email.utils import parseaddr, parsedate_to_datetime


@dataclass
class ProviderResult:
    provider: str
    accepted: bool
    message_id: str | None = None
    category: str | None = None
    retry_after_seconds: int | None = None
    uncertain: bool = False
    sanitized_error: str | None = None


class EmailProvider:
    name = "provider"

    def send(self, recipient: str, subject: str, html: str, text: str, idempotency_key: str) -> ProviderResult:
        raise NotImplementedError


class BrevoEmailProvider(EmailProvider):
    name = "brevo"

    def send(self, recipient: str, subject: str, html: str, text: str, idempotency_key: str) -> ProviderResult:
        return _send_http(self.name, recipient, subject, html, text, idempotency_key)


class ResendEmailProvider(EmailProvider):
    name = "resend"

    def send(self, recipient: str, subject: str, html: str, text: str, idempotency_key: str) -> ProviderResult:
        return _send_http(self.name, recipient, subject, html, text, idempotency_key)


class AwsSesEmailProvider(EmailProvider):
    name = "ses"

    def send(self, recipient: str, subject: str, html: str, text: str, idempotency_key: str) -> ProviderResult:
        return _send_ses(recipient, subject, html, text, idempotency_key)


class SmtpEmailProvider(EmailProvider):
    name = "smtp"

    def send(self, recipient: str, subject: str, html: str, text: str, idempotency_key: str) -> ProviderResult:
        return _send_smtp(recipient, subject, html, text, idempotency_key)


def configured_order() -> list[str]:
    configured = {
        "brevo": os.environ.get("BREVO_ENABLED", "true").lower() == "true" and bool(os.environ.get("BREVO_API_KEY")),
        "resend": os.environ.get("RESEND_ENABLED", "false").lower() == "true" and bool(os.environ.get("RESEND_API_KEY")),
        "ses": os.environ.get("SES_ENABLED", "false").lower() == "true" and bool(os.environ.get("AWS_REGION")),
        "smtp": os.environ.get("SMTP_ENABLED", "false").lower() == "true" and bool(os.environ.get("SMTP_HOST")) and bool(os.environ.get("ZEAL_EMAIL_FROM")),
    }
    requested = [
        os.environ.get("EMAIL_PRIMARY_PROVIDER", "brevo"),
        os.environ.get("EMAIL_SECONDARY_PROVIDER", "resend"),
        os.environ.get("EMAIL_TERTIARY_PROVIDER", "ses"),
    ]
    if os.environ.get("SMTP_ENABLED", "false").lower() == "true":
        requested.append("smtp")
    return list(dict.fromkeys(provider for provider in requested if configured.get(provider)))


def is_safe_failover(result: ProviderResult) -> bool:
    return not result.accepted and not result.uncertain and result.category == "connect_failure"


def _send_http(provider: str, recipient: str, subject: str, html: str, text: str, idem: str) -> ProviderResult:
    import requests

    if provider == "brevo":
        sender_name, sender_email = parseaddr(os.environ["ZEAL_EMAIL_FROM"])
        url = "https://api.brevo.com/v3/smtp/email"
        headers = {"api-key": os.environ["BREVO_API_KEY"], "accept": "application/json", "content-type": "application/json", "Idempotency-Key": idem}
        payload = {"sender": {"email": sender_email or os.environ["ZEAL_EMAIL_FROM"], **({"name": sender_name} if sender_name else {})}, "to": [{"email": recipient}], "subject": subject, "htmlContent": html, "textContent": text, "tags": ["zeal-notification", f"zeal-{idem[:240]}"]}
    else:
        url = "https://api.resend.com/emails"
        headers = {"Authorization": f"Bearer {os.environ['RESEND_API_KEY']}", "content-type": "application/json", "Idempotency-Key": idem}
        payload = {"from": os.environ["ZEAL_EMAIL_FROM"], "to": [recipient], "subject": subject, "html": html, "text": text, "tags": [{"name": "zeal-notification", "value": idem[:256]}]}
    if os.environ.get("ZEAL_REPLY_TO"):
        payload["reply_to" if provider == "resend" else "replyTo"] = os.environ["ZEAL_REPLY_TO"]
    try:
        response = requests.post(url, headers=headers, json=payload, timeout=(5, 20))
    except requests.exceptions.ConnectTimeout:
        return ProviderResult(provider, False, category="connect_failure", sanitized_error="Provider connection timed out before submission")
    except requests.exceptions.ReadTimeout:
        return ProviderResult(provider, False, category="timeout", uncertain=True, sanitized_error="Provider response timed out after submission; acceptance is unknown")
    except requests.exceptions.ConnectionError as error:
        message = str(error)
        if any(marker in message for marker in ("NewConnectionError", "NameResolutionError", "Connection refused", "Failed to establish a new connection", "getaddrinfo failed")):
            return ProviderResult(provider, False, category="connect_failure", sanitized_error="Provider connection failed before submission")
        return ProviderResult(provider, False, category="timeout", uncertain=True, sanitized_error="Provider connection ended after submission; acceptance is unknown")
    except requests.exceptions.RequestException:
        return ProviderResult(provider, False, category="timeout", uncertain=True, sanitized_error="Provider request ended after submission; acceptance is unknown")
    if 200 <= response.status_code < 300:
        try:
            data = response.json() if response.content else {}
        except ValueError:
            data = {}
        message_id = (data.get("messageId") or data.get("id")) if isinstance(data, dict) else None
        if not isinstance(message_id, str) or not message_id.strip():
            return ProviderResult(provider, False, category="malformed_response", uncertain=True, sanitized_error="Provider accepted request without a valid message ID; reconcile before retry")
        return ProviderResult(provider, True, message_id)
    retry_after = response.headers.get("Retry-After")
    if response.status_code in (401, 403):
        return ProviderResult(provider, False, category="auth", sanitized_error=f"Provider authentication/configuration rejected ({response.status_code})")
    if response.status_code == 429:
        retry_seconds = None
        if retry_after:
            if retry_after.isdigit():
                retry_seconds = int(retry_after)
            else:
                try:
                    retry_at = parsedate_to_datetime(retry_after)
                    if retry_at.tzinfo is None:
                        retry_at = retry_at.replace(tzinfo=UTC)
                    retry_seconds = max(0, int((retry_at - datetime.now(UTC)).total_seconds()))
                except (TypeError, ValueError, OverflowError):
                    retry_seconds = None
        return ProviderResult(provider, False, category="rate_limit", retry_after_seconds=retry_seconds, sanitized_error="Provider rate limit response")
    if response.status_code >= 500:
        return ProviderResult(provider, False, category="temporary", sanitized_error=f"Provider temporary response ({response.status_code})")
    provider_error = {}
    try:
        provider_error = response.json()
    except ValueError:
        pass
    error_code = str(provider_error.get("code", "")).lower() if isinstance(provider_error, dict) else ""
    error_message = str(provider_error.get("message", "")).lower() if isinstance(provider_error, dict) else ""
    if error_code in ("invalid_email", "invalid_recipient", "recipient_invalid") or ("email" in error_message and ("invalid" in error_message or "not valid" in error_message)):
        return ProviderResult(provider, False, category="invalid_recipient", sanitized_error="Provider rejected an invalid recipient address")
    return ProviderResult(provider, False, category="malformed", sanitized_error=f"Provider rejected email payload ({response.status_code})")


def _send_ses(recipient: str, subject: str, html: str, text: str, idem: str) -> ProviderResult:
    import boto3
    from botocore.exceptions import (
        BotoCoreError,
        ClientError,
        ConnectionClosedError,
        ConnectTimeoutError,
        ReadTimeoutError,
    )

    try:
        response = boto3.client("sesv2", region_name=os.environ["AWS_REGION"]).send_email(
            FromEmailAddress=os.environ["ZEAL_EMAIL_FROM"],
            Destination={"ToAddresses": [recipient]},
            Content={"Simple": {"Subject": {"Data": subject, "Charset": "UTF-8"}, "Body": {"Html": {"Data": html, "Charset": "UTF-8"}, "Text": {"Data": text, "Charset": "UTF-8"}}}},
            EmailTags=[{"Name": "zeal-idempotency", "Value": idem[:256]}],
        )
        message_id = response.get("MessageId")
        if not isinstance(message_id, str) or not message_id.strip():
            return ProviderResult("ses", False, category="malformed_response", uncertain=True, sanitized_error="SES accepted request without a valid message ID; reconcile before retry")
        return ProviderResult("ses", True, message_id)
    except (BotoCoreError, ClientError) as error:
        if isinstance(error, ConnectTimeoutError):
            return ProviderResult("ses", False, category="connect_failure", sanitized_error="SES connection failed before a response")
        if isinstance(error, (ReadTimeoutError, ConnectionClosedError)):
            return ProviderResult("ses", False, category="timeout", uncertain=True, sanitized_error="SES response timed out after submission; acceptance is unknown")
        code = getattr(error, "response", {}).get("Error", {}).get("Code", "")
        if code == "MessageRejected":
            return ProviderResult("ses", False, category="malformed", sanitized_error="SES rejected the message")
        if code == "BadRequestException":
            return ProviderResult("ses", False, category="invalid_recipient", sanitized_error="SES rejected the recipient")
        if code in ("AccessDenied", "InvalidClientTokenId", "SignatureDoesNotMatch"):
            return ProviderResult("ses", False, category="auth", sanitized_error="SES authentication/configuration rejected")
        return ProviderResult("ses", False, category="temporary", sanitized_error="SES request failed")


def _send_smtp(recipient: str, subject: str, html: str, text: str, idem: str) -> ProviderResult:
    host = os.environ.get("SMTP_HOST", "").strip()
    sender = os.environ.get("ZEAL_EMAIL_FROM", "").strip()
    port = int(os.environ.get("SMTP_PORT", "587"))
    if not host or not sender:
        return ProviderResult("smtp", False, category="auth", sanitized_error="SMTP host and sender are required")
    timeout = float(os.environ.get("SMTP_TIMEOUT_SECONDS", "20"))
    sender_name, sender_email = parseaddr(sender)
    message = EmailMessage()
    message["From"] = f"{sender_name} <{sender_email}>" if sender_name else sender_email
    message["To"] = recipient
    message["Subject"] = subject
    domain = sender_email.rpartition("@")[2] or "localhost"
    message["Message-ID"] = f"<{hashlib.sha256(idem.encode()).hexdigest()}@{domain}>"
    message["X-ZEAL-Idempotency-Key"] = idem
    if os.environ.get("ZEAL_REPLY_TO"):
        message["Reply-To"] = os.environ["ZEAL_REPLY_TO"]
    message.set_content(text)
    message.add_alternative(html, subtype="html")
    in_submission = False
    server = None
    try:
        if port == 465:
            server = smtplib.SMTP_SSL(host, port, timeout=timeout, context=ssl.create_default_context())
        else:
            server = smtplib.SMTP(host, port, timeout=timeout)
            server.ehlo()
            if os.environ.get("SMTP_USE_TLS", "true").lower() == "true":
                server.starttls(context=ssl.create_default_context())
                server.ehlo()
        username = os.environ.get("SMTP_USER", "")
        password = os.environ.get("SMTP_PASSWORD", "")
        if username or password:
            if not username or not password:
                return ProviderResult("smtp", False, category="auth", sanitized_error="SMTP username/password configuration is incomplete")
            server.login(username, password)
        in_submission = True
        server.send_message(message, from_addr=sender_email, to_addrs=[recipient])
        server.quit()
        return ProviderResult("smtp", True, message["Message-ID"])
    except smtplib.SMTPAuthenticationError:
        return ProviderResult("smtp", False, category="auth", sanitized_error="SMTP authentication/configuration rejected")
    except smtplib.SMTPRecipientsRefused:
        return ProviderResult("smtp", False, category="invalid_recipient", sanitized_error="SMTP server refused the recipient")
    except smtplib.SMTPResponseException as error:
        if error.smtp_code >= 500:
            return ProviderResult("smtp", False, category="permanent", sanitized_error=f"SMTP server rejected the message ({error.smtp_code})")
        return ProviderResult("smtp", False, category="temporary", sanitized_error=f"SMTP server temporarily rejected the message ({error.smtp_code})")
    except (socket.gaierror, ConnectionRefusedError, smtplib.SMTPConnectError, TimeoutError, OSError):
        if not in_submission:
            return ProviderResult("smtp", False, category="connect_failure", sanitized_error="SMTP connection failed before message submission")
        return ProviderResult("smtp", False, category="timeout", uncertain=True, sanitized_error="SMTP connection ended during submission; acceptance is unknown")
    except smtplib.SMTPException:
        if not in_submission:
            return ProviderResult("smtp", False, category="connect_failure", sanitized_error="SMTP setup failed before message submission")
        return ProviderResult("smtp", False, category="timeout", uncertain=True, sanitized_error="SMTP response ended during submission; acceptance is unknown")
    finally:
        if server is not None:
            try:
                server.close()
            except OSError:
                pass


PROVIDERS = {"brevo": BrevoEmailProvider(), "resend": ResendEmailProvider(), "ses": AwsSesEmailProvider(), "smtp": SmtpEmailProvider()}


def send(provider: str, recipient: str, subject: str, html: str, text: str, idem: str) -> ProviderResult:
    adapter = PROVIDERS.get(provider)
    if not adapter:
        return ProviderResult(provider, False, category="auth", sanitized_error="Provider is not configured")
    return adapter.send(recipient, subject, html, text, idem)
