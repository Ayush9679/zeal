# Registration idempotency handover

This is a local checkpoint. The release validation section at the end records the latest checks. The earlier results below are retained to explain the test isolation work.

## Completed implementation

- The API hashes the submission key and the normalized request, including the proof fingerprint. A PostgreSQL transaction advisory lock and a unique database index protect concurrent requests. Identical committed requests replay the original reference; a changed payload with the same key returns HTTP 409. Keyless legacy submissions remain independent and retain normalized UTR and barcode constraints.
- The status endpoint accepts the key in a redacted header and returns only completion status and, on success, the reference. The frontend retains the key for an uncertain submission, checks status before allowing a retry, and preserves the submission lock while the request is pending.
- Proof uploads occur outside the database transaction. Temporary objects are scoped to individual requests. A completed replay avoids a second upload, and cleanup preserves the committed proof. Storage used by the integration tests is synthetic.
- The worktree also retains the homepage Featured Events filters and public event card loading, empty, and error states.

## Last verified results

| Check | Last captured result |
| --- | --- |
| Linux dependency install | `npm ci` succeeded with Node 24.24.0 and npm 11.21.3. |
| Isolated PostgreSQL 17 | Prisma Client generated and all 14 migrations applied. |
| Focused HTTP idempotency suite | 7 passed, 0 skipped before the isolation edits. Covered simultaneous identical paid requests with one registration, proof and discount claim, HTTP 409 for conflicting key reuse, lost-response recovery, an in-flight `not_found` check, committed proof preservation, temporary proof cleanup, and free replay. |
| Frontend regression suite | 77 passed across 12 files in the last complete run. |
| Complete API suite | Last structured parallel run reported 124 passed, 5 failed, 0 pending, and 3 failed files. A prior parallel run reported 125 passed and 4 failed. |
| Sequential API suite after isolation edits | No result captured. The latest runner ended during dependency setup. An earlier attempt using generated file arguments collected zero tests. |
| Prisma validation, both typechecks, lint, and both builds | No final results captured after the isolation edits. |

## Remaining failures and unverified isolation changes

The last structured run captured these failed assertions:

- `collegeDiscountDatabase.test.ts:61:56` — “keeps future individual 5000-paise events undiscounted and creates no claim” expected 201, received 409. The response was `Registration opens 18 Feb 2027, 9:00 am IST.`
- `collegeDiscountDatabase.test.ts:68:66` — “rejects fake, duplicate, manipulated-count and manipulated-price inputs” expected 400, received 409.
- `collegeDiscountDatabase.test.ts:75:89` — “rejects a valid barcode when the selected institution is external” expected 400, received 409.
- `registrationIdempotency.database.test.ts:200:26` — “removes the uncommitted synthetic proof after a database validation failure” expected 201 on initial submission, received 409.
- `registrationIdempotency.database.test.ts:210:29` — “replays free registrations without creating a payment proof” expected 201, received 409.

`catalogue-regression.test.ts` was also marked as a failed file. Its failure detail was absent from that report. It reads `prisma/seed-data/festival-config.json` during collection, and the scratch setup supplied only a synthetic Coding event in the database. The ignored approved configuration file was absent from the local seed directory at this checkpoint. The Docker commands below create a synthetic snapshot for the existing seed and catalogue comparison. A synthetic pass verifies the test setup and seed round trip. It does not establish parity with the approved catalogue.

`eventUpdate.test.ts` changes the singleton `PortalSettings` registration window, which can affect submissions in other files. The worktree adds a test-only PostgreSQL session lock to serialize the four files that use or modify that window. The registration suites establish an open window and attempt to restore the captured values. The SQL request lock and concurrent HTTP requests inside the tests are still present. The test-only lock and restoration are unverified. Review teardown on a failed setup or cleanup, restoration when no settings row existed, and the local-only database guard before relying on this setup. No production business logic was changed for test isolation.

## Local files at this checkpoint

