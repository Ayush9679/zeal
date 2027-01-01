import dotenv from 'dotenv';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import pg from 'pg';

const apiDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: join(apiDir, '.env'), quiet: true });
const baseUrl = new URL(process.env.DATABASE_URL || '');
if (
  !['localhost', '127.0.0.1', '::1'].includes(baseUrl.hostname) ||
  baseUrl.port !== '5433' ||
  decodeURIComponent(baseUrl.pathname.slice(1)) !== 'zeal_dev'
)
  throw new Error(
    'Refusing test DB setup: active source must be verified local zeal_dev.',
  );
const name = `zeal_isolated_test_${randomBytes(5).toString('hex')}`;
const admin = new pg.Client({ connectionString: process.env.DATABASE_URL });
await admin.connect();
try {
  const exists = await admin.query(
    'SELECT 1 FROM pg_database WHERE datname=$1',
    [name],
  );
  if (exists.rowCount)
    throw new Error('Random isolated test database name unexpectedly exists.');
  await admin.query(`CREATE DATABASE "${name}"`);
} finally {
  await admin.end();
}

const testUrl = new URL(baseUrl);
testUrl.pathname = `/${name}`;
const env = {
  ...process.env,
  DATABASE_URL: testUrl.toString(),
  EXPECTED_DATABASE_NAME: name,
  REGISTRATION_ENABLED: 'true',
  ZEAL_ALLOW_LOCAL_PRIVATE_IMPORT: 'true',
  ZEAL_ALLOW_LOCAL_SEED: 'true',
};
const tsx = join(apiDir, '..', '..', 'node_modules', 'tsx', 'dist', 'cli.mjs');
const prisma = join(
  apiDir,
  '..',
  '..',
  'node_modules',
  'prisma',
  'build',
  'index.js',
);
function run(executable, args) {
  const result = spawnSync(executable, args, {
    cwd: apiDir,
    env,
    windowsHide: true,
    encoding: 'utf8',
  });
  if (result.status !== 0)
    throw new Error(
      `Isolated setup command failed (exit ${result.status ?? 'unknown'}).`,
    );
  if (result.stdout) process.stdout.write(result.stdout);
}
run(process.execPath, [prisma, 'migrate', 'deploy']);
run(process.execPath, [tsx, 'prisma/seed.ts']);
run(process.execPath, [tsx, 'scripts/import-authorized-barcodes.ts']);
run(process.execPath, [tsx, 'scripts/import-authorized-admin.ts']);
run(process.execPath, [tsx, 'scripts/import-authorized-barcodes.ts']);
run(process.execPath, [tsx, 'scripts/import-authorized-admin.ts']);
const check = new pg.Client({ connectionString: testUrl.toString() });
await check.connect();
try {
  const [counts, history] = await Promise.all([
    check.query(
      'SELECT (SELECT count(*)::int FROM public."Event") AS events, (SELECT count(*)::int FROM public."College") AS colleges',
    ),
    check.query(
      'SELECT count(*)::int AS applied FROM public."_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL',
    ),
  ]);
  console.log(
    JSON.stringify({
      result: 'isolated_database_ready',
      database: name,
      sourceEventCount: counts.rows[0].events,
      collegeCount: counts.rows[0].colleges,
      appliedMigrations: history.rows[0].applied,
    }),
  );
} finally {
  await check.end();
}
run(process.execPath, [
  resolve(apiDir, 'scripts/verify-handover-database.mjs'),
]);
