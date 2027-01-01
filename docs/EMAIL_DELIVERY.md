# ZEAL 25.0 student email delivery

## Student notifications

The transactional outbox sends individual messages to the affected student's registration email. It covers registration receipt, approval, rejection, event reminders, rescheduling, important schedule updates, and cancellation. It does not send admin, payment-submission, CC/BCC, or marketing messages. The API inserts registration and status messages inside the associated database transaction. Event schedule notices and reminder invalidation are handled in the event update transaction.

Brevo is primary; Resend is fallback when enabled and configured. SES and SMTP are optional. SMTP can be selected with `EMAIL_PRIMARY_PROVIDER=smtp` and `SMTP_ENABLED=true`. It supports port 465 implicit TLS and STARTTLS for other ports by default, with optional username/password authentication. Failover occurs only when a provider connection failed before submission. An uncertain submission is marked `UNKNOWN` instead of being sent through a second provider.

## Local preview

The six HTML previews use dummy data and the same templates as the worker. They do not access the database, Redis, or email providers. From the repository root:

```powershell
python apps/email-worker/render_previews.py
```

Open [the previews index](../apps/email-worker/previews/index.html). The email header uses the existing public Mangalmay logo at `APP_PUBLIC_URL/assets/mangalmay-logo.webp`; its text brand remains visible if images are blocked.

## Local environment

Keep real values only in the ignored `apps/api/.env` or the deployment secret store. Keep `EMAIL_ENABLED=false` until the manual live test below. SMTP is not used by the Brevo or Resend adapters.

- The Node API and Prisma use `DATABASE_URL` when run directly on Windows.
- Docker Compose passes `DATABASE_URL_DOCKER` to API, worker, and Beat. Use the same user, password, database, port, and query parameters; change only `localhost` to `host.docker.internal`.
- Celery worker and Beat use `REDIS_URL=redis://redis:6379/0` on the private Compose network.
- The API/worker require `BREVO_API_KEY` for Brevo and `ZEAL_EMAIL_FROM` when email is enabled. Resend requires `RESEND_ENABLED=true` and `RESEND_API_KEY`. SMTP requires `SMTP_ENABLED=true`, `SMTP_HOST`, `SMTP_PORT`, and a verified `ZEAL_EMAIL_FROM`; SMTP username/password are optional when the server permits unauthenticated relay. Set `ZEAL_REPLY_TO` only to a student-facing support mailbox. Keep `SES_ENABLED=false` unless SES is deliberately configured.
- `EMAIL_RATE_LIMIT`, `EMAIL_WORKER_CONCURRENCY`, `EMAIL_CIRCUIT_FAILURES`, `EMAIL_CIRCUIT_SECONDS`, and `EMAIL_DLQ_COOLDOWN_SECONDS` tune Celery delivery. Provider quotas are account-specific and must be checked in the provider dashboard.

For production, use management-owned database and Redis credentials from the deployment secret store. A local Docker preflight does not authorize changes to an existing development database. No migrations are part of the email provider procedure.

## First manual live test

Only after PostgreSQL authentication and sender verification pass:

1. Verify the exact `ZEAL_EMAIL_FROM` sender in Brevo. Authenticate its sending domain and check the provider account's transactional sending status and quota. Do not use a free-mail From domain or bypass Brevo's sender requirements.
2. Set `EMAIL_ENABLED=true` in `apps/api/.env` and make sure `REGISTRATION_ENABLED=true` for the test environment. Keep Brevo primary and SES disabled.
3. Restart only the needed Compose services:

   ```powershell
   docker compose --env-file apps/api/.env up -d --force-recreate redis api email-worker email-beat
   ```

4. Submit one normal registration with your own Gmail address through the public registration page and a test event.
5. Read the outbox row (replace the address locally; do not paste it into support/chat):

   ```sql
   SELECT kind, status, "selectedProvider", "providerMessageId", "deliveryStatus", "sentAt"
   FROM "OutboxEmail"
   WHERE kind = 'registration_received' AND recipient = 'YOUR_GMAIL_ADDRESS'
   ORDER BY "createdAt" DESC
   LIMIT 5;
   ```

6. Confirm there is one row with `status = 'SENT'`, `selectedProvider = 'brevo'`, and a provider message ID. Check that ID in Brevo transactional logs and confirm the message is delivered and visible in Gmail's inbox or spam folder. `deliveryStatus = 'accepted'` alone means provider acceptance, not inbox delivery.
7. Verify the same registration produced one outbox row and one provider acceptance. Never retry an `UNKNOWN` row until provider logs establish whether it was accepted.
8. Set `EMAIL_ENABLED=false` and restart API, worker, and Beat again.

Automated tests mock providers and never send email. Do not use an automated test for the live test.
