import dotenv from 'dotenv';
import { createHash, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createReadStream, mkdirSync, statSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, URL } from 'node:url';

const apiDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: join(apiDir, '.env'), quiet: true });
const connection = new URL(process.env.DATABASE_URL || '');
const database = decodeURIComponent(connection.pathname.slice(1));
if (
  !['localhost', '127.0.0.1', '::1'].includes(connection.hostname) ||
  connection.port !== '5433' ||
  database !== 'zeal_dev'
) {
  throw new Error(
    'Refusing backup: active database is not local localhost:5433/zeal_dev.',
  );
}

const backupDir = join(tmpdir(), 'zeal-local-database-backups');
mkdirSync(backupDir, { recursive: true });
const file = join(
  backupDir,
  `zeal_dev-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomBytes(3).toString('hex')}.dump`,
);
const pgBin = 'C:\\Program Files\\PostgreSQL\\17\\bin';
const baseArgs = [
  '--host',
  connection.hostname,
  '--port',
  connection.port,
  '--username',
  decodeURIComponent(connection.username),
  '--dbname',
  database,
];
const env = {
  ...process.env,
  PGPASSWORD: decodeURIComponent(connection.password),
};
const dump = spawnSync(
  join(pgBin, 'pg_dump.exe'),
  [...baseArgs, '--format=custom', '--no-owner', '--no-acl', '--file', file],
  { env, windowsHide: true, encoding: 'utf8' },
);
if (dump.status !== 0) {
  try {
    unlinkSync(file);
  } catch {
    /* no partial archive to remove */
  }
  throw new Error(
    `pg_dump failed (exit ${dump.status ?? 'unknown'}): ${(dump.stderr || '').replace(/password\s*=\s*[^\s]+/gi, 'password=[redacted]').trim()}`,
  );
}

const listing = spawnSync(join(pgBin, 'pg_restore.exe'), ['--list', file], {
  windowsHide: true,
  encoding: 'utf8',
});
if (
  listing.status !== 0 ||
  !listing.stdout.includes('Dumped from database version')
)
  throw new Error('Backup archive readability check failed.');
const hash = createHash('sha256');
for await (const chunk of createReadStream(file)) hash.update(chunk);
console.log(
  JSON.stringify({
    result: 'verified',
    file,
    bytes: statSync(file).size,
    sha256: hash.digest('hex'),
    archiveEntries: listing.stdout
      .split(/\r?\n/)
      .filter((line) => /^\s*\d+;/.test(line)).length,
  }),
);
