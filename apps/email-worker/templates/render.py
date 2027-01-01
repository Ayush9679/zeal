import os
from datetime import UTC, date, datetime
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

from jinja2 import Environment, FileSystemLoader, select_autoescape

TEMPLATE_DIR = os.path.dirname(__file__)
KOLKATA = ZoneInfo("Asia/Kolkata")
FESTIVAL_DATES = "18–19 February 2027 (Asia/Kolkata)"
env = Environment(loader=FileSystemLoader(TEMPLATE_DIR), autoescape=select_autoescape(["html", "xml"]))

SUBJECTS = {
    "registration_received": "ZEAL 25.0 | Your Registration Is Received",
    "registration_approved": "ZEAL 25.0 | You're Approved!",
    "registration_rejected": "ZEAL 25.0 | Registration Status Update",
    "event_reminder": "ZEAL 25.0 | Your Event Is Tomorrow!",
    "event_rescheduled": "ZEAL 25.0 | Important Event Schedule Update",
    "event_updated": "ZEAL 25.0 | Important Event Update",
    "event_cancelled": "ZEAL 25.0 | Event Update",
}


def _text(value) -> str:
    return "" if value is None else str(value).strip()


def _date(value) -> str:
    raw = _text(value)
    if not raw or raw.lower() in {"date to be announced", "tba", "none"}:
        return ""
    try:
        return date.fromisoformat(raw[:10]).strftime("%A, %d %B %Y")
    except ValueError:
        return raw


def _time(value) -> str:
    raw = _text(value)
    if not raw or raw.lower() in {"time to be announced", "tba", "none"}:
        return ""
    try:
        return datetime.strptime(raw[:5], "%H:%M").strftime("%I:%M %p IST").lstrip("0")
    except ValueError:
        return raw


def _submitted(value) -> str:
    raw = _text(value)
    if not raw:
        return ""
    try:
        parsed = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=UTC)
        return parsed.astimezone(KOLKATA).strftime("%d %B %Y, %I:%M %p IST").lstrip("0")
    except ValueError:
        return raw


def _schedule(value) -> dict:
    value = value if isinstance(value, dict) else {}
    return {
        "date_display": _date(value.get("eventDate") or value.get("event_date")),
        "time_display": _time(value.get("startTime") or value.get("start_time")),
        "venue_display": _text(value.get("venue")),
    }


def _public_root(status_url: str) -> str:
    configured = _text(os.environ.get("APP_PUBLIC_URL")).rstrip("/")
    if configured:
        return configured
    parsed = urlsplit(status_url)
    return f"{parsed.scheme}://{parsed.netloc}" if parsed.scheme and parsed.netloc else ""


