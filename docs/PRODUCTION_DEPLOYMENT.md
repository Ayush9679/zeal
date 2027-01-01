# ZEAL 25.0 deployment guide

## Services and prerequisites

Deploy the Vite frontend to Vercel, the Express API to Render's native Node.js runtime, and PostgreSQL to Neon. Store payment proofs and event banners in a private Cloudflare R2 bucket. Email stays disabled and no Redis or email worker is required for this deployment. Keep `REGISTRATION_ENABLED=false` until live deployment verification is complete.

### Vercel frontend project settings

The Vercel project must use the repository root (`.`) as its **Root Directory**. Do not select `apps/web`: the npm workspace lockfile is at the repository root and the build command targets the web workspace. `vercel.json` sets the Vite framework, `npm ci`, `npm run build --workspace @zeal/web`, output directory `apps/web/dist`, and the SPA fallback rewrite.

Set these Vercel Production environment variables and redeploy after changing them:

- `VITE_API_BASE_URL`: the public HTTPS Render API origin, with no trailing slash (for example, `https://zeal-api.example.com`).
- `VITE_PUBLIC_SITE_URL`: the public HTTPS frontend origin used for generated SEO metadata.

Set the same exact frontend origin in Render's `FRONTEND_URL`. For reliable session-cookie behavior across browsers, use frontend and API custom domains under the same registrable domain (for example, `www.example.com` and `api.example.com`). Keep API credentials and database/storage secrets out of Vercel; only the two `VITE_` values belong in the frontend build environment.

### Render API and Neon/R2 settings

Use the web service in `render.yaml` with the native `node` runtime. From the repository root its build command is `npm ci && npm run db:generate --workspace @zeal/api && npm run build --workspace @zeal/api`; its start command is `npm run start --workspace @zeal/api`. Render supplies `PORT`. The health check is `/api/health`. Migrations are an operator step and are not run by the service build or startup.

Set these Render API environment variables:

