import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { URL } from 'node:url';
import pg from 'pg';

const apiRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const root = resolve(apiRoot, '../..');
const source = JSON.parse(
  await readFile(
    resolve(apiRoot, 'prisma/seed-data/festival-config.json'),
    'utf8',
  ),
);
const privatePackage = JSON.parse(
  await readFile(
    resolve(root, '.private/handover/authorized-provisioning.json'),
    'utf8',
  ),
);
const url = new URL(process.env.DATABASE_URL || 'postgresql://invalid/invalid');
if (
  !['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname) ||
  url.port !== '5433' ||
  !/^zeal_isolated_test_[a-f0-9]{10}$/.test(
    decodeURIComponent(url.pathname.slice(1)),
  )
) {
  throw new Error(
    'Refusing verification: DATABASE_URL must identify the dedicated zeal_isolated_test database.',
  );
}

const client = new pg.Client({ connectionString: url.toString() });
await client.connect();
function runSeed() {
  const result = spawnSync(
    process.execPath,
    [resolve(root, 'node_modules/tsx/dist/cli.mjs'), 'prisma/seed.ts'],
    {
      cwd: apiRoot,
      env: process.env,
      windowsHide: true,
      encoding: 'utf8',
    },
  );
  if (result.status !== 0)
    throw new Error(`Seed rerun failed: ${result.stderr || result.stdout}`);
  return result.stdout.trim();
}
try {
  const dbName = (await client.query('SELECT current_database() AS name'))
    .rows[0].name;
  if (!/^zeal_isolated_test_[a-f0-9]{10}$/.test(dbName))
    throw new Error('Connected database identity changed during verification.');
  const eventRows = (
    await client.query(`SELECT id, slug, name, "festivalName", "departmentId", category, description, rules,
      "feePaise", "displayPrice", "pricingMode", "participationType", "minTeamSize", "maxTeamSize", "eventDate"::text AS "eventDate",
      "startTime", "endTime", venue, "artworkKey", "registrationOpen", published, archived, cancelled
    FROM "Event" ORDER BY slug, id`)
  ).rows;
  const expectedEvents = source.events;
  const actualEvents = eventRows;
  if (JSON.stringify(actualEvents) !== JSON.stringify(expectedEvents)) {
    const actualBySlug = new Map(
      actualEvents.map((event) => [event.slug, event]),
    );
    const eventDifferences = expectedEvents.flatMap((expected) => {
      const actual = actualBySlug.get(expected.slug);
      if (!actual) return [{ slug: expected.slug, fields: ['missing'] }];
      const fields = Object.keys(expected).filter(
        (key) => JSON.stringify(expected[key]) !== JSON.stringify(actual[key]),
      );
      return fields.length ? [{ slug: expected.slug, fields }] : [];
    });
    throw new Error(
      `Seeded event configuration differs from approved snapshot: ${JSON.stringify({ expectedCount: expectedEvents.length, actualCount: actualEvents.length, differences: eventDifferences, sampleDates: { expected: expectedEvents[0]?.eventDate, actual: actualEvents[0]?.eventDate } })}`,
    );
  }
  const departments = (
    await client.query(
      'SELECT id, name, coordinator FROM "Department" ORDER BY name, id',
    )
  ).rows;
  const colleges = (
    await client.query('SELECT id, name FROM "College" ORDER BY name, id')
  ).rows;
  if (
    JSON.stringify(departments) !== JSON.stringify(source.departments) ||
    JSON.stringify(colleges) !== JSON.stringify(source.colleges)
  )
    throw new Error(
      'Seeded department or college catalogue differs from the approved snapshot.',
    );
  const coordinators = (
    await client.query(
      'SELECT id, name, email FROM "Coordinator" ORDER BY name, id',
    )
  ).rows;
  const assignments = (
    await client.query(
      'SELECT "eventId", "coordinatorId" FROM "EventCoordinator" ORDER BY "eventId", "coordinatorId"',
    )
  ).rows;
  const studentCoordinators = (
    await client.query(`SELECT "eventId", name, "phoneRaw", "phoneNormalized", "contactStatus", "displayOrder"
      FROM "EventStudentCoordinator" ORDER BY "eventId", "displayOrder", name`)
  ).rows;
  const settings = (
    await client.query(`SELECT id, "festivalName", edition, "startsOn", "endsOn", timezone, venue,
      "registrationOpensAt", "registrationClosesAt", "globalRegistrationOpen", "heroAsset", "logoAsset",
      "upiId", "paymentInstructions", "qrStorageKey", "contactEmail", "contactPhone"
      FROM "PortalSettings" WHERE id='main'`)
  ).rows[0];
  if (
    JSON.stringify(coordinators) !== JSON.stringify(source.coordinators) ||
    JSON.stringify(assignments) !==
      JSON.stringify(source.eventCoordinatorAssignments) ||
    JSON.stringify(studentCoordinators) !==
      JSON.stringify(source.studentCoordinators) ||
    JSON.stringify(settings) !== JSON.stringify(source.settings)
  ) {
    throw new Error(
      'Seeded coordinators, assignments, student coordinators, or portal settings differ from the approved snapshot.',
    );
  }
  const barcodeRows = (
    await client.query('SELECT barcode FROM "CollegeStudent" ORDER BY barcode')
  ).rows.map((row) => row.barcode);
  const barcodeCount = barcodeRows.length;
  if (
    barcodeCount !== 4761 ||
    JSON.stringify(barcodeRows) !== JSON.stringify(privatePackage.barcodes)
  )
    throw new Error(
      `Expected the exact 4,761-record authorized barcode dataset, found ${barcodeCount} rows.`,
    );

  const transactionTables = [
    'StudentRoster',
    'Registration',
    'PaymentProof',
    'PaymentReview',
    'DiscountedRegistration',
    'Session',
    'AuditLog',
    'OutboxEmail',
    'EmailDeliveryAttempt',
    'SuppressedEmail',
    'EmailProviderHealth',
    'EmailWebhookEvent',
    'EventScheduleChange',
  ];
  const transactionCounts = {};
  for (const table of transactionTables)
    transactionCounts[table] = Number(
      (await client.query(`SELECT count(*)::int AS count FROM "${table}"`))
        .rows[0].count,
    );
  const nonempty = Object.entries(transactionCounts).filter(
    ([, count]) => count !== 0,
  );
  if (nonempty.length)
    throw new Error(
      `Fresh database contains transactional or operational rows: ${JSON.stringify(nonempty)}`,
    );
  const administrators = (
    await client.query(
      `SELECT id, "fullName", email, "passwordHash", role, disabled FROM "User" WHERE role='ADMIN' ORDER BY email, id`,
    )
  ).rows;
  const administratorCount = administrators.length;
  if (
    JSON.stringify(administrators) !==
    JSON.stringify(
      privatePackage.administrators.map(
        ({ id, fullName, email, passwordHash, role, disabled }) => ({
          id,
          fullName,
          email: email.toLowerCase(),
          passwordHash,
          role,
          disabled,
        }),
      ),
    )
  )
    throw new Error(
      'Provisioned administrator does not match the authorized protected package.',
    );

  const initializationRerun = runSeed();
  if (
    Number(
      (await client.query('SELECT count(*)::int AS count FROM "Event"')).rows[0]
        .count,
    ) !== source.events.length
  ) {
    throw new Error('Idempotent seed rerun changed the fresh event count.');
  }

  const assetNames = [
    ...new Set(
      [
        ...source.events.map((event) => event.artworkKey),
        source.settings.heroAsset,
        source.settings.logoAsset,
        source.settings.qrStorageKey,
        '/assets/mangalmay-favicon.webp',
        '/assets/wordmark.webp',
        '/assets/phonepe.webp',
      ].filter(
        (value) => typeof value === 'string' && value.startsWith('/assets/'),
      ),
    ),
  ].map((value) =>
    value.endsWith('.png') && !value.endsWith('phonepe-qr.png')
      ? value.replace(/\.png$/, '.webp')
      : value,
  );
  for (const path of assetNames) {
    const fsPath = resolve(root, 'apps/web/public', `.${path}`);
    await readFile(fsPath);
  }

  let editPersistedAfterRerun = null;
  let deletedEventNotRestored = null;
  if (process.argv.includes('--mutation-check')) {
    const first = eventRows[0];
    const second = eventRows[1];
    if (!first || !second)
      throw new Error(
        'At least two seeded events are required for non-restoration verification.',
      );
    const changedName = `${first.name} verification edit`;
    await client.query('UPDATE "Event" SET name=$1, venue=$2 WHERE id=$3', [
      changedName,
      `${first.venue} verification edit`,
      first.id,
    ]);
    await client.query('DELETE FROM "Event" WHERE id=$1', [second.id]);
    runSeed();
    const edited = (
      await client.query('SELECT name, venue FROM "Event" WHERE id=$1', [
        first.id,
      ])
    ).rows[0];
    const deleted = await client.query('SELECT 1 FROM "Event" WHERE id=$1', [
      second.id,
    ]);
    if (
      edited?.name !== changedName ||
      edited?.venue !== `${first.venue} verification edit` ||
      deleted.rowCount !== 0
    ) {
      throw new Error(
        'Repeated initialization overwrote an edit or restored a deleted event.',
      );
    }
    const repeatEventCount = Number(
      (await client.query('SELECT count(*)::int AS count FROM "Event"')).rows[0]
        .count,
    );
    if (repeatEventCount !== source.events.length - 1)
      throw new Error(
        'Repeated initialization changed the post-edit event count.',
      );
    editPersistedAfterRerun = true;
    deletedEventNotRestored = second.slug;
  }

  console.log(
    JSON.stringify(
      {
        result: 'passed',
        database: dbName,
        initial: {
          events: source.events.length,
          departments: departments.length,
          colleges: colleges.length,
          barcodes: barcodeCount,
          administrators: administratorCount,
        },
        comparedFields:
          'event identity, category, description, rules, prices, participation, team sizes, dates, timings, venue, artwork and status',
        requiredAssets: assetNames.length,
        transactionCounts,
        initializationRerun,
        editPersistedAfterRerun,
        deletedEventNotRestored,
      },
      null,
      2,
    ),
  );
} finally {
  await client.end();
}
