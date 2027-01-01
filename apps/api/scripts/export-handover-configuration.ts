import 'dotenv/config';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';

// Configuration-only allowlist. No registration, payment, auth session, audit,
// email, or historical discount-claim tables are read by this exporter.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const output = resolve(
  process.argv[2] ??
    resolve(root, 'apps/api/prisma/seed-data/festival-config.json'),
);
const configuredUrl = new URL(process.env.DATABASE_URL ?? '');
if (
  !['localhost', '127.0.0.1', '::1'].includes(configuredUrl.hostname) ||
  configuredUrl.port !== '5433' ||
  decodeURIComponent(configuredUrl.pathname.slice(1)) !== 'zeal_dev'
) {
  throw new Error('Approved configuration export is restricted to the confirmed local zeal_dev database on port 5433.');
}
const client = new Client({
  connectionString: process.env.DATABASE_URL,
  application_name: 'zeal-approved-config-export',
});

function stop(message: string): never {
  throw new Error(message);
}

await client.connect();
try {
  await client.query('BEGIN READ ONLY');
  const identity = await client.query<{
    database_name: string;
    read_only: string;
  }>(
    `SELECT current_database() AS database_name, current_setting('transaction_read_only') AS read_only`,
  );
  if (identity.rows[0]?.read_only !== 'on')
    stop('Read-only database transaction was not established.');

  const departments = (
    await client.query(
      `SELECT id, name, coordinator FROM "Department" ORDER BY name, id`,
    )
  ).rows;
  const colleges = (
    await client.query(`SELECT id, name FROM "College" ORDER BY name, id`)
  ).rows;
  const coordinators = (
    await client.query(
      `SELECT id, name, email FROM "Coordinator" ORDER BY name, id`,
    )
  ).rows;
  const eventCoordinatorAssignments = (
    await client.query(
      `SELECT "eventId", "coordinatorId" FROM "EventCoordinator" ORDER BY "eventId", "coordinatorId"`,
    )
  ).rows;
  const studentCoordinators = (
    await client.query(
      `SELECT esc."eventId", esc.name, esc."phoneRaw", esc."phoneNormalized", esc."contactStatus", esc."displayOrder"
       FROM "EventStudentCoordinator" esc JOIN "Event" e ON e.id=esc."eventId"
      WHERE e.archived=false AND e.cancelled=false
      ORDER BY esc."eventId", esc."displayOrder", esc.name`,
    )
  ).rows;
  const allEvents = (
    await client.query(
      `SELECT id, slug, name, "festivalName", "departmentId", category, description, rules,
      "feePaise", "displayPrice", "pricingMode", "participationType", "minTeamSize", "maxTeamSize",
            "eventDate"::text AS "eventDate", "startTime", "endTime", venue, "artworkKey", "registrationOpen", published,
            archived, cancelled
       FROM "Event" ORDER BY slug, id`,
    )
  ).rows;
  const testEventPattern =
    /(?:^|[-_\s])(test|sample|demo|dummy|mock)(?:$|[-_\s])/i;
  const excludedTestEvents = allEvents.filter((event) =>
    testEventPattern.test(`${event.slug} ${event.name}`),
  );
  const events = allEvents.filter(
    (event) =>
      !event.archived &&
      !event.cancelled &&
      !testEventPattern.test(`${event.slug} ${event.name}`),
  );
  const settings =
    (
      await client.query(
        `SELECT id, "festivalName", edition, "startsOn", "endsOn", timezone, venue,
            "registrationOpensAt", "registrationClosesAt", "globalRegistrationOpen",
            "heroAsset", "logoAsset", "upiId", "paymentInstructions", "qrStorageKey", "contactEmail", "contactPhone"
       FROM "PortalSettings" WHERE id='main'`,
      )
    ).rows[0] ?? null;
  const barcodeResult = await client.query<{ barcode: string }>(
    `SELECT barcode FROM "CollegeStudent" ORDER BY barcode`,
  );
  const admins = (
    await client.query(
      `SELECT id, "fullName", email, "passwordHash", role, disabled, "createdAt"
       FROM "User" WHERE role='ADMIN' ORDER BY email, id`,
    )
  ).rows;

  const barcodes = barcodeResult.rows
    .map(({ barcode }) => barcode.trim())
    .filter(Boolean);
  if (barcodes.length !== 4761 || new Set(barcodes).size !== 4761) {
    stop(
      `Official barcode validation failed: expected 4,761 unique records, found ${barcodes.length} rows and ${new Set(barcodes).size} unique values.`,
    );
  }
  if (!settings) stop('The main portal settings record is missing.');
  if (
    events.some(
      (event) =>
        !departments.some((department) => department.id === event.departmentId),
    )
  ) {
    stop(
      'A current event references a department absent from the department catalogue.',
    );
  }
  if (admins.some((admin) => !String(admin.passwordHash).startsWith('$2'))) {
    stop(
      'An administrator hash is not bcrypt compatible; secure provisioning needs manual review.',
    );
  }

  const catalogue = {
    formatVersion: 2,
    festival: {
      name: 'ZEAL',
      edition: '25.0',
      startsOn: '2027-02-18',
      endsOn: '2027-02-19',
      timezone: 'Asia/Kolkata',
    },
    departments,
    colleges,
    coordinators,
    eventCoordinatorAssignments,
    studentCoordinators,
    events,
    settings,
    discountPolicy: {
      eligibleStudentDiscountPercent: 50,
      individualFee50RupeesExcluded: true,
      fixedTeamDiscountPerTeam: true,
    },
  };
  const privatePackage = {
    formatVersion: 1,
    barcodeCount: barcodes.length,
    barcodes,
    administrators: admins,
  };

  // The private package is deliberately kept under the ignored .private tree.
  // It contains student identifiers and credential hashes and must never be
  // copied to a public repository or deployment artifact.
  const privateDirectory = resolve(root, '.private/handover');
  const exportPrivate = process.env.ZEAL_EXPORT_PRIVATE === 'true';
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, `${JSON.stringify(catalogue, null, 2)}\n`, {
    encoding: 'utf8',
  });
  let privatePath: string | null = null;
  if (exportPrivate) {
    await mkdir(privateDirectory, { recursive: true });
    privatePath = resolve(privateDirectory, 'authorized-provisioning.json');
    await writeFile(
      privatePath,
      `${JSON.stringify(privatePackage, null, 2)}\n`,
      {
        encoding: 'utf8',
        mode: 0o600,
      },
    );
  }
  await client.query('ROLLBACK');
  console.log(
    JSON.stringify(
      {
        database: identity.rows[0]?.database_name,
        exported: {
          departments: departments.length,
          colleges: colleges.length,
          coordinators: coordinators.length,
          eventCoordinatorAssignments: eventCoordinatorAssignments.length,
          studentCoordinators: studentCoordinators.length,
          events: events.length,
          testEventsExcluded: excludedTestEvents.length,
          barcodes: barcodes.length,
          administrators: admins.length,
        },
        excludedEvents: excludedTestEvents.map(({ slug, name }) => ({
          slug,
          name,
        })),
        archivedOrCancelledEventsExcluded:
          allEvents.length - events.length - excludedTestEvents.length,
        configurationFile: output,
        privatePackageFile: privatePath,
      },
      null,
      2,
    ),
  );
} catch (error) {
  try {
    await client.query('ROLLBACK');
  } catch {
    /* connection may already be closed */
  }
  throw error;
} finally {
  await client.end();
}
