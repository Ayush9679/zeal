def student_notification_payload(student_email, reference):
    # Outbox contract always supplies exactly one affected student's address.
    return [{"recipient": student_email.lower().strip(), "registrationReference": reference}]
