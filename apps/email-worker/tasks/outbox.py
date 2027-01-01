import os
import random
from datetime import UTC, datetime, timedelta

from celery.utils.log import get_task_logger

from celery_app import app
from db import connect
from providers.email import configured_order, is_safe_failover, send
from templates.render import render

logger = get_task_logger(__name__)
BACKOFF_SECONDS = [0, 60, 300, 900, 3600, 10800]
CIRCUIT_FAILURES = int(os.environ.get("EMAIL_CIRCUIT_FAILURES", "5"))
CIRCUIT_SECONDS = int(os.environ.get("EMAIL_CIRCUIT_SECONDS", "300"))


def _as_utc(value: datetime | None) -> datetime | None:
    """Normalize PostgreSQL timestamp-without-time-zone values as UTC.

    Prisma writes DateTime fields as UTC instants, but psycopg returns the
    PostgreSQL timestamp columns without tzinfo. Treat those naive values as
    UTC before comparing them with timezone-aware worker clocks.
    """
    if value is None:
        return None
    if value.tzinfo is None or value.utcoffset() is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


def safe_error(value: str | None) -> str | None:
    if not value:
        return None
    value = value.replace("\r", " ").replace("\n", " ")
    for secret in (os.environ.get("BREVO_API_KEY"), os.environ.get("RESEND_API_KEY"), os.environ.get("AWS_SECRET_ACCESS_KEY")):
        if secret:
            value = value.replace(secret, "[redacted]")
    return value[:300]


def _claim(outbox_id: str):
    with connect() as conn:
        with conn.transaction():
            row = conn.execute('''SELECT o.*, e."scheduleVersion" AS "currentScheduleVersion", e.cancelled AS "eventCancelled", r.status AS "registrationStatus"
                FROM "OutboxEmail" o LEFT JOIN "Event" e ON e.id=o."eventId" LEFT JOIN "Registration" r ON r.id=o."registrationId"
                WHERE o.id=%s FOR UPDATE OF o SKIP LOCKED''', (outbox_id,)).fetchone()
            if not row or row["status"] not in ("PENDING", "RETRY_WAIT"):
                return None
            next_attempt = _as_utc(row["nextAttempt"])
            if next_attempt is None or next_attempt > datetime.now(UTC):
                return None
            if row["kind"] == "event_reminder" and (row["eventCancelled"] or row["registrationStatus"] != "approved" or row["scheduleVersion"] != row["currentScheduleVersion"]):
                conn.execute('UPDATE "OutboxEmail" SET status=%s, "lastError"=%s, "updatedAt"=now() WHERE id=%s', ("SUPPRESSED", "Obsolete event reminder schedule", outbox_id))
                return None
            conn.execute('UPDATE "OutboxEmail" SET status=%s, attempts=attempts+1, "updatedAt"=now() WHERE id=%s', ("PROCESSING", outbox_id))
            row["attempts"] += 1
            return row


def _provider_open(conn, provider: str) -> bool:
    row = conn.execute('SELECT "openUntil" FROM "EmailProviderHealth" WHERE provider=%s', (provider,)).fetchone()
    open_until = _as_utc(row["openUntil"]) if row else None
    return bool(open_until and open_until > datetime.now(UTC))


def _record_attempt(conn, row, provider: str, result, attempt_number: int):
    conn.execute('''INSERT INTO "EmailDeliveryAttempt" (id, "outboxEmailId", provider, "attemptNumber", result, "providerMessageId", "errorCategory", "sanitizedError")
        VALUES (%s,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT ("outboxEmailId", "attemptNumber") DO NOTHING''',
        (f"attempt_{row['id']}_{attempt_number}", row["id"], provider, attempt_number, "accepted" if result.accepted else ("unknown" if result.uncertain else "failed"), result.message_id, result.category, safe_error(result.sanitized_error)))


