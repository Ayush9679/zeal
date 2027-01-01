import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPrisma } from '../src/config/database.js';

const root = resolve(fileURLToPath(new URL('../../../', import.meta.url)));
const targetName = process.env.EXPECTED_DATABASE_NAME;
if (!targetName && process.env.ZEAL_ALLOW_LOCAL_PRIVATE_IMPORT !== 'true')
  throw new Error(
    'Set EXPECTED_DATABASE_NAME to the explicitly authorized management database before importing barcodes.',
  );
const targetUrl = new URL(process.env.DATABASE_URL ?? '');
if (
  targetName &&
  decodeURIComponent(targetUrl.pathname.slice(1)) !== targetName
)
  throw new Error(
    'Barcode import refused: DATABASE_URL does not match EXPECTED_DATABASE_NAME.',
  );
if (
  !targetName &&
  !(
    targetUrl.hostname === 'localhost' &&
    targetUrl.port === '5433' &&
    decodeURIComponent(targetUrl.pathname.slice(1)) === 'zeal_dev'
  )
)
  throw new Error(
    'Local barcode import refused: only zeal_dev on localhost port 5433 is allowed.',
  );
const file = resolve(
  process.env.ZEAL_PRIVATE_PACKAGE ??
    resolve(root, '.private/handover/authorized-provisioning.json'),
);
const pkg = JSON.parse(await readFile(file, 'utf8')) as {
  formatVersion: number;
  barcodeCount: number;
  barcodes: string[];
};
const barcodes =
  pkg.barcodes?.map((value) => value.trim()).filter(Boolean) ?? [];
if (
  pkg.formatVersion !== 1 ||
  pkg.barcodeCount !== 4761 ||
  barcodes.length !== 4761 ||
  new Set(barcodes).size !== 4761
) {
  throw new Error(
    'Private barcode package is invalid; expected exactly 4,761 unique official values.',
  );
}

const db = getPrisma();
try {
  const identity = await db.$queryRaw<
    Array<{ database_name: string }>
  >`SELECT current_database() AS database_name`;
  if (
    identity[0]?.database_name !==
    decodeURIComponent(targetUrl.pathname.slice(1))
  )
    throw new Error(
      'Connected database does not match DATABASE_URL; no barcode records were changed.',
    );
  if (targetName && identity[0]?.database_name !== targetName)
    throw new Error(
      'Connected database does not match EXPECTED_DATABASE_NAME; no barcode records were changed.',
    );
  const result = await db.$transaction(async (tx) => {
    const existing = await tx.collegeStudent.findMany({ select: { barcode: true } });
    const authorized = new Set(barcodes);
    if (existing.some(({ barcode }) => !authorized.has(barcode))) {
      throw new Error('Barcode import refused: target contains eligibility records outside the approved handover package.');
    }
    const inserted = await tx.collegeStudent.createMany({
      data: barcodes.map((barcode) => ({ barcode })),
      skipDuplicates: true,
    });
    const total = await tx.collegeStudent.count();
    if (total !== 4761) {
      throw new Error(`Barcode import verification failed: expected 4,761 exact eligible records, found ${total}.`);
    }
    return { inserted: inserted.count, total };
  });
  console.log(
    `Official barcode import complete: ${result.inserted} inserted, ${4761 - result.inserted} already present; total eligible records ${result.total}.`,
  );
} finally {
  await db.$disconnect();
}
