# Mangalmay ZEAL 25.0 Events Portal

Production portal for ZEAL 25.0, hosted by Mangalmay Group of Institutions on 18–19 February 2027. The repository contains a React/Vite frontend, Express/TypeScript API, Prisma PostgreSQL schema and migrations, and a Celery email worker using Redis.

## Repository layout

- `apps/web`: public event catalogue, registration flow and `/admin/login` administration interface.
- `apps/api`: Express API, Prisma models and migrations, secure provisioning and configuration import tools.
- `apps/email-worker`: persistent email outbox delivery, reminders, recovery and SMTP/Brevo/Resend/SES adapters.
- `docs`: deployment, email delivery and discount operations.
- `apps/web/public/assets`: optimized public artwork and the approved campus payment QR.
- `apps/api/prisma/seed-data/festival-config.json`: exported configuration snapshot. This approved file is intentionally gitignored because the current database includes contact and payment configuration. Transfer it privately with the management handover package.
- `.private/handover/authorized-provisioning.json`: private barcode and existing administrator package. It is gitignored and must be transferred using an approved private channel.

## Requirements

- Node.js 24 or later and npm.
- PostgreSQL 17 or a compatible managed PostgreSQL service.
- Redis 7 for the email worker and scheduler.
- Python 3.12 for the optional email worker.

## Local development

From the repository root:

```powershell
Copy-Item .env.example .env
Copy-Item apps/api/.env.example apps/api/.env
Copy-Item apps/web/.env.example apps/web/.env
npm ci
npm run db:generate
npm run db:validate
```

Set `DATABASE_URL` in `apps/api/.env` to a local PostgreSQL database. The default development origins are frontend `http://localhost:5173` and API `http://localhost:8001`. Start the apps with `npm run dev`. The root Compose file can start Redis and the API/worker stack with `docker compose up -d redis api email-worker email-beat`; configure `DATABASE_URL_DOCKER` for the chosen PostgreSQL endpoint first. Do not run local Compose against the development database unless you intend to use that target.

## Fresh management database initialization

Obtain the approved configuration and private provisioning file through the authorized handover channel. Do not put either file in Git. Create a fresh, empty management-owned PostgreSQL database and create a dedicated application role. Copy the private files to the deployment host with restrictive file permissions.

Set `NODE_ENV=production`, `DATABASE_URL`, `SESSION_SECRET` (at least 32 random characters), `FRONTEND_URL`, and private object storage settings. Keep `REGISTRATION_ENABLED=false` and `EMAIL_ENABLED=false` during setup. Set `ZEAL_PRIVATE_PACKAGE` to the private package location and `EXPECTED_DATABASE_NAME` to the exact new database name.

Run these commands in order from the repository root:

```powershell
npm ci
npm run db:generate
npm run db:validate
npm run db:migrate:deploy
npm run db:seed
npm run import:official-barcodes --workspace @zeal/api
npm run import:authorized-admin --workspace @zeal/api
```

`db:seed` inserts configuration only once and records that initialization in `FestivalSeedState`. A later run changes no configuration and cannot recreate an event deleted by management. Barcode import uses unique primary keys and can safely be repeated. Admin provisioning accepts only a matching existing account or creates it once; it never changes an existing password. After initialization, log in at `/admin/login` and have management verify payment recipient and QR before enabling live payment collection.

The protected package includes official Mangalmay barcode eligibility data only: 4,761 unique values and the existing administrator email, bcrypt hash and account metadata. It contains no historical discount claims, registrations, payments, sessions or audit records. Student discounts are 50% per eligible participant; individual events priced at ₹50 receive no discount; fixed-team pricing applies the current per-team rule.

The exporter reads only approved configuration tables inside a read-only transaction. After management confirms editing is complete, run from `apps/api` with read-only source credentials:

```powershell
npx tsx scripts/export-handover-configuration.ts
$env:ZEAL_EXPORT_PRIVATE = 'true'
npx tsx scripts/export-handover-configuration.ts
Remove-Item Env:\ZEAL_EXPORT_PRIVATE
```

The first command writes the configuration snapshot. The second also refreshes `.private/handover/authorized-provisioning.json`. Protect and transfer both privately. The exporter reports source database identity, event slug/status exclusions and entity counts.

## Deployment and operations

See [Production deployment](docs/PRODUCTION_DEPLOYMENT.md) for service configuration, database migration gates, storage, backups, recovery and release checks. See [Email delivery](docs/EMAIL_DELIVERY.md) for the worker, Redis and SMTP/provider setup. See [Registration discount integration](docs/REGISTRATION_DISCOUNT_INTEGRATION.md) for eligibility and duplicate prevention.

Payment screenshots and other uploads require durable private object storage in production. Local `UPLOAD_DIR` is for development only. Keep the bucket private and serve proof files only through the authenticated API. The included payment QR is a public configuration asset; management must verify the recipient before opening registration.

## Checks

```powershell
npm run typecheck
npm run lint
npm test
npm run build
npm audit --omit=dev
```

API database integration tests write fixture rows, so point them only at a dedicated test database. Create and verify a fresh isolated database with `node apps/api/scripts/create-isolated-test-db.mjs`, then run its suites using the database name printed by that script: `node scripts/run-isolated-regressions.mjs <isolated-database-name>`.

For a clean-database HTTP smoke check (API health, public catalogue, dropdowns, coordinator directory, `/admin/login`, QR and public assets), create another isolated database and run `node scripts/verify-isolated-runtime.mjs <isolated-database-name>` before running database tests that add fixtures.

Never use `prisma migrate reset`, `db push`, or migration commands against an existing production database without an approved migration plan and verified restore point. Infrastructure and database owners retain administrative control of their deployment.

## Event banner management

Administrators can upload, preview, replace or remove event banners from **Admin → Manage Events**. Select a JPEG, PNG or WebP file (5 MB by default) or drop it into the banner section. The API validates decoded image content, corrects orientation, strips metadata and stores a unique optimized WebP. Saving an event updates its image immediately; no frontend rebuild is needed. Bundled `/assets/...` artwork remains supported.

Banner storage has its own `event-banners/` namespace and settings, separate from private payment proofs. Local development uses `EVENT_BANNER_LOCAL_DIR`; Docker Compose mounts a persistent named volume. Production can use S3 or R2 with the existing API storage credentials. Production local storage requires an absolute persistent-volume path and `EVENT_BANNER_LOCAL_PERSISTENT=true`. See [production deployment](docs/PRODUCTION_DEPLOYMENT.md) for permissions, backup, restore and handover commands.
