import { mkdir, readFile, stat } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { URL } from 'node:url';
import dotenv from 'dotenv';

const root = resolve(import.meta.dirname, '../../..');
const env = dotenv.parse(
  await readFile(resolve(root, 'apps/api/.env'), 'utf8'),
);
const url = new URL(env.DATABASE_URL ?? '');
const database = decodeURIComponent(url.pathname.slice(1));
if (
  !['localhost', '127.0.0.1'].includes(url.hostname) ||
  database !== 'zeal_dev'
) {
  throw new Error('Refusing backup for an unexpected database.');
}

const directory = resolve(root, 'backups');
await mkdir(directory, { recursive: true });
const file = resolve(directory, 'zeal_dev-before-date-revision-20261231.dump');
const args = [
  '--format=custom',
  `--file=${file}`,
  `--host=${url.hostname}`,
  `--port=${url.port || '5432'}`,
  `--username=${decodeURIComponent(url.username)}`,
  `--dbname=${database}`,
  '--no-password',
];
const environment = {
  ...process.env,
  PGPASSWORD: decodeURIComponent(url.password),
};
const dump = spawnSync('C:/Program Files/PostgreSQL/17/bin/pg_dump.exe', args, {
  encoding: 'utf8',
  env: environment,
});
if (dump.status !== 0) throw new Error(dump.stderr || 'pg_dump failed.');

const check = spawnSync(
  'C:/Program Files/PostgreSQL/17/bin/pg_restore.exe',
  ['--list', file],
  { encoding: 'utf8' },
);
const tableDataEntries =
  check.stdout?.split(/\r?\n/).filter((line) => line.includes('TABLE DATA'))
    .length ?? 0;
const bytes = (await stat(file)).size;
if (check.status !== 0 || tableDataEntries === 0 || bytes < 10_000) {
  throw new Error(check.stderr || 'Database backup verification failed.');
}
console.log(
  JSON.stringify(
    { file, bytes, verifiedTableDataEntries: tableDataEntries },
    null,
    2,
  ),
);