| Area | Modified or new files |
| --- | --- |
| Prisma | `apps/api/prisma/schema.prisma`, `apps/api/prisma/migrations/20270102100000_registration_idempotency/migration.sql` |
| API implementation | `apps/api/src/app.ts`, `routes.ts`, `paymentStorage.ts`, `registrationIdempotency.ts` (paths after `app.ts` are relative to `apps/api/src/`) |
| API tests and isolation | `apps/api/src/collegeDiscount.test.ts`, `collegeDiscountDatabase.test.ts`, `dynamicParticipationDatabase.test.ts`, `eventUpdate.test.ts`, `paymentStorage.test.ts`, `databaseTestLock.ts`, `registrationAttemptStatus.test.ts`, `registrationIdempotency.database.test.ts`, `registrationIdempotency.test.ts` (relative to `apps/api/src/`) |
| Web | `apps/web/src/App.tsx`, `App.test.tsx`, `components/EventCardSkeleton.tsx`, `lib/api.ts`, `lib/api.test.ts`, `pages/public/Public.tsx`, `pages/registration/Registration.tsx`, `services/apiPortalService.ts`, `services/institutionSubmission.test.ts`, `services/mockPortalService.ts`, `services/portalService.ts`, `styles/global.css` (relative to `apps/web/src/`) |
| Checkpoint | `docs/IDEMPOTENCY_HANDOVER.md` |

## Resume in Docker

Run this PowerShell block from the monorepo directory during the next session. It uses the cached ZEAL Linux Node image and PostgreSQL 17 image, one lockfile install with the Docker npm cache, and one database per run. The database port is available only in the shared container network namespace. The checked-out source is mounted read-only. The runner copies selected source paths and generates its own synthetic seed file. It does not load a host `.env`, production export, or storage credentials. The command sequence below is prepared for resumption and has not been executed as written.

