import dotenv from 'dotenv';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { URL } from 'node:url';

const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
dotenv.config({ path: resolve(root, 'apps/api/.env'), quiet: true });
const source = new URL(process.env.DATABASE_URL || '');
const database = process.argv[2] || '';
if (
  !['localhost', '127.0.0.1', '::1'].includes(source.hostname) ||
  source.port !== '5433' ||
  decodeURIComponent(source.pathname.slice(1)) !== 'zeal_dev' ||
  !/^zeal_isolated_test_[a-f0-9]{10}$/.test(database)
) {
  throw new Error(
    'Refusing verification: expected source zeal_dev and a dedicated zeal_isolated_test target.',
  );
}
const target = new URL(source);
target.pathname = `/${database}`;
const env = {
  ...process.env,
  DATABASE_URL: target.toString(),
  EXPECTED_DATABASE_NAME: database,
  ZEAL_ALLOW_LOCAL_PRIVATE_IMPORT: 'true',
  ZEAL_ALLOW_LOCAL_SEED: 'true',
};
const tsx = resolve(root, 'node_modules/tsx/dist/cli.mjs');
const commands = [
  [tsx, ['apps/api/scripts/import-authorized-barcodes.ts']],
  [tsx, ['apps/api/scripts/import-authorized-admin.ts']],
  [
    resolve(root, 'apps/api/scripts/verify-handover-database.mjs'),
    process.argv.slice(3),
  ],
];
for (const [script, args] of commands) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: root,
    env,
    windowsHide: true,
    encoding: 'utf8',
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.status !== 0) process.exit(result.status ?? 1);
}
