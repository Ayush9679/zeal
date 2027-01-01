import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UserRole } from '../src/generated/prisma/client.js';
import { getPrisma } from '../src/config/database.js';

type AdminPackage = {
  id: string;
  fullName: string;
  email: string;
  passwordHash: string;
  role: 'ADMIN';
  disabled: boolean;
  createdAt: string;
};
type PrivatePackage = { formatVersion: number; administrators: AdminPackage[] };

const root = resolve(fileURLToPath(new URL('../../../', import.meta.url)));
const targetName = process.env.EXPECTED_DATABASE_NAME;
const targetUrl = new URL(process.env.DATABASE_URL ?? '');
if (!targetName && process.env.ZEAL_ALLOW_LOCAL_PRIVATE_IMPORT !== 'true') {
  throw new Error(
    'Set EXPECTED_DATABASE_NAME to the explicitly authorized management database before provisioning the administrator.',
  );
}
if (
  targetName &&
  decodeURIComponent(targetUrl.pathname.slice(1)) !== targetName
) {
  throw new Error(
    'Administrator import refused: DATABASE_URL does not match EXPECTED_DATABASE_NAME.',
  );
}
if (
  !targetName &&
  !(
    targetUrl.hostname === 'localhost' &&
    targetUrl.port === '5433' &&
    decodeURIComponent(targetUrl.pathname.slice(1)) === 'zeal_dev'
  )
) {
  throw new Error(
    'Local administrator import refused: only zeal_dev on localhost port 5433 is allowed.',
  );
}

const file = resolve(
  process.env.ZEAL_PRIVATE_PACKAGE ??
    resolve(root, '.private/handover/authorized-provisioning.json'),
);
const pkg = JSON.parse(await readFile(file, 'utf8')) as PrivatePackage;
if (
  pkg.formatVersion !== 1 ||
  !Array.isArray(pkg.administrators) ||
  !pkg.administrators.length
) {
  throw new Error(
    'Private administrator package is invalid or contains no administrator.',
  );
}
for (const admin of pkg.administrators) {
  if (
    !admin.id ||
    !admin.fullName ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(admin.email) ||
    admin.role !== 'ADMIN' ||
    !/^\$2[aby]\$\d\d\$/.test(admin.passwordHash) ||
    Number.isNaN(Date.parse(admin.createdAt))
  ) {
    throw new Error(
      'Private administrator package failed validation; no account changes were made.',
    );
  }
}

const db = getPrisma();
try {
  const identity = await db.$queryRaw<
    Array<{ database_name: string; server_port: number | null }>
  >`
    SELECT current_database() AS database_name, inet_server_port() AS server_port
  `;
  if (
    identity[0]?.database_name !==
    decodeURIComponent(targetUrl.pathname.slice(1))
  ) {
    throw new Error(
      'Connected database does not match DATABASE_URL; no account was changed.',
    );
  }
  if (targetName && identity[0]?.database_name !== targetName) {
    throw new Error(
      'Connected database does not match EXPECTED_DATABASE_NAME; no account was changed.',
    );
  }
  const result = await db.$transaction(async (tx) => {
    let created = 0;
    let alreadyPresent = 0;
    for (const admin of pkg.administrators) {
      const byId = await tx.user.findUnique({ where: { id: admin.id } });
      const byEmail = await tx.user.findUnique({
        where: { email: admin.email.toLowerCase() },
      });
      if (byId || byEmail) {
        const existing = byId ?? byEmail;
        if (byId && byEmail && byId.id !== byEmail.id)
          throw new Error(
            'Administrator package conflicts with existing accounts.',
          );
        if (
          existing?.id !== admin.id ||
          existing.email !== admin.email.toLowerCase() ||
          existing.passwordHash !== admin.passwordHash ||
          existing.role !== UserRole.ADMIN
        ) {
          throw new Error(
            'An administrator already exists with different identity or password data; no existing account was changed.',
          );
        }
        alreadyPresent += 1;
        continue;
      }
      await tx.user.create({
        data: {
          id: admin.id,
          fullName: admin.fullName,
          email: admin.email.toLowerCase(),
          passwordHash: admin.passwordHash,
          role: UserRole.ADMIN,
          disabled: admin.disabled,
        createdAt: new Date(admin.createdAt),
        },
      });
      created += 1;
    }
    return { created, alreadyPresent };
  });
  console.log(
    `Authorized administrator provisioning complete: ${result.created} created, ${result.alreadyPresent} already present. Password hashes were not displayed.`,
  );
} finally {
  await db.$disconnect();
}