def render(template_id: str, payload: dict) -> tuple[str, str, str]:
    data = dict(payload or {})
    data["student_name"] = _text(data.get("studentName") or data.get("student_name"))
    data["first_name"] = data["student_name"].split()[0] if data["student_name"] else "there"
    data["event_name"] = _text(data.get("eventName") or data.get("event_name")) or "ZEAL 25.0 event"
    data["registration_reference"] = _text(data.get("registrationReference") or data.get("registration_reference"))
    data["status"] = _text(data.get("status")).lower()
    data["status_label"] = {"pending": "Pending review", "approved": "Approved", "rejected": "Rejected", "cancelled": "Cancelled"}.get(data["status"], data["status"].title())
    data["registration_date_display"] = _submitted(data.get("registrationDate") or data.get("registration_date"))
    data["event_date_display"] = _date(data.get("eventDate") or data.get("event_date"))
    data["start_time_display"] = _time(data.get("startTime") or data.get("start_time"))
    data["end_time_display"] = _time(data.get("endTime") or data.get("end_time"))
    data["venue_display"] = _text(data.get("venue"))
    data["rejection_reason"] = _text(data.get("rejectionReason") or data.get("rejection_reason"))
    data["instructions"] = _text(data.get("instructions"))
    status_url = _text(data.get("statusUrl") or data.get("status_url"))
    public_root = _public_root(status_url)
    if not status_url and public_root:
        status_url = f"{public_root}/application-status"
    data["status_url"] = status_url
    data["events_url"] = f"{public_root}/events" if public_root else ""
    data["logo_url"] = _text(data.get("logoUrl") or data.get("logo_url")) or (f"{public_root}/assets/mangalmay-logo.webp" if public_root else "")
    data["reply_to_configured"] = bool(_text(os.environ.get("ZEAL_REPLY_TO")))

    if template_id == "registration_received":
        filename, headline, eyebrow = "registration_received.html", "Your registration is received", "Registration confirmation"
        data["preheader"] = f"We received your registration for {data['event_name']}."
        data["details"] = [("Event", data["event_name"]), ("Reference", data["registration_reference"]), ("Festival dates", FESTIVAL_DATES), *([("Team", data["team_name"])] if data.get("team_name") else []), *([("Participants", str(data["participant_count"]))] if data.get("participant_count") else []), ("Event date", data["event_date_display"]), ("Event time", data["start_time_display"]), ("Venue", data["venue_display"]), ("Submitted", data["registration_date_display"]), ("Status", data["status_label"])]
    elif template_id in ("registration_approved", "registration_rejected"):
        filename = "registration_status.html"
        data["approved"] = template_id == "registration_approved"
        headline, eyebrow = (("You’re approved!", "Registration approved") if data["approved"] else ("Registration status update", "Registration decision"))
        data["preheader"] = f"Your registration for {data['event_name']} has been {data['status'] or 'reviewed'}."
        data["details"] = [("Event", data["event_name"]), ("Reference", data["registration_reference"]), ("Festival dates", FESTIVAL_DATES), ("Event date", data["event_date_display"]), ("Event time", data["start_time_display"]), ("Venue", data["venue_display"]), ("Status", data["status_label"])]
    elif template_id == "event_reminder":
        filename, headline, eyebrow = "event_reminder.html", "Your event is tomorrow", "A ZEAL reminder"
        data["preheader"] = f"Your {data['event_name']} schedule and registration details."
        data["details"] = [("Event", data["event_name"]), ("Reference", data["registration_reference"]), ("Date", data["event_date_display"]), ("Time", data["start_time_display"]), ("Ends", data["end_time_display"]), ("Venue", data["venue_display"])]
    else:
        filename = "event_schedule_update.html"
        change = _text(data.get("changeType") or data.get("change_type"))
        data["change_type"] = change or ("cancelled" if template_id == "event_cancelled" else "rescheduled" if template_id == "event_rescheduled" else "important_update")
        data["cancelled"] = data["change_type"] in {"cancelled", "event_cancelled"} or template_id == "event_cancelled"
        data["rescheduled"] = data["change_type"] in {"rescheduled", "event_rescheduled"} or template_id == "event_rescheduled"
        data["previous"] = _schedule(data.get("previous"))
        data["current"] = _schedule(data.get("current"))
        headline, eyebrow = (("Event update", "Event cancellation") if data["cancelled"] else ("The event schedule has changed", "Please review the new schedule") if data["rescheduled"] else ("An important event update", "Event information"))
        data["preheader"] = f"An update about {data['event_name']} at ZEAL 25.0."
        current = data["current"]
        data["details"] = [("Event", data["event_name"]), ("Reference", data["registration_reference"]), ("Date", current["date_display"]), ("Time", current["time_display"]), ("Venue", current["venue_display"]), ("Status", "Cancelled" if data["cancelled"] else "Schedule updated")]

    subject = SUBJECTS.get(template_id, SUBJECTS["event_updated"])
    data.update(subject=subject, headline=headline, eyebrow=eyebrow)
    html = env.get_template(filename).render(**data)
    lines = [subject, "", f"Hey {data['first_name']},", ""]
    if template_id == "registration_received":
        lines.append(f"We received your registration for {data['event_name']}. It is awaiting review; this confirms receipt only.")
    elif template_id == "registration_approved":
        lines.append(f"Your registration for {data['event_name']} has been approved.")
    elif template_id == "registration_rejected":
        lines.append(f"Your registration for {data['event_name']} has been reviewed.")
    elif template_id == "event_reminder":
        lines.append(f"Your event {data['event_name']} is tomorrow.")
    elif data.get("cancelled"):
        lines.append(f"The event {data['event_name']} has been cancelled.")
    elif data.get("rescheduled"):
        lines.append(f"The schedule for {data['event_name']} has changed.")
    else:
        lines.append(f"There is an important update about {data['event_name']}.")
    lines.append("")
    for label, value in data.get("details", []):
        if value:
            lines.append(f"{label}: {value}")
    if template_id == "registration_rejected" and data["rejection_reason"]:
        lines.extend(["", f"Reason provided: {data['rejection_reason']}"])
    if template_id == "event_rescheduled":
        for title, schedule in (("Previous schedule", data["previous"]), ("Updated schedule", data["current"])):
            lines.extend(["", f"{title}:"])
            for label, key in (("Date", "date_display"), ("Time", "time_display"), ("Venue", "venue_display")):
                if schedule[key]:
                    lines.append(f"{label}: {schedule[key]}")
    if data["instructions"]:
        lines.extend(["", "Important information:", data["instructions"]])
    is_event_change = template_id in {"event_rescheduled", "event_updated", "event_cancelled"}
    cta_url = data["events_url"] if is_event_change else data["status_url"]
    if cta_url:
        cta_label = "View Updated Event Schedule" if is_event_change else "View Registration Details"
        lines.extend(["", f"{cta_label}: {cta_url}"])
    lines.extend(["", "Mangalmay ZEAL 25.0", "Official student communication."])
    if data["reply_to_configured"]:
        lines.append("Questions? Reply to this message and the festival team will assist you.")
    return subject, html.rstrip() + "\n", "\n".join(lines) + "\n"
