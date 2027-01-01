from datetime import UTC, date, datetime

from tasks.reminders import _reminder_at
from templates.render import SUBJECTS, render

STATUS_URL = "http://localhost:5173/application-status"
EVENTS_URL = "http://localhost:5173/events"


def test_registration_confirmation_is_branded_personalized_and_multipart():
    subject, html, plain = render("registration_received", {
        "studentName": "Ayush Kumar", "eventName": "Beat Boxing", "registrationReference": "Z20-DEMO-2048",
        "registrationDate": "2026-12-01T09:00:00+05:30", "eventDate": "2027-02-19", "startTime": "10:30",
        "venue": "Main Auditorium", "status": "pending", "statusUrl": STATUS_URL,
        "logoUrl": "../../web/public/assets/mangalmay-logo.webp",
    })
    assert subject == "ZEAL 25.0 | Your Registration Is Received"
    assert "Hey Ayush," in html and "Beat Boxing" in html and "Z20-DEMO-2048" in html
    assert "Pending review" in html and "Friday, 19 February 2027" in html
    assert "18–19 February 2027 (Asia/Kolkata)" in html and "Festival dates" in plain
    assert "View Application Status" in html and STATUS_URL in html
    assert "Mangalmay Group of Institutions" in html and "role=\"presentation\"" in html and "@media" in html
    assert "awaiting review" in html and "payment approval" not in html.lower()
    assert "Hey Ayush," in plain and "Z20-DEMO-2048" in plain and "<table" not in plain


def test_approval_and_rejection_have_distinct_subjects_and_optional_reason():
    common = {"studentName": "Riya Shah", "eventName": "Raga", "registrationReference": "Z20-R2", "statusUrl": STATUS_URL}
    approval_subject, approval_html, _ = render("registration_approved", {**common, "status": "approved"})
    rejection_subject, rejection_html, _ = render("registration_rejected", {**common, "status": "rejected"})
    assert approval_subject == "ZEAL 25.0 | You're Approved!" and "has been approved" in approval_html
    assert "18–19 February 2027 (Asia/Kolkata)" in approval_html
    assert rejection_subject == "ZEAL 25.0 | Registration Status Update"
    assert "Reason provided" not in rejection_html
    _, reason_html, reason_text = render("registration_rejected", {**common, "status": "rejected", "rejectionReason": "Please update your <document>."})
    assert "Please update your &lt;document&gt;." in reason_html
    assert "Please update your <document>." in reason_text


def test_user_content_is_escaped_and_html_has_plain_text_alternative():
    subject, html, plain = render("registration_received", {"studentName": "<img src=x onerror=alert(1)>", "eventName": "Dance <final>", "registrationReference": "Z20-XSS", "status": "pending", "statusUrl": STATUS_URL})
    assert subject == SUBJECTS["registration_received"]
    assert "Hey &lt;img," in html and "Dance &lt;final&gt;" in html and "onerror=alert(1)" not in html
    assert "<img src=x onerror=alert(1)>" not in html and "Dance <final>" in plain


def test_reminder_shows_event_details_and_kolkata_time():
    subject, html, plain = render("event_reminder", {"studentName": "Aarav", "eventName": "Beat Boxing", "registrationReference": "Z20-R3", "eventDate": "2026-12-30", "startTime": "10:30", "endTime": "12:00", "venue": "Main Auditorium", "instructions": "Bring your student ID.", "statusUrl": STATUS_URL})
    assert subject == "ZEAL 25.0 | Your Event Is Tomorrow!"
    assert "Wednesday, 30 December 2026" in html and "10:30 AM IST" in html and "12:00 PM IST" in html
    assert "Main Auditorium" in html and "Bring your student ID." in html
    assert "View Registration Details" in html and STATUS_URL in html and "Main Auditorium" in plain


def test_reschedule_separates_previous_and_updated_schedule():
    subject, html, plain = render("event_rescheduled", {"studentName": "Aarav", "eventName": "Raga", "registrationReference": "Z20-R4", "changeType": "rescheduled", "previous": {"eventDate": "2026-12-28", "startTime": "10:00", "venue": "Hall A"}, "current": {"eventDate": "2026-12-29", "startTime": "11:00", "venue": "Hall B"}, "instructions": "Use the west entrance.", "statusUrl": STATUS_URL})
    assert subject == "ZEAL 25.0 | Important Event Schedule Update"
    assert "PREVIOUS SCHEDULE" in html and "UPDATED SCHEDULE" in html
    assert "Monday, 28 December 2026" in html and "Tuesday, 29 December 2026" in html
    assert "Hall A" in html and "Hall B" in html and "Use the west entrance." in html
    assert "View Updated Event Schedule" in html and EVENTS_URL in html
    assert "Previous schedule:" in plain and "Updated schedule:" in plain


def test_cancellation_is_clear_and_uses_real_events_route():
    subject, html, plain = render("event_cancelled", {"studentName": "Aarav", "eventName": "Raga", "registrationReference": "Z20-R5", "changeType": "cancelled", "current": {"eventDate": "2026-12-29", "startTime": "11:00", "venue": "Hall B"}, "statusUrl": STATUS_URL})
    assert subject == "ZEAL 25.0 | Event Update"
    assert "has been cancelled" in html and "Cancelled" in html and "Hall B" in html
    assert "View Updated Event Schedule" in html and EVENTS_URL in html and "/events" in plain


def test_reminder_is_exactly_24_hours_before_known_kolkata_start():
    assert _reminder_at(date(2026, 12, 30), "10:30") == datetime(2026, 12, 29, 5, 0, tzinfo=UTC)
    assert _reminder_at(date(2026, 12, 30), None) is None
    assert _reminder_at(date(2026, 12, 30), "25:75") is None


def test_renderer_covers_six_notification_types_without_sending():
    cases = (("registration_received", ""), ("registration_approved", ""), ("registration_rejected", ""), ("event_reminder", ""), ("event_rescheduled", "rescheduled"), ("event_cancelled", "cancelled"))
    rendered = [render(template_id, {"studentName": "Demo Student", "eventName": "Demo Event", "registrationReference": "Z20-DEMO", "status": "pending", "changeType": change, "previous": {}, "current": {}, "statusUrl": STATUS_URL}) for template_id, change in cases]
    assert len(rendered) == 6
    assert all("<html" in html and plain for _, html, plain in rendered)
    assert all("admin@example" not in html.lower() for _, html, _ in rendered)
