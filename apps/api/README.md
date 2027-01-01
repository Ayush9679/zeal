# ZEAL API and database setup

The API uses Express 5, TypeScript, Prisma 7 and PostgreSQL. `prisma/schema.prisma` describes the public event configuration, administrator accounts, registration and payment records, sessions, audit records and email outbox. The full migration history is in `prisma/migrations/`.

## Fresh database commands

From the repository root:

```powershell
npm ci
npm run db:generate
npm run db:validate
npm run db:migrate:deploy
npm run db:seed
npm run import:official-barcodes --workspace @zeal/api
npm run import:authorized-admin --workspace @zeal/api
```

The seed uses the privately transferred, approved configuration snapshot and writes it only on first initialization. Do not run `prisma migrate reset` or `db push` for deployment. Before importing the private package, set `DATABASE_URL`, `EXPECTED_DATABASE_NAME`, and `ZEAL_PRIVATE_PACKAGE`; barcode and admin tools check both the URL database name and the connected database identity. Admin provisioning preserves the existing bcrypt password hash and refuses any conflicting account.

## Secure interactive alternative

If the protected administrator package cannot be transferred, an authorized administrator can be created with `npm run bootstrap:admin --workspace @zeal/api`. The command prompts for the name, email and password and does not echo or persist the plaintext password. The script uses an advisory transaction lock and refuses to overwrite an existing administrator. Review `apps/api/scripts/bootstrap-admin.ts` before use and set a fresh database URL. The original local-only destination guard must be changed by management as an intentional deployment operation before using this alternative on its own database.

## Private payment storage

Use `STORAGE_DRIVER=s3` with `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, and `AWS_S3_BUCKET`, or `STORAGE_DRIVER=r2` with `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, and HTTPS `R2_ENDPOINT`. Keep buckets private. New payment proof uploads require persistent storage; do not use an ephemeral server filesystem in production. Authorized staff retrieve proofs through `/api/payment-proofs/:id`.

## Dynamic event banners

The admin event editor uploads JPEG, PNG or WebP images through `POST /api/admin/event-banners` (administrator session plus CSRF token required). Images are decoded with Sharp, oriented, stripped of metadata and optimized to WebP; `EVENT_BANNER_MAX_SIZE`, `EVENT_BANNER_MAX_OUTPUT_SIZE`, `EVENT_BANNER_MAX_INPUT_DIMENSION`, `EVENT_BANNER_MAX_DECODED_PIXELS`, `EVENT_BANNER_MAX_OUTPUT_WIDTH` and `EVENT_BANNER_WEBP_QUALITY` configure limits. The API returns an opaque `artworkKey`; existing event create/update endpoints persist that reference. `DELETE /api/admin/event-banners/:filename` only removes unreferenced upload objects, and public delivery uses `GET /api/event-banners/:filename` for published events. Payment proof objects never use this public path.

`EVENT_BANNER_STORAGE_DRIVER` selects `local`, `s3` or `r2`. S3/R2 uses the existing storage credentials and the `event-banners/` prefix in the configured bucket. Local storage uses `EVENT_BANNER_LOCAL_DIR`; production requires an absolute mounted path and `EVENT_BANNER_LOCAL_PERSISTENT=true`. See `docs/PRODUCTION_DEPLOYMENT.md` for bucket permissions and private handover procedures.

## API and browser security

The local API default is port 8001 and the Vite frontend is port 5173. Set `FRONTEND_URL` to the exact HTTPS frontend origin in production. Production sessions use secure, HTTP-only cookies with `SameSite=None`, CORS credentials are restricted to the configured frontend origin, and authenticated mutations require the session CSRF token. Configure the managed reverse proxy to preserve HTTPS forwarding headers.

If the protected administrator package cannot be transferred, set `NODE_ENV=production` and `EXPECTED_DATABASE_NAME`, then run `npm run bootstrap:admin --workspace @zeal/api`. The command prompts for the name, email and password and does not echo or persist plaintext. It uses an advisory transaction lock and refuses to overwrite an existing administrator.

The first administrator logs in directly at `/admin/login`. The frontend does not show an Admin navigation item. Database and infrastructure owners keep control of their accounts, database role, deployment secrets and backups.