def _retry(row, category: str, message: str, retry_after: int | None = None):
    attempt = row["attempts"]
    if attempt >= row["maxAttempts"]:
        status = "DEAD_LETTER"
        next_attempt = None
        failed_at = datetime.now(UTC)
    else:
        status = "RETRY_WAIT"
        base = BACKOFF_SECONDS[min(attempt, len(BACKOFF_SECONDS) - 1)]
        delay = max(retry_after, int(base * random.uniform(0.8, 1.2))) if retry_after is not None else (int(base * random.uniform(0.8, 1.2)) if base else 0)
        next_attempt = datetime.now(UTC) + timedelta(seconds=delay)
        failed_at = None
    with connect() as conn:
        conn.execute('''UPDATE "OutboxEmail" SET status=%s, "lastError"=%s, "nextAttempt"=COALESCE(%s,"nextAttempt"), "failedAt"=%s, "updatedAt"=now() WHERE id=%s''', (status, f"{category}:{safe_error(message)}", next_attempt, failed_at, row["id"]))
    if status == "DEAD_LETTER":
        logger.error("Email outbox item entered persistent DLQ", extra={"outbox_id": row["id"], "attempts": attempt, "category": category})


@app.task(name="zeal.dispatch_outbox")
def dispatch_outbox():
    if os.environ.get("EMAIL_ENABLED", "false").lower() != "true":
        return 0
    with connect() as conn:
        rows = conn.execute('''SELECT id FROM "OutboxEmail" WHERE status IN ('PENDING','RETRY_WAIT') AND "nextAttempt"<=now() ORDER BY "nextAttempt", "createdAt" LIMIT 500''').fetchall()
    for row in rows:
        deliver_outbox.delay(row["id"])
    return len(rows)