```powershell
docker info --format '{{.ServerVersion}}'
if ($LASTEXITCODE -ne 0) { throw 'Start Docker Desktop and run from a shell with engine access.' }
$runId = [guid]::NewGuid().ToString('N').Substring(0, 10)
$pg = "zeal-idem-pg-$runId"
$db = "zeal_isolated_test_$runId"
$url = "postgresql://zeal_test:synthetic_local_only@127.0.0.1:5433/${db}?schema=public"
docker volume create zeal-test-npm-cache
docker run --pull never -d --rm --name $pg `
  -e POSTGRES_USER=zeal_test -e POSTGRES_PASSWORD=synthetic_local_only `
  -e "POSTGRES_DB=$db" postgres:17-alpine -p 5433
if ($LASTEXITCODE -ne 0) { throw 'Disposable PostgreSQL failed to start.' }
try {
  $ready = $false
  for ($i = 0; $i -lt 30; $i++) {
    docker exec $pg pg_isready -h 127.0.0.1 -p 5433 -U zeal_test -d $db *> $null
    if ($LASTEXITCODE -eq 0) { $ready = $true; break }
    Start-Sleep -Seconds 1
  }
  if (!$ready) { throw 'Disposable PostgreSQL did not become ready.' }
  $runner = @'
set -eu
mkdir -p /work/apps/api/prisma /work/apps/web
cd /work
cp /source/package.json /source/package-lock.json /source/eslint.config.js .
cp -R /source/scripts .
cp -R /source/apps/api/src /source/apps/api/scripts apps/api/
cp /source/apps/api/package.json /source/apps/api/prisma.config.ts /source/apps/api/tsconfig.json apps/api/
cp /source/apps/api/prisma/schema.prisma apps/api/prisma/
cp -R /source/apps/api/prisma/migrations apps/api/prisma/
cp /source/apps/api/prisma/seed.ts apps/api/prisma/
cp -R /source/apps/web/src /source/apps/web/public /source/apps/web/scripts apps/web/
cp /source/apps/web/package.json /source/apps/web/index.html /source/apps/web/vite.config.ts /source/apps/web/tsconfig*.json apps/web/
npm ci --prefer-offline --no-audit
npm run db:generate --workspace @zeal/api
npm run db:migrate:deploy --workspace @zeal/api
mkdir -p apps/api/prisma/seed-data
cat > apps/api/prisma/seed-data/festival-config.json <<'JSON'
{"formatVersion":2,"departments":[{"id":"synthetic-department","name":"Synthetic Department","coordinator":""}],"colleges":[{"id":"synthetic-college","name":"Synthetic College"}],"coordinators":[],"eventCoordinatorAssignments":[],"studentCoordinators":[],"events":[{"id":"synthetic-coding","slug":"coding","name":"Coding","festivalName":"Synthetic Festival","departmentId":"synthetic-department","category":"technical","description":"Synthetic fixture","rules":[],"feePaise":0,"displayPrice":null,"pricingMode":"individual","participationType":"individual","minTeamSize":1,"maxTeamSize":1,"eventDate":null,"startTime":null,"endTime":null,"venue":"Test venue","artworkKey":null,"registrationOpen":true,"published":true,"archived":false,"cancelled":false}],"settings":{"id":"main","globalRegistrationOpen":true,"registrationOpensAt":"","registrationClosesAt":"","upiId":"synthetic@upi","qrStorageKey":"synthetic-qr"}}
JSON
ZEAL_CONFIG_FILE=/work/apps/api/prisma/seed-data/festival-config.json npm run db:seed --workspace @zeal/api
failed=0
check() {
  label=$1
  shift
  rc=0
  "$@" > "/tmp/$label.log" 2>&1 || rc=$?
  printf '%s exit=%s\n' "$label" "$rc"
  if [ "$rc" -eq 0 ]; then tail -n 10 "/tmp/$label.log"; else tail -n 100 "/tmp/$label.log"; failed=1; fi
}
cd /work/apps/api
check api-sequential node ../../node_modules/vitest/vitest.mjs run --no-file-parallelism
check idempotency-http node ../../node_modules/vitest/vitest.mjs run src/registrationIdempotency.database.test.ts
check api-parallel node ../../node_modules/vitest/vitest.mjs run
cd /work
check web-tests npm run test --workspace @zeal/web
check prisma-validation npm run db:validate --workspace @zeal/api
check api-typecheck npm run typecheck --workspace @zeal/api
check web-typecheck npm run typecheck --workspace @zeal/web
check lint npm run lint
check api-build npm run build --workspace @zeal/api
check web-build npm run build --workspace @zeal/web
exit "$failed"
'@
  ($runner.Replace("`r", '') + "`n") | docker run --pull never --rm -i `
    --network "container:$pg" --mount "type=bind,source=$((Get-Location).Path),target=/source,readonly" `
    -v zeal-test-npm-cache:/root/.npm `
    -e "DATABASE_URL=$url" -e "ZEAL_TEST_DATABASE_URL=$url" -e "EXPECTED_DATABASE_NAME=$db" `
    -e NODE_ENV=test -e REGISTRATION_ENABLED=true -e EMAIL_ENABLED=false `
    -e STORAGE_DRIVER=local -e UPLOAD_DIR=/tmp/zeal-test-proofs `
    -e EVENT_BANNER_STORAGE_DRIVER=local -e EVENT_BANNER_LOCAL_DIR=/tmp/zeal-test-banners `
    --entrypoint sh mangalmay-zeal-portal-api:latest -s
  if ($LASTEXITCODE -ne 0) { throw 'Docker validation failed. See individual exit codes and logs above.' }
} finally {
  docker rm -f $pg 2>$null | Out-Null
}
```

Review the actual counts for both API runs, including skipped tests, before updating deployment readiness. Production migration and deployment require separate approval.

## Release validation and rollout

The Docker rerun applied all 14 migrations to disposable PostgreSQL 17 and seeded a synthetic configuration snapshot. The full API suite passed sequentially and in parallel (130 passed each, zero failed or skipped). The focused idempotency suite passed separately (7/7). Prisma generation and validation, API typecheck, and API build exited zero. The original wrapper appended a carriage return to the shell's final `exit` despite the check commands themselves reporting success. The resume block now adds a newline after that command.

The additional frontend recovery change keeps the attempt key when status is `not_found` after reload and when a retry is rejected while the original request remains uncertain. A user who lost the form on refresh can check again or re-enter the same details using the existing key. The frontend regression tests exercise both cases.

The final frontend rerun exited zero with 78 passed, zero failed or skipped, across 12 files. Web typecheck, ESLint, and the web build each exited zero. Vite reported a nonblocking chunk-size warning. The first frontend-only attempt inherited the image's production environment and omitted dev dependencies. The successful rerun used `npm ci --include=dev` in a disposable container. Git diff checks passed after removing a blank line from the new idempotency helper. The local candidate is ready for release approval. Active deployment IDs, the fresh encrypted backup, and live Neon/R2 behavior are production preflight or post-deployment checks.

1. In Render and Vercel, record the currently active deployment IDs and source commit SHAs for rollback. Check automatic deploy configuration before publishing the approved candidate. Record the approved candidate SHA and retain the current frontend and backend settings.
2. Review the new migration and inspect production migration status through the secure direct Neon connection. Confirm only `20270102100000_registration_idempotency` is pending. Assess the size of `Registration` and schedule the index build for low traffic. The migration adds two nullable columns and a regular unique index. Existing rows retain null metadata, and the index build can briefly block writes.
3. Prepare a fresh full custom-format Neon dump in the restricted backup directory. Use `pg_dump --dbname="$neonUrl" --format=custom --file="$dump"`, check its exit code, then verify `pg_restore --list "$dump"`. Record the original SHA-256, manually create a password-protected RAR5 archive with filename encryption, test the archive, and compare an extracted copy with the original hash. Remove only the temporary plaintext copies after successful verification. Keep backup credentials and archive contents private.
4. Obtain explicit production migration and deployment approval. In the approved candidate checkout, inject the direct URL securely as `DATABASE_URL`. Run `npm run db:migrate:deploy --workspace @zeal/api` and verify migration history with `npx prisma migrate status --config apps/api/prisma.config.ts`. Check that only the approved migration was applied. Keep Render's runtime URL and settings as configured.
5. Deploy the approved backend commit on Render with the existing build and start commands in `render.yaml`. Check `/api/health`, `/api/events`, same-origin proxy behavior, and the current frontend's compatibility. Keyless submission remains supported. The backend can run alongside the old frontend after the additive migration.
6. Promote the matching frontend candidate in Vercel after backend verification. Check public catalogue, effective registration availability, payment page and upload policy, administrator login and protected navigation, and application status. Confirm the new status endpoint rejects malformed keys and returns no personal data.
7. Perform a controlled write smoke test only with separate explicit approval and synthetic fixtures. Avoid student barcodes and simulated real payments. Review active registration success, retry conflicts, proof cleanup, and database contention during rollout.

For application rollback, promote the previous Vercel deployment first, then the previous Render deployment. Keep the additive database columns and index so current and post-release registrations, references and proof links survive. Reconcile any affected records with a targeted, separately approved forward repair. An older encrypted dump is a recovery reference and should be restored to an isolated target for investigation.

## Production preflight and encrypted backup checkpoint

The fresh Neon backup is `zeal-neon-pre-idempotency-20270102-081119Z.rar` in `%LOCALAPPDATA%\ZEAL\private-backups`. Its encrypted file SHA-256 is `25E600A89429EE9B4F330187790ACB81FCAFDF42DD4C43A6AEA9345C87E52142`. RAR5 and its archive encryption header were independently verified. The user confirmed filename encryption and a successful WinRAR Test with their password. An independent password-based archive test was not run by the agent.

The original dump and the user-extracted `verification\zeal-neon-pre-idempotency-20270102-081119Z.dump` both matched SHA-256 `C94E4FAB3E8CB076AF3A6269F05CB85978659C412FE00B37D0D7182FB7CAD1E0`. PostgreSQL 19 `pg_restore --list` on the extracted copy exited zero and contained table-data entries. After these checks, only those two exact plaintext dump files were removed under the user's authorization. The encrypted archive was confirmed present afterward. This removal does not establish erasure of filesystem remnants. Freshness must be assessed again at the approved migration window because production remains live.

The preflight found 13 successful production migrations and only `20270102100000_registration_idempotency` pending by name. A rolled-back attempt for `0004_display_price_and_unique_utr` has a later successful record. The recorded checksum of applied `0005_student_email_outbox` is `70753f27f57d3e043bdf2e105d2259cac64eb779fb8167729649358c0f785587`. The local file and the only trusted local Git version (`23f08e81a32a58dac35ac9c65c20e101ab23e38b`) both hash to `61eff64e0859de72588fc4569cc3d48a9140880bc1af34709f0bb9e28730208c`. LF/CRLF, BOM, encoding and trailing-newline variations did not match production. No original matching file has been recovered. Keep this drift visible. The user acknowledged its residual provenance risk during final preparation, so original-file recovery remains useful if trusted source material becomes available, without reopening the resolved compatibility question.

Active Render and Vercel deployment IDs and source SHAs are still required from authenticated hosting dashboards. The local Git HEAD is `8aee55b81a651f909f784ca7eaff881e38a955af`, and the release candidate is uncommitted. Local validation success does not resolve the production checksum discrepancy. Production release approval remains pending.

## Release diff and historical migration compatibility review

Read-only production inspection confirmed every column introduced by local 0005 with the expected types, nullability and defaults. All seven EmailDeliveryStatus enum values, the indexes created by 0005, and its four validated foreign keys were present with the expected delete/update behavior. Additional EmailWebhookEvent idempotency fields belong to later migrations. Registration occupied 112 kB. OutboxEmail contained 10 records and no null idempotency keys or template IDs. Schema inspection cannot prove the original backfill SQL or recover historical migration bytes.

For Prisma ORM 7, migrate deploy warns about edited applied migrations and applies pending migrations. It does not detect schema drift. Consequently, this checksum mismatch alone is not evidence that the independent additive Registration migration will fail. Historical integrity remains unresolved. Recover the matching file from the original deployment source when available. Do not update its recorded checksum or resolve an already successful migration to conceal the discrepancy. Keep release approval pending while migration provenance and effective hosting controls remain unverified.

- Official Prisma deployment behavior: https://www.prisma.io/docs/orm/v7/prisma-migrate/workflows/development-and-production
- Official migration history guidance: https://www.prisma.io/docs/orm/v7/prisma-migrate/understanding-prisma-migrate/migration-histories

The tracked render.yaml specifies autoDeployTrigger off, but the current dashboard configuration is unverified. vercel.json has no git.deploymentEnabled override. Vercel defaults to automatic Git deployment. Publishing to its production branch could release the frontend early. Confirm dashboard controls, linked branches, project roots, and external CI/hooks before pushing.

After separate approval, use this rollout sequence:

1. Record active Render and Vercel deployment IDs and full source SHAs. Verify production branches, build settings and automatic deployment controls. Disable automatic production publication or configure manual promotion before pushing a release. Hosting control changes require authorization.
2. Reconcile or explicitly review the 0005 discrepancy, and reassess the encrypted backup's freshness at the migration window. Preserve records created since the backup.
3. Commit only the manifest below, publish the approved SHA with automatic deployment controlled, and build the Vercel candidate without promoting the production domain.
4. From the approved checkout, inject the direct Neon URL securely and run `npm run db:migrate:deploy --workspace @zeal/api`. Confirm only the additive idempotency migration is pending immediately beforehand. Review warnings and stop on unexpected errors. Do not reapply 0005.
5. Render Dashboard > Manual Deploy > Deploy a specific commit > approved full SHA. Verify backend health and compatibility with the current frontend. Dashboard specific-commit deployment disables automatic deploys; CLI/API deployment does not do so automatically.
6. Promote the matching Vercel candidate after backend verification. Verify same-origin API routing, catalogue, availability, payment page, admin session and application lookup. Registration write smoke testing requires separate approval.
7. Roll back Vercel first and then Render if needed. Retain the nullable idempotency columns, index and all new records. Older clients without keys remain supported. Roll back the recovery-dependent frontend before removing its backend endpoint.

- Vercel Git behavior: https://vercel.com/docs/git
- Vercel Git controls: https://vercel.com/docs/project-configuration/git-configuration
- Vercel manual promotion: https://vercel.com/docs/deployments/environments
- Render specific-commit behavior: https://render.com/docs/deploys

Proposed commit subject: `feat: add registration idempotency and event discovery UX`

Proposed body: Add atomic keyed registration replay and private submission recovery with safe proof handling. Preserve uncertain attempt keys. Add featured-event search/category filtering and loading skeletons. Include the additive migration, regression tests, database test isolation and handover.

The exact proposed manifest follows. It includes 20 modified tracked files and eight new files. The release preparation section below records the branch and staging checkpoint. No historical migration edit, artwork, backup, credential, private provisioning data or generated artifact is proposed.

```text
apps/api/prisma/migrations/20270102100000_registration_idempotency/migration.sql
apps/api/prisma/schema.prisma
apps/api/src/app.ts
apps/api/src/collegeDiscount.test.ts
apps/api/src/collegeDiscountDatabase.test.ts
apps/api/src/databaseTestLock.ts
apps/api/src/dynamicParticipationDatabase.test.ts
apps/api/src/eventUpdate.test.ts
apps/api/src/paymentStorage.test.ts
apps/api/src/paymentStorage.ts
apps/api/src/registrationAttemptStatus.test.ts
apps/api/src/registrationIdempotency.database.test.ts
apps/api/src/registrationIdempotency.test.ts
apps/api/src/registrationIdempotency.ts
apps/api/src/routes.ts
apps/web/src/App.test.tsx
apps/web/src/App.tsx
apps/web/src/components/EventCardSkeleton.tsx
apps/web/src/lib/api.test.ts
apps/web/src/lib/api.ts
apps/web/src/pages/public/Public.tsx
apps/web/src/pages/registration/Registration.tsx
apps/web/src/services/apiPortalService.ts
apps/web/src/services/institutionSubmission.test.ts
apps/web/src/services/mockPortalService.ts
apps/web/src/services/portalService.ts
apps/web/src/styles/global.css
docs/IDEMPOTENCY_HANDOVER.md
```

## Final release preparation checkpoint

Baseline `8aee55b` resolves to `8aee55b81a651f909f784ca7eaff881e38a955af` (Keep Render registration enabled for approved window). The user confirmed that both production dashboard screenshots identify this baseline. This confirms the source revision based on the user's evidence; the screenshots themselves are not available to the agent. Deployment-specific rollback IDs remain required because a commit SHA alone does not identify an immutable hosting deployment or its configuration.

The user acknowledged the historical 0005 checksum discrepancy after schema inspection and Prisma documentation review. Preserve it as a documented historical risk. It is not an automatic deployment-command blocker or a requirement to repeat checksum experiments. The original applied backfill SQL and exact migration bytes remain unrecovered. No historical migration file or production migration record has been altered. The remaining release gates concern rehearsal approval/results, hosting controls and backup freshness.

The dedicated local branch is `release/zeal-25-idempotency`, based on the full baseline above. Its exact intended index is the 28-file manifest in this document. Commit subject: `feat: add registration idempotency and event discovery UX`. Commit and publication still require explicit approval.

### Prepared backup-based migration rehearsal — separate approval required

The procedure below was prepared before separate approval. The approved execution and verified preservation results are recorded in the completed rehearsal section below. Synthetic database migration and concurrency checks also passed previously.

1. Obtain explicit approval to decrypt the verified archive and restore its production data into an isolated local rehearsal environment. Use the archive already verified in the checkpoint above. The user enters the RAR password privately and extracts a temporary copy only under the restricted ZEAL private backup directory. Verify that copy against the recorded original dump hash as part of the newly approved rehearsal handling. Never copy it into the repository.
2. Use a disposable PostgreSQL 18.7 container to match the inspected Neon server major/version. Use the PostgreSQL 19 pg_restore client for the archive made by pg_dump 19. Pin and record available trusted image digests at execution. Configure the PostgreSQL container with `--network none`, no published ports, synthetic local credentials, a database named `zeal_rehearsal_<unique suffix>`, PGDATA on tmpfs, and bounded memory with swap disabled. Use a client container in the same network namespace with only the single temporary dump mounted read-only and the migration directory mounted read-only. Mount no environment files or private directories. Use existing cached dependencies for the Prisma runner. Creating this environment and obtaining any missing image is part of the separately approved rehearsal.
3. Restore only into that guarded scratch database, using pg_restore 19 with `--exit-on-error --no-owner --no-privileges --dbname=<scratch URL>`. The URL must identify 127.0.0.1 in the isolated container namespace and the exact generated rehearsal database. Check exit status and database identity before proceeding. Do not start the application, an email worker, or an R2 client. If restore requires unavailable Neon-specific extensions or privileges, stop and report the exact restore error before adapting the environment.
4. Using one private verifier process, capture a canonical multiset of every column of every row in every restored public table in memory. Preserve duplicate row multiplicity, explicit nulls, and JSON canonicalization. Keep raw rows and fingerprints out of logs. Record counts and validated foreign-key definitions privately. Verify that 13 successful migrations are present and only idempotency is pending. Save the immutable before-state throughout the migration. Registration, PaymentProof, PaymentReview, DiscountedRegistration, User, Session, AuditLog and OutboxEmail are mandatory comparisons, together with all other restored configuration/transaction tables.
5. From the prepared release candidate in the isolated client environment, point DATABASE_URL exclusively to the guarded rehearsal database and run `npm run db:migrate:deploy --workspace @zeal/api`. Capture sanitized Prisma output and its exit code. Do not run seed, reset, import, or resolve. Expect the acknowledged 0005 warning if emitted by the installed Prisma version. Any other unexpected error stops the rehearsal.
6. Require 14 successful migrations, two new nullable Registration text columns, the valid unique Registration_idempotencyKey_key index, and null idempotency metadata on all restored registrations. Compare Registration row multisets using exactly the old column set; require every value to be identical. Require exact row-multiset equality for every other restored table except _prisma_migrations. In that history table require all previous rows to be identical and exactly the new successful idempotency migration record to be added. Verify that all previous foreign keys remain validated with unchanged definitions and that there are no new orphaned registration/proof/review/discount relationships. Output only table names, aggregate counts and pass/fail. Do not make test registrations or exercise storage writes in this restored database.
7. Report restoration, migration and every preservation comparison before claiming that the backup-based rehearsal passed. Destroy only this task's client/database containers and temporary plaintext extraction after successful verification, retaining the encrypted archive. On failure, preserve the encrypted archive and sanitize the error report. Any temporary production-data artifact outside the restricted approved paths requires separate review before retention.

### Publication and rollback gates

The tracked Render blueprint has autoDeployTrigger off, and Vercel has no git.deploymentEnabled override. Neither file confirms current project settings, deploy hooks, external CI, scheduled actions, or a deployment already queued in a dashboard. Signed-in dashboard access was unavailable at this checkpoint. Do not infer safe publication from the branch name or the local blueprint alone.

Before any approved push, record the effective branch and automatic deploy/promotion state for both projects and retain the actual active deployment IDs. Disable automatic production publication or use an explicitly verified manual-promotion workflow before publishing. Check for queued deployments or hooks capable of assigning the production domains. Merely creating the local release branch and staging files cannot publish them. Until dashboard evidence is available, publishing the candidate is a NO-GO.

Deploy the exact approved backend SHA after the approved additive migration, verify current-frontend compatibility, and only then promote the matching frontend candidate. Preserve VITE_PUBLIC_SITE_URL, Render frontend origin, and the live registration/email/storage settings. Roll back the frontend first, followed by the backend, using the recorded immutable deployment IDs. Retain the additive schema and every post-release registration, payment proof, discount claim and relationship. Never overwrite the live database with the pre-release dump as routine application rollback.

Immediately before production migration, reassess freshness. Aggregate count equality cannot establish that records were unchanged. This live portal has no verified complete change-tracking baseline, so plan a fresh full backup plus encrypted archive/extraction verification close to the migration window, or a separately verified recovery capability that also covers writes since the snapshot. This backup and rehearsal do not guarantee zero data loss from later unrelated production failures.

Current recommendation: the isolated migration rehearsal has passed. Publication and deployment remain NO-GO until effective hosting controls and rollback deployment IDs are recorded and backup freshness is addressed at the migration window. The acknowledged 0005 provenance remains a recorded residual risk. Local application validations remain valid and have not been rerun.

### Completed isolated backup-based rehearsal

The user separately approved decryption, isolated restoration and migration. WinRAR accepted the password through its private local dialog; the password was never supplied to the agent or the container. The extracted dump matched the previously recorded SHA-256 before restoration. Production Neon and R2 were not accessed during this rehearsal, and no application server or email worker was started.

The server ran PostgreSQL 18.7, matching production's inspected version, in `zeal_rehearsal_34128d1840`. Target identity was verified before restoration and before migration. The PostgreSQL server had network mode none, no published ports, no persistent database volume, tmpfs PGDATA, and swap disabled. Restore and verification clients shared only this isolated network namespace. Only the single approved dump and the necessary migration/verifier files were mounted read-only. The verifier cleared inherited environment variables and used synthetic loopback credentials. Raw table rows and integrity fingerprints remained in verifier process memory and were not logged.

Pinned tooling:

- PostgreSQL 18.7 server: `postgres@sha256:8b91ad9fee480dd9c050dd82285299bd6922db2a7cf19afb00fdb936ec561ce5`
- PostgreSQL 19 restore client: `postgres@sha256:6b82e2d3451fb17269ec8993e3aaad8e02f8d729c8c207a0a3cb83a3e938b6b8`
- Cached Linux Node/Prisma environment: `mangalmay-zeal-portal-api@sha256:9856d4946ed16dab08674bc5a418710d462c5b6faa87bfda58b755dc36d13687`

`pg_restore` 19.0 completed with exit 0, zero warning lines and zero error lines using no-owner/no-privileges for the synthetic local role. Prisma 7.10.1 ran its actual `migrate deploy` command through the API Prisma config and exited 0. The timed CLI process took 3,113 ms including startup. It applied only `20270102100000_registration_idempotency`. Contrary to the warning possibility described in general Prisma documentation, this installed runtime emitted no warning or other mention of the historical 0005 mismatch in captured stdout/stderr. This is an observed result, not a claim that migration history was repaired.

There were 13 successful migration records and one historical rolled-back attempt before the rehearsal. After deployment there were 14 successful records and that same historical rollback. Every pre-existing migration-history row remained byte-equivalent at its canonical JSON representation; exactly one new idempotency migration record was added. The local historical migration files and the restored historical records were not modified to reconcile checksums.

Every row in all 25 public application tables matched its pre-migration canonical multiset fingerprint after migration. Registration comparison used all pre-existing columns and independently verified both new columns as nullable text with null values on every old record. Its unique idempotency index was valid. All previous indexes were retained, all previous constraints were unchanged, and all checked foreign keys were validated. Explicit orphan checks returned zero for proof-to-registration, review-to-proof, discount-to-registration, discount-to-barcode, registration-to-event and registration-to-college links. Existing rows were read successfully both before and after the migration.

Selected before/after counts from the backup, not a current live-production inventory:

| Table | Before | After | Existing row fingerprints |
| --- | ---: | ---: | --- |
| Registration | 6 | 6 | Identical |
| PaymentProof | 6 | 6 | Identical |
| PaymentReview | 6 | 6 | Identical |
| DiscountedRegistration | 3 | 3 | Identical |
| CollegeStudent | 4,761 | 4,761 | Identical |
| User | 1 | 1 | Identical, including credential hash and role |
| PortalSettings | 1 | 1 | Identical |
| Session | 17 | 17 | Identical |
| AuditLog | 8 | 8 | Identical |
| OutboxEmail | 10 | 10 | Identical |
| Event | 24 | 24 | Identical |
| EventCoordinator | 24 | 24 | Identical |
| EventStudentCoordinator | 34 | 34 | Identical |
| College | 55 | 55 | Identical |
| Department | 5 | 5 | Identical |

An initial attempt stopped before restoration because readiness caught PostgreSQL's temporary initialization server shutting down. Its containers and extracted plaintext were removed. The user re-extracted privately and the corrected retry waited for the final TCP listener. No application code or timeout was changed. Automatic approval review also rejected an initial image-inspection command that could expose environment variables; the permitted follow-up inspected only image IDs/digests.

Cleanup confirmed the successful rehearsal's database and both client containers were absent, no database volumes were created, and the exact temporary plaintext extraction was removed. The verified encrypted archive remains in the private ZEAL backup directory. Reusable official images and the existing dependency cache were retained. The ignored verifier source contained no production row data and was removed after recording these results. The release retains the approved 28-file manifest, with only this handover updated for the rehearsal.

Rehearsal recommendation: GO for the additive migration's demonstrated backup compatibility and preservation. Production execution still awaits separate release approval, actual rollback deployment IDs/effective automatic deployment controls, and a recovery checkpoint sufficiently current for the live migration window. The successful rehearsal is not authorization to publish or migrate production.
