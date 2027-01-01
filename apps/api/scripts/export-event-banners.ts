import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPrisma } from '../src/config/database.js';
import {
  eventBannerStorage,
  storageKeyForArtworkReference,
} from '../src/eventBannerStorage.js';

function assertDatabaseName() {
  const expected = process.env.EXPECTED_DATABASE_NAME;
  const configured = process.env.DATABASE_URL;
  if (!expected || !configured) throw new Error('Set DATABASE_URL and EXPECTED_DATABASE_NAME first.');
  const configuredName = decodeURIComponent(new URL(configured).pathname.slice(1));
  if (configuredName !== expected) throw new Error('Banner export refused: configured database does not match EXPECTED_DATABASE_NAME.');
  return expected;
}

const expectedName = assertDatabaseName();
const repositoryRoot = path.resolve(fileURLToPath(new URL('../../../', import.meta.url)));
const db = getPrisma();
try {
  const identity = await db.$queryRaw<Array<{ database_name: string }>>`SELECT current_database() AS database_name`;
  if (identity[0]?.database_name !== expectedName) throw new Error('Banner export refused: connected database identity did not match.');
  const artwork = await db.event.findMany({
    where: { artworkKey: { startsWith: '/api/event-banners/' } },
    select: { artworkKey: true },
    distinct: ['artworkKey'],
    orderBy: { artworkKey: 'asc' },
  });
  const files = [];
  const output = path.resolve(
    process.env.ZEAL_BANNER_EXPORT_DIR ??
      path.join(repositoryRoot, '.private', 'handover', `event-banners-${new Date().toISOString().replace(/[:.]/g, '-')}`),
  );
  const privateRoot = path.join(repositoryRoot, '.private', 'handover') + path.sep;
  if (!output.startsWith(privateRoot)) throw new Error('Banner export must stay under .private/handover.');
  await mkdir(output, { recursive: true });
  for (const row of artwork) {
    const key = storageKeyForArtworkReference(row.artworkKey);
    if (!key) throw new Error('Unsupported event banner reference found in database.');
    const bytes = await eventBannerStorage.read(key);
    const filename = key.slice('event-banners/'.length);
    await writeFile(path.join(output, filename), bytes, { flag: 'wx' });
    files.push({
      key,
      artworkKey: row.artworkKey,
      filename,
      bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    });
  }
  await writeFile(
    path.join(output, 'manifest.json'),
    `${JSON.stringify({ formatVersion: 1, createdAt: new Date().toISOString(), files }, null, 2)}\n`,
    { flag: 'wx' },
  );
  console.log(`Exported ${files.length} referenced event banners to the private handover directory.`);
} finally {
  await db.$disconnect();
}
