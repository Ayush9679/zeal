import dotenv from 'dotenv';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { URL } from 'node:url';

const root = resolve(fileURLToPath(new URL('../', import.meta.url)));
dotenv.config({ path: resolve(root, 'apps/api/.env'), quiet: true });
const source = new URL(process.env.DATABASE_URL || '');
const isolatedName = process.argv[2] || '';
if (
  !['localhost', '127.0.0.1', '::1'].includes(source.hostname) ||
  source.port !== '5433' ||
  decodeURIComponent(source.pathname.slice(1)) !== 'zeal_dev' ||
  !/^zeal_isolated_test_[a-f0-9]{10}$/.test(isolatedName)
) {
  throw new Error(
    'Refusing regression run: expected source zeal_dev and a dedicated zeal_isolated_test database name.',
  );
}
const testUrl = new URL(source);
testUrl.pathname = `/${isolatedName}`;
const env = { ...process.env, DATABASE_URL: testUrl.toString() };
const runner = resolve(root, 'node_modules/vitest/vitest.mjs');
const result = spawnSync(
  process.execPath,
  [runner, 'run', '--pool=forks', '--maxWorkers=1', '--no-file-parallelism'],
  { cwd: resolve(root, 'apps/api'), env, windowsHide: true, encoding: 'utf8' },
);
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
process.exit(result.status ?? 1);
