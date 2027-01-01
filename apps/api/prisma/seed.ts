import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { getPrisma } from '../src/config/database.js';

type Configuration = {
  formatVersion: 2;
  departments: { id: string; name: string; coordinator: string }[];
  colleges: { id: string; name: string }[];
  coordinators: { id: string; name: string; email: string | null }[];
  eventCoordinatorAssignments: { eventId: string; coordinatorId: string }[];
  studentCoordinators: {
    eventId: string;
    name: string;
    phoneRaw: string;
    phoneNormalized: string | null;
    contactStatus: string;
    displayOrder: number;
  }[];
  events: {
    id: string;
    slug: string;
    name: string;
    festivalName: string;
    departmentId: string;
    category: 'technical' | 'cultural' | 'general';
    description: string;
    rules: unknown[];
    feePaise: number | null;
    displayPrice: string | null;
    pricingMode: 'individual' | 'team';
    participationType: 'individual' | 'group' | 'individual_and_group';
    minTeamSize: number;
    maxTeamSize: number;
    eventDate: string | null;
    startTime: string | null;
    endTime: string | null;
    venue: string;
    artworkKey: string | null;
    registrationOpen: boolean;
    published: boolean;
    archived: boolean;
    cancelled: boolean;
  }[];
  settings: Record<string, unknown>;
};

const configPath = resolve(
  process.env.ZEAL_CONFIG_FILE ?? 'prisma/seed-data/festival-config.json',
);
if (!process.env.ZEAL_ALLOW_LOCAL_SEED && !process.env.EXPECTED_DATABASE_NAME) {
  throw new Error(
    'Set EXPECTED_DATABASE_NAME to the authorized fresh management database before seeding.',
  );
}
const targetName = process.env.EXPECTED_DATABASE_NAME;
if (
  targetName &&
  decodeURIComponent(
    new URL(process.env.DATABASE_URL ?? '').pathname.slice(1),
  ) !== targetName
) {
  throw new Error(
    'Seed refused: DATABASE_URL does not match EXPECTED_DATABASE_NAME.',
  );
}
const configuration = JSON.parse(
  await readFile(configPath, 'utf8'),
) as Configuration;
if (configuration.formatVersion !== 2)
  throw new Error(
    'Unsupported festival configuration format. Export an approved configuration first.',
  );

const db = getPrisma();
try {
  const identity = await db.$queryRaw<
    Array<{ database_name: string }>
  >`SELECT current_database() AS database_name`;
  if (targetName && identity[0]?.database_name !== targetName) {
    throw new Error(
      'Connected database does not match EXPECTED_DATABASE_NAME.',
    );
  }
  const seedId = 'zeal-25.0-approved-v2';
  const existing = await db.festivalSeedState.findUnique({
    where: { id: seedId },
  });
  if (existing) {
    console.log(
      'Approved festival configuration was already initialized; no rows were changed.',
    );
  } else {
    const counts = await db.$transaction(
      async (tx) => {
        // This one-time marker prevents later runs from restoring events deleted
        // by management or overwriting any administrator edits after launch.
        if (await tx.festivalSeedState.findUnique({ where: { id: seedId } })) {
          return { alreadyInitialized: true };
        }
        for (const department of configuration.departments) {
          await tx.department.upsert({
            where: { id: department.id },
            create: department,
            update: {},
          });
        }
        for (const college of configuration.colleges) {
          await tx.college.upsert({
            where: { id: college.id },
            create: college,
            update: {},
          });
        }
        for (const coordinator of configuration.coordinators) {
          await tx.coordinator.upsert({
            where: { id: coordinator.id },
            create: coordinator,
            update: {},
          });
        }
        for (const event of configuration.events) {
          const existingEvent = await tx.event.findUnique({
            where: { id: event.id },
            select: { id: true },
          });
          if (!existingEvent) {
            await tx.event.create({
              data: { ...event, eventDate: null, rules: event.rules as never },
            });
            if (event.eventDate) {
              // Event.eventDate is PostgreSQL TIMESTAMP WITHOUT TIME ZONE. Keep
              // its source wall time exactly and avoid machine timezone shifts.
              await tx.$executeRaw`UPDATE "Event" SET "eventDate" = ${event.eventDate}::timestamp WHERE id = ${event.id}`;
            }
          }
        }
        for (const assignment of configuration.eventCoordinatorAssignments) {
          await tx.eventCoordinator.upsert({
            where: { eventId_coordinatorId: assignment },
            create: assignment,
            update: {},
          });
        }
        await tx.eventStudentCoordinator.createMany({
          data: configuration.studentCoordinators,
          skipDuplicates: true,
        });
        await tx.portalSettings.upsert({
          where: { id: 'main' },
          create: configuration.settings as never,
          update: {},
        });
        await tx.festivalSeedState.create({ data: { id: seedId } });
        return {
          alreadyInitialized: false,
          departments: configuration.departments.length,
          colleges: configuration.colleges.length,
          events: configuration.events.length,
          studentCoordinators: configuration.studentCoordinators.length,
        };
      },
      { maxWait: 10_000, timeout: 120_000 },
    );
    console.log(
      `Festival configuration initialization: ${JSON.stringify(counts)}`,
    );
  }
} finally {
  await db.$disconnect();
}