@app.task(name="zeal.deliver_outbox", bind=True, max_retries=0)
def deliver_outbox(_task, outbox_id: str):
    if os.environ.get("EMAIL_ENABLED", "false").lower() != "true":
        return "disabled"
    row = _claim(outbox_id)
    if not row:
        return "not-claimable"
    if not row["recipient"] or "@" not in row["recipient"]:
        with connect() as conn:
            conn.execute('INSERT INTO "SuppressedEmail" (email, reason) VALUES (%s,%s) ON CONFLICT (email) DO NOTHING', (row["recipient"].lower(), "invalid_recipient"))
            conn.execute('UPDATE "OutboxEmail" SET status=%s, "lastError"=%s, "failedAt"=now(), "updatedAt"=now() WHERE id=%s', ("SUPPRESSED", "invalid_recipient: malformed address", outbox_id))
        return "suppressed"
    with connect() as conn:
        if conn.execute('SELECT 1 FROM "SuppressedEmail" WHERE email=%s', (row["recipient"].lower(),)).fetchone():
            conn.execute('UPDATE "OutboxEmail" SET status=%s, "lastError"=%s, "updatedAt"=now() WHERE id=%s', ("SUPPRESSED", "recipient is on the suppression list", outbox_id))
            return "suppressed"
    providers = configured_order()
    if not providers:
        _retry(row, "configuration", "No enabled email provider is configured")
        return "no-provider"
    preferred = row["selectedProvider"]
    if preferred in providers:
        providers = [preferred] + [p for p in providers if p != preferred]
    with connect() as conn:
        providers = [provider for provider in providers if not _provider_open(conn, provider)]
    if not providers:
        _retry(row, "provider_circuit_open", "All configured provider circuits are open")
        return "circuit-open"
    subject, html, text = render(row["templateId"], row["payload"])
    if row["kind"] == "event_reminder":
        with connect() as conn:
            current = conn.execute('''SELECT o.status,e.cancelled,e."scheduleVersion",r.status AS "registrationStatus" FROM "OutboxEmail" o
                JOIN "Event" e ON e.id=o."eventId" JOIN "Registration" r ON r.id=o."registrationId" WHERE o.id=%s''', (outbox_id,)).fetchone()
            if not current or current["status"] != "PROCESSING" or current["cancelled"] or current["registrationStatus"] != "approved" or current["scheduleVersion"] != row["scheduleVersion"]:
                conn.execute('UPDATE "OutboxEmail" SET status=%s, "lastError"=%s, "updatedAt"=now() WHERE id=%s', ("SUPPRESSED", "Obsolete event reminder schedule", outbox_id))
                return "suppressed"
    last_result = None
    attempt_number = row["attempts"]
    for index, provider in enumerate(providers):
        result = send(provider, row["recipient"], subject, html, text, row["idempotencyKey"])
        last_result = result
        with connect() as conn:
            _record_attempt(conn, row, provider, result, attempt_number)
            if result.accepted:
                conn.execute('''UPDATE "OutboxEmail" SET status='SENT', "deliveryStatus"='accepted', "selectedProvider"=%s, "providerMessageId"=%s, "sentAt"=now(), "lastError"=NULL, "updatedAt"=now() WHERE id=%s''', (provider, result.message_id, outbox_id))
                conn.execute('''INSERT INTO "EmailProviderHealth" (provider,"consecutiveFailures","openUntil","lastErrorCategory") VALUES (%s,0,NULL,NULL)
                    ON CONFLICT (provider) DO UPDATE SET "consecutiveFailures"=0,"openUntil"=NULL,"lastErrorCategory"=NULL,"updatedAt"=now()''', (provider,))
                return "accepted"
            if result.uncertain:
                conn.execute('UPDATE "OutboxEmail" SET status=%s, "selectedProvider"=%s, "lastError"=%s, "updatedAt"=now() WHERE id=%s', ("UNKNOWN", provider, f"unknown:{safe_error(result.sanitized_error)}", outbox_id))
                logger.error("Email send outcome is unknown; automatic failover disabled", extra={"outbox_id": outbox_id, "provider": provider})
                return "unknown"
            if is_safe_failover(result):
                health = conn.execute('''INSERT INTO "EmailProviderHealth" (provider,"consecutiveFailures","lastErrorCategory") VALUES (%s,1,%s)
                    ON CONFLICT (provider) DO UPDATE SET "consecutiveFailures"="EmailProviderHealth"."consecutiveFailures"+1,"lastErrorCategory"=%s,"updatedAt"=now()
                    RETURNING "consecutiveFailures"''', (provider, result.category, result.category)).fetchone()
                if health["consecutiveFailures"] >= CIRCUIT_FAILURES:
                    conn.execute('UPDATE "EmailProviderHealth" SET "openUntil"=now()+(%s * interval \'1 second\') WHERE provider=%s', (CIRCUIT_SECONDS, provider))
                attempt_number += 1
                row["attempts"] += 1
                conn.execute('UPDATE "OutboxEmail" SET attempts=attempts+1 WHERE id=%s', (outbox_id,))
                if index < len(providers) - 1:
                    continue
                break
            if result.category == "invalid_recipient":
                conn.execute('INSERT INTO "SuppressedEmail" (email,reason,provider) VALUES (%s,%s,%s) ON CONFLICT (email) DO NOTHING', (row["recipient"].lower(), "provider_permanent_recipient_rejection", provider))
                conn.execute('UPDATE "OutboxEmail" SET status=%s, "selectedProvider"=%s, "lastError"=%s, "failedAt"=now(), "updatedAt"=now() WHERE id=%s', ("SUPPRESSED", provider, f"permanent:{safe_error(result.sanitized_error)}", outbox_id))
                return "suppressed"
            if result.category in ("malformed", "permanent"):
                conn.execute('UPDATE "OutboxEmail" SET status=%s, "selectedProvider"=%s, "lastError"=%s, "failedAt"=now(), "updatedAt"=now() WHERE id=%s', ("DEAD_LETTER", provider, f"permanent:{safe_error(result.sanitized_error)}", outbox_id))
                return "dead-letter"
            if result.category == "auth":
                conn.execute('UPDATE "OutboxEmail" SET status=%s, "selectedProvider"=%s, "lastError"=%s, "failedAt"=now(), "updatedAt"=now() WHERE id=%s', ("DEAD_LETTER", provider, f"auth:{safe_error(result.sanitized_error)}", outbox_id))
                logger.error("Email provider configuration requires operator action", extra={"provider": provider, "outbox_id": outbox_id})
                return "dead-letter"
            if result.category == "rate_limit":
                _retry(row, result.category, result.sanitized_error or result.category, result.retry_after_seconds)
                return "retry"
            # Provider 5xx responses are explicit but potentially post-acceptance; retry the same provider only.
            _retry(row, result.category or "temporary", result.sanitized_error or "Temporary provider failure")
            return "retry"
    if last_result:
        _retry(row, "connect_failure", last_result.sanitized_error or "All providers unreachable")
    return "retry"


@app.task(name="zeal.recover_stale_processing")
def recover_stale_processing():
    with connect() as conn:
        result = conn.execute('''UPDATE "OutboxEmail" SET status='UNKNOWN', "lastError"='unknown:worker exited during send; reconcile before retry', "updatedAt"=now()
            WHERE status='PROCESSING' AND "updatedAt" < now() - interval '10 minutes' ''')
        return result.rowcount
