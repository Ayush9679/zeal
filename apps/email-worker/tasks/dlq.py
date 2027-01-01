import os
from datetime import UTC, datetime

from celery_app import app
from db import connect


@app.task(name="zeal.redrive_dlq")
def redrive_dlq(now=None):
    if os.environ.get("EMAIL_ENABLED", "false").lower() != "true":
        return 0
    now = now or datetime.now(UTC)
    cooldown = int(os.environ.get("EMAIL_DLQ_COOLDOWN_SECONDS", "3600"))
    redriven = 0
    with connect() as conn:
        with conn.transaction():
            rows = conn.execute('''SELECT id,"redriveCount","maxRedrives","lastError" FROM "OutboxEmail"
                WHERE status='DEAD_LETTER' AND "redriveCount" < "maxRedrives" AND "failedAt" < %s - (%s * interval '1 second')
                LIMIT 100 FOR UPDATE SKIP LOCKED''', (now, cooldown)).fetchall()
            for row in rows:
                if row["lastError"] and row["lastError"].startswith(("permanent:", "auth:", "invalid_recipient:", "malformed:")):
                    continue
                conn.execute('''UPDATE "OutboxEmail" SET status='RETRY_WAIT', attempts=0, "redriveCount"="redriveCount"+1,
                    "nextAttempt"=%s, "failedAt"=NULL, "updatedAt"=now() WHERE id=%s''', (now, row["id"]))
                redriven += 1
    return redriven


def requeue_corrected(outbox_id: str, corrected_recipient: str | None = None) -> bool:
    if corrected_recipient and "@" not in corrected_recipient:
        raise ValueError("Corrected recipient must be a valid email address")
    with connect() as conn:
        with conn.transaction():
            row = conn.execute('SELECT id,status,recipient FROM "OutboxEmail" WHERE id=%s FOR UPDATE', (outbox_id,)).fetchone()
            if not row or row["status"] not in ("DEAD_LETTER", "SUPPRESSED", "UNKNOWN"):
                return False
            recipient = corrected_recipient.lower().strip() if corrected_recipient else row["recipient"]
            conn.execute('UPDATE "OutboxEmail" SET recipient=%s,status=\'RETRY_WAIT\',attempts=0,"redriveCount"=0,"nextAttempt"=now(),"failedAt"=NULL,"lastError"=NULL,"updatedAt"=now() WHERE id=%s', (recipient, outbox_id))
            if corrected_recipient:
                conn.execute('DELETE FROM "SuppressedEmail" WHERE email=%s', (recipient,))
                conn.execute('''UPDATE "Registration" SET "applicantEmail"=%s WHERE id=(SELECT "registrationId" FROM "OutboxEmail" WHERE id=%s)''', (recipient, outbox_id))
            return True
