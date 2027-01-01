import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { getPrisma } from '../src/config/database.js';

const apply = process.argv.includes('--apply');
const backupArg = process.argv.find((arg) => arg.startsWith('--backup='))?.slice('--backup='.length);
const databaseUrl = new URL(process.env.DATABASE_URL ?? '');
const databaseName = databaseUrl.pathname.slice(1).split('/')[0];
if (!['localhost', '127.0.0.1'].includes(databaseUrl.hostname) || databaseName !== 'zeal_dev') {
  throw new Error('ZEAL 25 configuration is limited to the identified local zeal_dev database.');
}

const db = getPrisma();
try {
  const identity = await db.$queryRaw<Array<{ database: string }>>`SELECT current_database() AS database`;
  if (identity[0]?.database !== 'zeal_dev') throw new Error('Connected database identity does not match local zeal_dev.');
  const events = await db.event.findMany({
    where: { archived: false, cancelled: false },
    select: { id: true, slug: true, name: true, published: true, registrationOpen: true, eventDate: true, startTime: true, endTime: true, venue: true, scheduleVersion: true, department: { select: { name: true } } },
    orderBy: [{ department: { name: 'asc' } }, { name: 'asc' }],
  });
  const excludedCount = await db.event.count({ where: { OR: [{ archived: true }, { cancelled: true }] } });
  const settings = await db.portalSettings.findUnique({ where: { id: 'main' }, select: { festivalName: true, edition: true, startsOn: true, endsOn: true, timezone: true, registrationOpensAt: true, registrationClosesAt: true, globalRegistrationOpen: true } });
  const countsBefore = {
    events: await db.event.count(),
    registrations: await db.registration.count(),
    paymentProofs: await db.paymentProof.count(),
    paymentReviews: await db.paymentReview.count(),
    discountedRegistrations: await db.discountedRegistration.count(),
  };
  const schedulesForConfirmation = events.filter((event) => event.eventDate !== null);
  console.log(JSON.stringify({ mode: apply ? 'apply' : 'preview', database: databaseName, excludedUntouchedEvents: excludedCount, settingsBefore: settings, countsBefore, eventsRequiringScheduleConfirmation: events.map(({ id, slug, name, department, eventDate, startTime, endTime, venue }) => ({ id, slug, name, department: department.name, previousEventDate: eventDate?.toISOString().slice(0, 10) ?? null, startTime, endTime, venue })), eventDatesClearedAsUnapproved: schedulesForConfirmation.length }, null, 2));
  if (!apply) process.exitCode = 0;
  else {
    if (!backupArg) throw new Error('Applying configuration requires --backup=<verified pg_dump file>.');
    const backup = resolve(backupArg);
    if (!existsSync(backup)) throw new Error(`Verified backup not found: ${backup}`);
    const check = spawnSync('C:/Program Files/PostgreSQL/17/bin/pg_restore.exe', ['--list', backup], { encoding: 'utf8' });
    if (check.status !== 0 || !check.stdout.includes('TABLE DATA')) throw new Error(`Backup verification failed: ${check.stderr}`);
    if (excludedCount > 0) throw new Error('Archived or cancelled events exist; review them before applying this broad current-event update.');
    const countsAfter = await db.$transaction(async (tx) => {
      await tx.portalSettings.update({ where: { id: 'main' }, data: {
        festivalName: 'ZEAL', edition: '25.0', startsOn: '2027-02-18', endsOn: '2027-02-19', timezone: 'Asia/Kolkata',
        globalRegistrationOpen: true, registrationOpensAt: '', registrationClosesAt: '',
      } });
      await tx.event.updateMany({ where: { archived: false, cancelled: false }, data: {
        published: true, registrationOpen: true,
      } });
      for (const event of schedulesForConfirmation) {
        const nextVersion = event.scheduleVersion + 1;
        const previous = { eventDate: event.eventDate?.toISOString() ?? null, startTime: event.startTime, endTime: event.endTime, venue: event.venue };
        const current = { eventDate: null, startTime: event.startTime, endTime: event.endTime, venue: event.venue };
        await tx.eventScheduleChange.create({ data: { eventId: event.id, version: nextVersion, changeType: 'rescheduled', previous, current, note: 'Festival date revision; event-wise schedule requires confirmation.' } });
        await tx.event.update({ where: { id: event.id }, data: { eventDate: null, scheduleVersion: nextVersion } });
      }
      return {
        events: await tx.event.count(),
        publishedEvents: await tx.event.count({ where: { published: true, archived: false, cancelled: false } }),
        registrationEnabledEvents: await tx.event.count({ where: { registrationOpen: true, archived: false, cancelled: false } }),
        currentEventsRequiringScheduleConfirmation: await tx.event.count({ where: { archived: false, cancelled: false, eventDate: null } }),
        eventsOutsideFestivalDates: await tx.event.count({ where: { archived: false, cancelled: false, eventDate: { not: null, notIn: [new Date('2027-02-18T00:00:00.000Z'), new Date('2027-02-19T00:00:00.000Z')] } } }),
        registrations: await tx.registration.count(),
        paymentProofs: await tx.paymentProof.count(),
        paymentReviews: await tx.paymentReview.count(),
        discountedRegistrations: await tx.discountedRegistration.count(),
      };
    });
    const settingsAfter = await db.portalSettings.findUnique({ where: { id: 'main' }, select: { festivalName: true, edition: true, startsOn: true, endsOn: true, timezone: true, registrationOpensAt: true, registrationClosesAt: true, globalRegistrationOpen: true } });
    console.log(JSON.stringify({ applied: true, backup, settingsAfter, countsAfter }, null, 2));
  }
} finally {
  await db.$disconnect();
}
