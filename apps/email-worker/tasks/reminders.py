import os
import re
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from celery_app import app
from db import connect

_KOLKATA = ZoneInfo("Asia/Kolkata")


def _reminder_at(event_date, start_time):
    if not event_date or not start_time:
        return None
    local_date = event_date.isoformat()[:10]
    match = re.fullmatch(r"([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?", start_time.strip())
    if not match:
        return None
    local_start = datetime.fromisoformat(f"{local_date}T{match.group(1)}:{match.group(2)}:00").replace(tzinfo=_KOLKATA)
    return local_start.astimezone(UTC) - timedelta(hours=24)


@app.task(name="zeal.discover_reminders")
def discover_reminders(now=None):
    if os.environ.get("EMAIL_ENABLED", "false").lower() != "true":
        return 0
    now = now or datetime.now(UTC)
    created = 0
    with connect() as conn:
        with conn.transaction():
            events = conn.execute('''SELECT id,name,description,rules,"eventDate","startTime","endTime",venue,"scheduleVersion",cancelled FROM "Event"
                WHERE "eventDate" IS NOT NULL AND published=true AND archived=false AND cancelled=false''').fetchall()
            for event in events:
                when = _reminder_at(event["eventDate"], event["startTime"])
                if when is None or when < now - timedelta(minutes=5):
                    continue
                registrations = conn.execute('''SELECT id,reference,"applicantName","applicantEmail" FROM "Registration"
                    WHERE "eventId"=%s AND status='approved' ''', (event["id"],)).fetchall()
                for registration in registrations:
                    key = f"registration:{registration['id']}:event:{event['id']}:schedule:{event['scheduleVersion']}:reminder"
                    rules = event["rules"] if isinstance(event["rules"], list) else []
                    instructions = "\n".join(str(rule) for rule in rules if isinstance(rule, str)) or event["description"] or "Please review the public event details before attending."
                    payload = {"studentName": registration["applicantName"], "eventName": event["name"], "registrationReference": registration["reference"], "eventDate": event["eventDate"].isoformat()[:10], "startTime": event["startTime"], "endTime": event["endTime"] or "", "venue": event["venue"] or "", "instructions": instructions}
                    result = conn.execute('''INSERT INTO "OutboxEmail" (id,kind,recipient,payload,"templateId","idempotencyKey","registrationId","eventId","scheduleVersion",status,"nextAttempt","createdAt","updatedAt")
                        VALUES (%s,'event_reminder',%s,%s,'event_reminder',%s,%s,%s,%s,'PENDING',%s,now(),now()) ON CONFLICT ("idempotencyKey") DO NOTHING''',
                        (f"rem_{registration['id']}_{event['id']}_v{event['scheduleVersion']}", registration["applicantEmail"].lower(), payload, key, registration["id"], event["id"], event["scheduleVersion"], when))
                    created += result.rowcount
    return created
