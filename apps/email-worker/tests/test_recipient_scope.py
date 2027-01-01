from emailOutbox_test_adapter import student_notification_payload


def test_notification_builder_uses_only_affected_student():
    recipients = student_notification_payload("student@example.test", "R-1")
    assert recipients == [{"recipient":"student@example.test", "registrationReference":"R-1"}]
    assert all("admin" not in row["recipient"].lower() for row in recipients)


def test_excluded_payment_ack_has_no_template():
    from templates.render import SUBJECTS
    assert "payment_submitted" not in SUBJECTS
