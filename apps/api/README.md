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

## API and browser security

The local API default is port 8001 and the Vite frontend is port 5173. Set `FRONTEND_URL` to the exact HTTPS frontend origin in production. Production sessions use secure, HTTP-only cookies with `SameSite=None`, CORS credentials are restricted to the configured frontend origin, and authenticated mutations require the session CSRF token. Configure the managed reverse proxy to preserve HTTPS forwarding headers.

If the protected administrator package cannot be transferred, set `NODE_ENV=production` and `EXPECTED_DATABASE_NAME`, then run `npm run bootstrap:admin --workspace @zeal/api`. The command prompts for the name, email and password and does not echo or persist plaintext. It uses an advisory transaction lock and refuses to overwrite an existing administrator.

The first administrator logs in directly at `/admin/login`. The frontend does not show an Admin navigation item. Database and infrastructure owners keep control of their accounts, database role, deployment secrets and backups.
