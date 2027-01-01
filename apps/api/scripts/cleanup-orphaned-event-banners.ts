import { getPrisma } from '../src/config/database.js';
import { eventBannerStorage } from '../src/eventBannerStorage.js';

const expectedName = process.env.EXPECTED_DATABASE_NAME;
if (!expectedName) throw new Error('Set EXPECTED_DATABASE_NAME to the authorized database name.');
const hours = Number(process.env.EVENT_BANNER_ORPHAN_AGE_HOURS ?? 168);
if (!Number.isFinite(hours) || hours < 24 || hours > 24 * 365)
  throw new Error('EVENT_BANNER_ORPHAN_AGE_HOURS must be between 24 and 8760.');
const db = getPrisma();
try {
  const identity = await db.$queryRaw<Array<{ database_name: string }>>`SELECT current_database() AS database_name`;
  if (identity[0]?.database_name !== expectedName) throw new Error('Orphan cleanup refused: connected database identity did not match.');
  const cutoff = Date.now() - hours * 60 * 60 * 1000;
  const objects = await eventBannerStorage.list();
  const old = objects.filter((object) => object.lastModified.getTime() < cutoff);
  const references = old.map((object) => `/api/${object.key}`);
  const linked = await db.event.findMany({ where: { artworkKey: { in: references } }, select: { artworkKey: true } });
  const used = new Set(linked.map((event) => event.artworkKey));
  let removed = 0;
  for (const object of old) {
    if (used.has(`/api/${object.key}`)) continue;
    await eventBannerStorage.remove(object.key);
    removed++;
  }
  console.log(`Removed ${removed} unreferenced event banners older than ${hours} hours.`);
} finally {
  await db.$disconnect();
}
