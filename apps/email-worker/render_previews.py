"""Render local, dummy-data HTML previews without provider or database access."""

import os
from pathlib import Path

from templates.render import render

PREVIEW_DIR = Path(__file__).parent / "previews"
LOGO_URL = "../../web/public/assets/mangalmay-logo.webp"
STATUS_URL = "http://localhost:5173/application-status"
BASE = {
    "studentName": "Aarav Demo",
    "eventName": "Beat Boxing",
    "registrationReference": "Z20-DEMO-2048",
    "registrationDate": "2026-12-26T10:15:00+05:30",
    "eventDate": "2027-02-19",
    "startTime": "10:30",
    "endTime": "12:00",
    "venue": "Main Auditorium",
    "statusUrl": STATUS_URL,
    "logoUrl": LOGO_URL,
}

CASES = (
    ("registration-confirmation", "registration_received", {"status": "pending"}),
    ("registration-approval", "registration_approved", {"status": "approved"}),
    ("registration-rejection", "registration_rejected", {"status": "rejected", "rejectionReason": "Please update the student ID details before the next registration window."}),
    ("event-reminder", "event_reminder", {"instructions": "Bring your student ID and arrive 15 minutes before the event."}),
    ("event-rescheduling", "event_rescheduled", {"changeType": "rescheduled", "previous": {"eventDate": "2027-02-18", "startTime": "10:00", "endTime": "11:30", "venue": "Seminar Hall A"}, "current": {"eventDate": "2027-02-19", "startTime": "10:30", "endTime": "12:00", "venue": "Main Auditorium"}, "instructions": "Please use the main entrance."}),
    ("event-cancellation", "event_cancelled", {"changeType": "cancelled", "current": {"eventDate": "2027-02-19", "startTime": "10:30", "endTime": "12:00", "venue": "Main Auditorium"}}),
)


def main() -> None:
    PREVIEW_DIR.mkdir(parents=True, exist_ok=True)
    previous_public_url = os.environ.get("APP_PUBLIC_URL")
    os.environ["APP_PUBLIC_URL"] = "http://localhost:5173"
    links = []
    try:
        for filename, template_id, extra in CASES:
            _, html, _ = render(template_id, {**BASE, **extra})
            (PREVIEW_DIR / f"{filename}.html").write_text(html, encoding="utf-8")
            links.append(f'<li><a href="{filename}.html">{filename.replace("-", " ").title()}</a></li>')
    finally:
        if previous_public_url is None:
            os.environ.pop("APP_PUBLIC_URL", None)
        else:
            os.environ["APP_PUBLIC_URL"] = previous_public_url
    index = """<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ZEAL 25.0 email previews</title>
<style>body{margin:0;padding:36px;background:#f5f1f8;color:#302638;font:16px Arial,Helvetica,sans-serif}main{max-width:680px;margin:auto;padding:28px 32px;background:#fff;border:1px solid #e8e0ee;border-radius:16px}h1{color:#54216f}li{margin:12px 0}a{color:#772b87}</style></head>
<body><main><h1>ZEAL 25.0 email previews</h1><p>Static HTML rendered with dummy data. Opening these files never sends email.</p><ul>
""" + "\n".join(links) + "\n</ul></main></body></html>\n"
    (PREVIEW_DIR / "index.html").write_text(index, encoding="utf-8")
    print(f"Rendered {len(CASES)} local previews to {PREVIEW_DIR}")


if __name__ == "__main__":
    main()
