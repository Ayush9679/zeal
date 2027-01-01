import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { getPrisma } from '../src/config/database.js';
import { eventBannerStorage } from '../src/eventBannerStorage.js';

type Manifest = {
  formatVersion: 1;
  files: Array<{ key: string; artworkKey: string; filename: string; bytes: number; sha256: string }>;
};

const expectedName = process.env.EXPECTED_DATABASE_NAME;
const configuredUrl = process.env.DATABASE_URL;
if (!expectedName || !configuredUrl) throw new Error('Set DATABASE_URL and EXPECTED_DATABASE_NAME first.');
if (decodeURIComponent(new URL(configuredUrl).pathname.slice(1)) !== expectedName)
  throw new Error('Banner import refused: configured database does not match EXPECTED_DATABASE_NAME.');
const packageDir = process.env.ZEAL_BANNER_PACKAGE_DIR;
if (!packageDir) throw new Error('Set ZEAL_BANNER_PACKAGE_DIR to the private exported banner package.');
const directory = path.resolve(packageDir);
const manifest = JSON.parse(await readFile(path.join(directory, 'manifest.json'), 'utf8')) as Manifest;
if (manifest.formatVersion !== 1 || !Array.isArray(manifest.files))
  throw new Error('Unsupported event banner package.');
if (manifest.files.length > 10_000) throw new Error('Event banner package has too many files.');

const db = getPrisma();
try {
  const identity = await db.$queryRaw<Array<{ database_name: string }>>`SELECT current_database() AS database_name`;
  if (identity[0]?.database_name !== expectedName) throw new Error('Banner import refused: connected database identity did not match.');
  const references = manifest.files.map((file) => file.artworkKey);
  if (manifest.files.some((file) => file.artworkKey !== `/api/${file.key}`))
    throw new Error('Event banner package references do not match their storage keys.');
  const rows = await db.event.findMany({ where: { artworkKey: { in: references } }, select: { artworkKey: true } });
  const available = new Set(rows.map((row) => row.artworkKey));
  if (references.some((reference) => !available.has(reference)))
    throw new Error('Seed or import the approved event configuration before importing its banner package.');
  let imported = 0;
  for (const file of manifest.files) {
    const expectedFilename = file.key.split('/').at(-1);
    if (!/^event-banners\/[a-f0-9]{32}\.webp$/.test(file.key) ||
        !/^[a-f0-9]{32}\.webp$/.test(file.filename) ||
        file.filename !== expectedFilename || path.basename(file.filename) !== file.filename)
      throw new Error('Invalid key or filename in event banner package.');
    const bytes = await readFile(path.join(directory, file.filename));
    const digest = createHash('sha256').update(bytes).digest('hex');
    if (bytes.length !== file.bytes || digest !== file.sha256)
      throw new Error('Event banner package file failed its integrity check.');
    const existing = await eventBannerStorage.size(file.key);
    if (existing !== undefined) {
      const previous = await eventBannerStorage.read(file.key);
      if (createHash('sha256').update(previous).digest('hex') !== digest)
        throw new Error('A different event banner already uses an imported storage key.');
      continue;
    }
    await eventBannerStorage.importExisting(file.key, bytes);
    imported++;
  }
  console.log(`Imported ${imported} event banners; already-present matching files were left unchanged.`);
} finally {
  await db.$disconnect();
}
