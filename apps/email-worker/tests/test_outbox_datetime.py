from datetime import UTC, datetime, timedelta, timezone

from tasks.outbox import _as_utc


def test_naive_postgres_timestamp_is_treated_as_utc():
    value = datetime(2026, 12, 26, 3, 0, 0)

    assert _as_utc(value) == datetime(2026, 12, 26, 3, 0, 0, tzinfo=UTC)


def test_aware_postgres_timestamp_is_normalized_to_utc():
    value = datetime(2026, 12, 26, 8, 30, 0, tzinfo=timezone(timedelta(hours=5, minutes=30)))

    assert _as_utc(value) == datetime(2026, 12, 26, 3, 0, 0, tzinfo=UTC)
