import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { getPrisma } from './config/database.js';

const source = JSON.parse(
  readFileSync(
    new URL('../prisma/seed-data/festival-config.json', import.meta.url),
    'utf8',
  ),
) as {
  events: Array<{
    slug: string;
    name: string;
    festivalName: string;
    departmentId: string;
    category: string;
    description: string;
    rules: string[];
    feePaise: number | null;
    displayPrice: string | null;
    pricingMode: string;
    participationType: string;
    minTeamSize: number;
    maxTeamSize: number;
    startTime: string | null;
    endTime: string | null;
    venue: string;
    artworkKey: string | null;
    registrationOpen: boolean;
    published: boolean;
  }>;
};

describe('approved ZEAL 25.0 catalogue', () => {
  it.skipIf(!process.env.DATABASE_URL)(
    'keeps the first initialization aligned with the approved configuration snapshot',
    async () => {
      const db = getPrisma();
      const rows = await db.event.findMany({
        where: { slug: { in: source.events.map((event) => event.slug) } },
        include: { department: true },
      });
      expect(rows).toHaveLength(source.events.length);
      const bySlug = new Map(rows.map((row) => [row.slug, row]));
      for (const expected of source.events) {
        const row = bySlug.get(expected.slug);
        expect(row).toBeDefined();
        expect({
          name: row?.name,
          festivalName: row?.festivalName,
          departmentId: row?.departmentId,
          department: row?.department.name,
          category: row?.category,
          description: row?.description,
          rules: row?.rules,
          feePaise: row?.feePaise,
          displayPrice: row?.displayPrice,
          pricingMode: row?.pricingMode,
          participationType: row?.participationType,
          minTeamSize: row?.minTeamSize,
          maxTeamSize: row?.maxTeamSize,
          startTime: row?.startTime,
          endTime: row?.endTime,
          venue: row?.venue,
          artworkKey: row?.artworkKey,
          registrationOpen: row?.registrationOpen,
          published: row?.published,
        }).toEqual({
          name: expected.name,
          festivalName: expected.festivalName,
          departmentId: expected.departmentId,
          department: (
            await db.department.findUniqueOrThrow({
              where: { id: expected.departmentId },
              select: { name: true },
            })
          ).name,
          category: expected.category,
          description: expected.description,
          rules: expected.rules,
          feePaise: expected.feePaise,
          displayPrice: expected.displayPrice,
          pricingMode: expected.pricingMode,
          participationType: expected.participationType,
          minTeamSize: expected.minTeamSize,
          maxTeamSize: expected.maxTeamSize,
          startTime: expected.startTime,
          endTime: expected.endTime,
          venue: expected.venue,
          artworkKey: expected.artworkKey,
          registrationOpen: expected.registrationOpen,
          published: expected.published,
        });
      }
    },
  );
});
