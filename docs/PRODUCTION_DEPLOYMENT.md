# ZEAL 25.0 deployment guide

## Services and prerequisites

Deploy the Vite frontend as a static site, the Express API as a Node service, PostgreSQL as the system of record, and Redis plus a Celery worker/Beat process for email. Use Node 24+, PostgreSQL 17-compatible service, Redis 7, and Python 3.12. The Render Blueprint in `render.yaml` is a reference for the API and worker processes. Configure production frontend origin in `VITE_API_BASE_URL` and the exact frontend origin in API `FRONTEND_URL`.

## Private handover files

Management receives `apps/api/prisma/seed-data/festival-config.json` and `.private/handover/authorized-provisioning.json` over a private, access-controlled channel after the administrator confirms edits are complete. The second file contains 4,761 official barcode eligibility values plus the existing administrator’s email and bcrypt password hash. Never commit or publish it. It has no previous barcode claims or registration history. Set restrictive file permissions on the deployment host and delete transfer copies according to the agreed records policy.

## Fresh database initialization

Create a new empty PostgreSQL database and a least-privilege application role. Use a separate migration role if the host supports one. Set these values in the platform secret store:

- `DATABASE_URL`: direct PostgreSQL connection URL for this database.
- `EXPECTED_DATABASE_NAME`: exact database name encoded in that URL.
- `ZEAL_PRIVATE_PACKAGE`: path to the private transfer file.
- `SESSION_SECRET`: random value with at least 32 characters.
- `FRONTEND_URL`: exact deployed HTTPS frontend origin.
- `NODE_ENV=production`, `REGISTRATION_ENABLED=false`, `EMAIL_ENABLED=false`.
- `STORAGE_DRIVER=s3` or `r2` and the matching private object-storage credentials.
- Redis `REDIS_URL` and email sender/provider settings for the worker.

Use the committed npm lockfile:

```sh
npm ci
npm run db:generate
npm run db:validate
npm run db:migrate:deploy
npm run db:seed
npm run import:official-barcodes --workspace @zeal/api
npm run import:authorized-admin --workspace @zeal/api
npm run build
```

Run those commands from the repository root. `db:seed` reads the private approved snapshot and applies it once, then records `FestivalSeedState`. Subsequent seed calls do not overwrite administrator changes or recreate deleted events. Barcode import uses conflict-safe inserts. Administrator import creates the existing administrator only when its identity does not already exist; it never overwrites a password. The administrator can access `/admin/login` with their current credentials.

The database schema includes many transactional and operational tables, but these imports populate only departments, colleges, coordinator configuration, events, portal settings, official barcode eligibility and the authorized admin account. Keep registration, payment, claims, session, audit, email outbox and delivery-history tables empty on first launch.

## Exporting a refreshed approved configuration

After management finishes editing events, connect `apps/api/.env` to the authorized source using a read-only database role and run:

```sh
cd apps/api
npx tsx scripts/export-handover-configuration.ts
ZEAL_EXPORT_PRIVATE=true npx tsx scripts/export-handover-configuration.ts
```

The exporter runs a read-only transaction and explicitly selects only public configuration tables plus the 4,761 student barcode eligibility values and existing administrator hash for the private package. It excludes archived/cancelled and test-named events. Transfer both outputs privately. Do not include sample registrations, payment proofs, review history, barcode claims, sessions, audit logs or email jobs.

The latest confirmed source snapshot contains these 24 event slugs: `admad`, `bca-dance`, `business`, `caselet`, `clip-clash`, `coding`, `cook`, `corporate-collage`, `dance-competition`, `deal-quest`, `ecodebate`, `ecofashion`, `face-paint`, `fashion`, `inno-quest`, `nail-art`, `poster`, `pubg`, `quiz-competition`, `raga`, `rangoli`, `robo-race`, `tshirt`, and `turbo-ai-challenge`. The database query returned no archived/cancelled or test-named rows to exclude. A later approved export should replace this list if management changes the catalogue.

## Redis and email

Set `REDIS_URL` for API/worker services. Start the worker and scheduler using `docker compose up -d redis email-worker email-beat` locally, or the matching platform processes in production. Set `EMAIL_ENABLED=false` until sender and provider credentials, delivery and suppression behavior have been checked. SMTP can be selected with `EMAIL_PRIMARY_PROVIDER=smtp`, `SMTP_ENABLED=true`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_USE_TLS`, and `ZEAL_EMAIL_FROM`. Port 465 uses implicit TLS; port 587 uses STARTTLS by default. Brevo, Resend and SES remain supported. Do not put credentials in the repository.

## Payment setup and storage

The original QR remains at `/assets/phonepe-qr.png`; the optimized WebP logos and banners remain under `/assets/`. Verify the QR in the deployed site and have management independently verify the recipient account before enabling registration/payment. Do not replace the QR or infer a payment recipient from repository contents.

Payment screenshots are private uploads and need durable, private object storage. Configure S3 or R2 credentials and verify an authenticated upload/retrieval test in staging. Local `UPLOAD_DIR` is suitable only for local development. Object keys must not be public or embedded in public site content.

## Existing database, backup and recovery

Do not apply fresh-database instructions to a pre-existing management database. Before an upgrade, take a consistent backup, test restore to an isolated staging database, inspect `_prisma_migrations` and compare schema/data effects, then approve an exact pending-migration plan. Never run reset or `db push` on production. Migrations run as an operator step outside application build/start commands.

Keep encrypted backups with defined retention and access control. Record restore point and migration version. For recovery, restore to an isolated database first, verify event configuration, registration/payment counts, constraints and application smoke checks, and only then follow management’s approved recovery plan. Keep payment-object backups aligned with database backup points.

## Release checks and troubleshooting

1. Check `/api/health`, event catalogue, college dropdown, coordinator directory and images.
2. Verify exact configuration against the transferred approved snapshot.
3. Test `/admin/login`, event editing, registration availability and application status with synthetic records only in staging.
4. Confirm zero transactional rows before running any synthetic registration test.
5. Verify Redis, worker and Beat health with email delivery disabled.
6. Test provider delivery only against a controlled internal mailbox.
7. Have management verify the payment recipient and then enable registration/email through separate checks.

For database connectivity, check the URL, role privileges, TLS requirements and service firewall. For missing images, check that the Vite public directory is deployed and event `artworkKey` values use `/assets/...`; `assetUrl` maps known legacy PNG names to included WebP assets. For login, check the provisioned email, bcrypt hash compatibility, session secret, exact frontend origin, HTTPS cookie behavior and proxy forwarding.

Infrastructure and database owners retain control of their deployment and administrator lifecycle.