- `NODE_ENV=production`
- `DATABASE_URL`: the Neon PostgreSQL connection URL. Use Neon pooled URL for normal API traffic when available; use the Neon direct URL for the migration command below.
- `FRONTEND_URL`: exact deployed Vercel frontend origin (HTTPS, no trailing slash).
- `SESSION_SECRET`: a unique random secret of at least 32 characters (the Blueprint generates one).
- `REGISTRATION_ENABLED=false` and `EMAIL_ENABLED=false`.
- `STORAGE_DRIVER=r2` and `EVENT_BANNER_STORAGE_DRIVER=r2`.
- `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, and `R2_ENDPOINT` (the endpoint must be the account's HTTPS R2 S3-compatible endpoint).
- `MAX_UPLOAD_SIZE=5242880` and the `EVENT_BANNER_*` limits shown in `render.yaml` (5 MB input; 1600 px maximum output width).

Use a private R2 bucket and an access key limited to the needed bucket operations. Both data types use the same bucket but distinct prefixes: payment proofs under `payment/` and banners under `event-banners/`. Do not set local filesystem storage for either production driver. No email provider credentials, Redis service, or worker is needed while email is disabled.

After setting `DATABASE_URL` to the Neon **direct** connection URL, run the approved migrations from the repository root:

```sh
npm ci
npm run db:generate
npm run db:validate
npm run db:migrate:deploy
```

Then configure `DATABASE_URL` on Render with the Neon runtime URL and deploy the API. Do not enable registration as part of these commands; keep it false until the public frontend/API, database, R2 uploads and retrieval, admin session, payment-proof privacy, and registration-closed behavior pass live checks.

### Cross-platform npm install

The API must not declare a platform-specific esbuild executable directly. The root lockfile keeps esbuild's OS-specific executables as optional dependencies, so `npm ci` selects the Linux binary on Vercel/Render and the Windows binary on Windows. Always run `npm ci` from the repository root, where the workspace lockfile lives.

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
- `STORAGE_DRIVER=r2`, `EVENT_BANNER_STORAGE_DRIVER=r2`, and the private R2 credentials listed above.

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

## Email (when enabled in a later release)

Email is disabled in the current deployment. The Render Blueprint therefore defines no Redis, worker, or scheduler services. If email is enabled later, deploy those processes separately, set their credentials in the platform secret store, and verify delivery and suppression behavior before setting `EMAIL_ENABLED=true`. SMTP, Brevo, Resend and SES are supported. Do not put credentials in the repository.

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
5. Verify email remains disabled and no email worker is running.
6. Test provider delivery only against a controlled internal mailbox.
7. Have management verify the payment recipient and then enable registration/email through separate checks.

For database connectivity, check the URL, role privileges, TLS requirements and service firewall. For missing images, check that the Vite public directory is deployed and event `artworkKey` values use `/assets/...`; `assetUrl` maps known legacy PNG names to included WebP assets. For login, check the provisioned email, bcrypt hash compatibility, session secret, exact frontend origin, HTTPS cookie behavior and proxy forwarding.

Infrastructure and database owners retain control of their deployment and administrator lifecycle.

## Dynamic event banner storage

Administrators manage banners in **Admin → Manage Events**. Uploading accepts JPEG, PNG or WebP up to `EVENT_BANNER_MAX_SIZE` (5 MB by default). The API verifies decoded content, applies EXIF orientation, strips metadata, limits decoded pixels/dimensions, and writes optimized WebP no wider than `EVENT_BANNER_MAX_OUTPUT_WIDTH` (1600 px by default) at `EVENT_BANNER_WEBP_QUALITY` (82 by default). Unique references are saved through the existing `Event.artworkKey` field; no migration is required. Existing bundled `/assets/...` paths continue to work.

Set `EVENT_BANNER_STORAGE_DRIVER=local`, `s3` or `r2`. Local development uses `EVENT_BANNER_LOCAL_DIR`; Docker Compose mounts `event_banner_data` at `/app/apps/api/data/event-banners`. For a production filesystem deployment, mount a persistent volume at an absolute path, set `EVENT_BANNER_LOCAL_DIR` to that path, and set `EVENT_BANNER_LOCAL_PERSISTENT=true`. The API refuses production startup for local banners unless both settings are supplied. Container-local ephemeral storage is not a production option.

S3/R2 banner objects use the dedicated `event-banners/` prefix in the bucket selected by the existing AWS/R2 settings. Keep the bucket private. Grant the API role `s3:PutObject`, `s3:GetObject`, and `s3:DeleteObject` only for `event-banners/*`; grant `s3:ListBucket` only with the `event-banners/` prefix condition for orphan cleanup. `HeadObject` uses object read permission. R2 credentials need equivalent object read/write/delete and prefix listing. Do not grant public bucket access. The API serves only keys referenced by published, non-archived events; administrator previews use authenticated requests. Payment screenshots remain in the separate private `payment/` namespace.

`EVENT_BANNER_MAX_SIZE`, `EVENT_BANNER_MAX_OUTPUT_SIZE`, `EVENT_BANNER_MAX_INPUT_DIMENSION`, `EVENT_BANNER_MAX_DECODED_PIXELS`, `EVENT_BANNER_MAX_OUTPUT_WIDTH` and `EVENT_BANNER_WEBP_QUALITY` control processing. Defaults are 5 MB input, 20 MB optimized output, 8000 px input dimension, 40 million decoded pixels, 1600 px output width and quality 82.

### Back up, restore and migrate banners

After setting `DATABASE_URL`, `EXPECTED_DATABASE_NAME` and the configured banner storage driver for the authorized source, run:

```sh
npm run export:event-banners --workspace @zeal/api
```

The script writes referenced images and a hash manifest under the ignored `.private/handover/` directory. Transfer that directory through the same private, access-controlled channel as the database handover; it contains event artwork, not credentials or student records. On the target, first apply the approved configuration/seed so `Event.artworkKey` values exist, then configure the target S3/R2 or persistent local store and run:

```sh
ZEAL_BANNER_PACKAGE_DIR=/secure/path/to/event-banners npm run import:event-banners --workspace @zeal/api
```

The import verifies file hashes, validates optimized WebP content, preserves storage keys, and skips matching files already present. Use the same export/import procedure to move from local to S3/R2 or between object-storage providers. The database references do not contain machine-specific filesystem paths. Keep an encrypted object-store backup or persistent-volume snapshot alongside database backups. Restore database and object files from the same recovery point.

Abandoned uploads are not referenced by events and are eligible for cleanup after seven days. Run `npm run cleanup:event-banners --workspace @zeal/api` with `EXPECTED_DATABASE_NAME` set; adjust `EVENT_BANNER_ORPHAN_AGE_HOURS` only to a value of at least 24 hours. Cleanup checks database references before deleting and does not touch bundled artwork, shared references or private payment proof objects.
