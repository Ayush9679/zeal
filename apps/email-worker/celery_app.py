import os

from celery import Celery

app = Celery(
    "zeal_email",
    broker=os.environ.get("REDIS_URL", "redis://redis:6379/0"),
    include=["tasks.outbox", "tasks.reminders", "tasks.dlq"],
)
app.conf.update(
    timezone="Asia/Kolkata",
    enable_utc=True,
    task_acks_late=True,
    task_reject_on_worker_lost=True,
    worker_prefetch_multiplier=1,
    broker_connection_retry_on_startup=True,
    task_track_started=True,
    beat_schedule={
        "dispatch-persistent-email-outbox": {"task": "zeal.dispatch_outbox", "schedule": 5.0},
        "discover-event-reminders": {"task": "zeal.discover_reminders", "schedule": 60.0},
        "recover-stale-processing": {"task": "zeal.recover_stale_processing", "schedule": 60.0},
        "redrive-eligible-dlq": {"task": "zeal.redrive_dlq", "schedule": 300.0},
    },
)
app.conf.task_annotations = {
    "zeal.deliver_outbox": {"rate_limit": os.environ.get("EMAIL_RATE_LIMIT", "60/m")},
}
