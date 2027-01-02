import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { UserRole } from './generated/prisma/client.js';
import { createApp } from './app.js';
import { getPrisma } from './config/database.js';
import { acquireDatabaseTestLock } from './databaseTestLock.js';

const db = getPrisma();
const app = createApp();
const suffix = randomBytes(5).toString('hex');
const adminEmail = `event-update-admin-${suffix}@example.test`;
const hodEmail = `event-update-hod-${suffix}@example.test`;
const password = 'event-update-test-password';
let eventId = '';
let adminId = '';
let hodId = '';
let adminAgent: ReturnType<typeof request.agent>;
let hodAgent: ReturnType<typeof request.agent>;
let adminCsrf = '';
let hodCsrf = '';
let originalEvent: {
  eventDate: Date | null;
  startTime: string | null;
  endTime: string | null;
  name: string;
  description: string;
  venue: string;
  scheduleVersion: number;
  published: boolean;
  archived: boolean;
  departmentId: string;
};
let originalRegistrationWindow = {
  registrationOpensAt: '',
  registrationClosesAt: '',
};
let releaseDatabaseTestLock: (() => Promise<void>) | undefined;

beforeAll(async () => {
  releaseDatabaseTestLock = await acquireDatabaseTestLock();
  const event = await db.event.findFirst({ where: { slug: 'coding' } });
  if (!event)
    throw new Error(
      'Isolated regression database must contain the Coding event fixture.',
    );
  eventId = event.id;
  originalEvent = {
    eventDate: event.eventDate,
    startTime: event.startTime,
    endTime: event.endTime,
    name: event.name,
    description: event.description,
    venue: event.venue,
    scheduleVersion: event.scheduleVersion,
    published: event.published,
    archived: event.archived,
    departmentId: event.departmentId,
  };
  const settings = await db.portalSettings.findUnique({
    where: { id: 'main' },
  });
  if (settings)
    originalRegistrationWindow = {
      registrationOpensAt: settings.registrationOpensAt,
      registrationClosesAt: settings.registrationClosesAt,
    };

  const passwordHash = await bcrypt.hash(password, 4);
  const [admin, hod] = await Promise.all([
    db.user.create({
      data: {
        fullName: 'Schedule Test Admin',
        email: adminEmail,
        passwordHash,
        role: UserRole.ADMIN,
      },
    }),
    db.user.create({
      data: {
        fullName: 'Schedule Test HOD',
        email: hodEmail,
        passwordHash,
        role: UserRole.HOD,
      },
    }),
  ]);
  adminId = admin.id;
  hodId = hod.id;
  adminAgent = request.agent(app);
  hodAgent = request.agent(app);
  const [adminLogin, hodLogin] = await Promise.all([
    adminAgent.post('/api/auth/login').send({ email: adminEmail, password }),
    hodAgent.post('/api/auth/login').send({ email: hodEmail, password }),
  ]);
  expect(adminLogin.status).toBe(200);
  expect(hodLogin.status).toBe(200);
  adminCsrf = adminLogin.body.csrfToken;
  hodCsrf = hodLogin.body.csrfToken;
});

async function resetFixture() {
  await db.eventScheduleChange.deleteMany({
    where: { eventId, version: { gt: originalEvent.scheduleVersion } },
  });
  await db.event.update({
    where: { id: eventId },
    data: {
      eventDate: originalEvent.eventDate,
      startTime: originalEvent.startTime,
      endTime: originalEvent.endTime,
      name: originalEvent.name,
      description: originalEvent.description,
      venue: originalEvent.venue,
      scheduleVersion: originalEvent.scheduleVersion,
      published: originalEvent.published,
      archived: originalEvent.archived,
    },
  });
}

afterEach(async () => {
  await resetFixture();
});

afterAll(async () => {
  try {
    if (!adminId || !hodId) return;
    await adminAgent?.post('/api/auth/logout').set('x-csrf-token', adminCsrf);
    await hodAgent?.post('/api/auth/logout').set('x-csrf-token', hodCsrf);
    await db.portalSettings.update({ where: { id: 'main' }, data: originalRegistrationWindow });
    await resetFixture();
    await db.user.deleteMany({ where: { id: { in: [adminId, hodId] } } });
    await db.$disconnect();
  } finally {
    await releaseDatabaseTestLock?.();
  }
});

function patch(body: Record<string, unknown>) {
  return adminAgent
    .patch(`/api/events/${eventId}`)
    .set('x-csrf-token', adminCsrf)
    .send(body);
}

describe('PATCH /api/events/:id scheduling and event validation', () => {
  it('accepts a date-only update without triggering a refinement schema error', async () => {
    const response = await patch({ eventDate: '2027-02-18' });
    expect(response.status).toBe(200);
    expect(new Date(response.body.eventDate).toISOString()).toBe(
      '2027-02-18T00:00:00.000Z',
    );
    expect(response.body.startTime).toBe(originalEvent.startTime);
    expect(response.body.endTime).toBe(originalEvent.endTime);
  });

  it('updates only the start time and preserves omitted schedule fields', async () => {
    const response = await patch({ startTime: '10:30' });
    expect(response.status).toBe(200);
    expect(response.body.startTime).toBe('10:30');
    expect(response.body.eventDate).toEqual(
      originalEvent.eventDate?.toISOString() ?? null,
    );
    expect(response.body.endTime).toBe(originalEvent.endTime);
  });

  it('updates only the end time and preserves omitted schedule fields', async () => {
    const response = await patch({ endTime: '12:30' });
    expect(response.status).toBe(200);
    expect(response.body.endTime).toBe('12:30');
    expect(response.body.eventDate).toEqual(
      originalEvent.eventDate?.toISOString() ?? null,
    );
    expect(response.body.startTime).toBe(originalEvent.startTime);
  });

  it('updates date and both times together', async () => {
    const response = await patch({
      eventDate: '2027-02-19',
      startTime: '10:00',
      endTime: '11:30',
    });
    expect(response.status).toBe(200);
    expect(response.body.eventDate).toBe('2027-02-19T00:00:00.000Z');
    expect(response.body.startTime).toBe('10:00');
    expect(response.body.endTime).toBe('11:30');
  });

  it('updates unrelated event fields without changing its schedule', async () => {
    const response = await patch({
      description: 'Regression fixture description.',
    });
    expect(response.status).toBe(200);
    expect(response.body.description).toBe('Regression fixture description.');
    expect(response.body.eventDate).toEqual(
      originalEvent.eventDate?.toISOString() ?? null,
    );
    expect(response.body.startTime).toBe(originalEvent.startTime);
    expect(response.body.endTime).toBe(originalEvent.endTime);
    expect(response.body.published).toBe(originalEvent.published);
  });

  it('rejects a reversed same-day time range and does not persist it', async () => {
    await db.event.update({
      where: { id: eventId },
      data: {
        eventDate: new Date('2027-02-18T00:00:00.000Z'),
        startTime: '10:00',
        endTime: '12:00',
      },
    });
    const response = await patch({ endTime: '09:59' });
    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(/end time/i);
    const saved = await db.event.findUniqueOrThrow({ where: { id: eventId } });
    expect(saved.startTime).toBe('10:00');
    expect(saved.endTime).toBe('12:00');
  });

  it('preserves date and times when only another permitted field is changed', async () => {
    await db.event.update({
      where: { id: eventId },
      data: {
        eventDate: new Date('2027-02-18T00:00:00.000Z'),
        startTime: '10:00',
        endTime: '12:00',
      },
    });
    const response = await patch({ venue: 'Regression Test Hall' });
    expect(response.status).toBe(200);
    expect(response.body.venue).toBe('Regression Test Hall');
    expect(response.body.eventDate).toBe('2027-02-18T00:00:00.000Z');
    expect(response.body.startTime).toBe('10:00');
    expect(response.body.endTime).toBe('12:00');
  });

  it('rejects unauthenticated, wrong-role, and CSRF-less event updates', async () => {
    expect(
      (
        await request(app)
          .patch(`/api/events/${eventId}`)
          .send({ startTime: '10:30' })
      ).status,
    ).toBe(401);
    expect(
      (
        await hodAgent
          .patch(`/api/events/${eventId}`)
          .set('x-csrf-token', hodCsrf)
          .send({ startTime: '10:30' })
      ).status,
    ).toBe(403);
    expect(
      (
        await adminAgent
          .patch(`/api/events/${eventId}`)
          .send({ startTime: '10:30' })
      ).status,
    ).toBe(403);
  });

  it('returns 404 for a nonexistent event', async () => {
    const response = await adminAgent
      .patch('/api/events/no-such-event')
      .set('x-csrf-token', adminCsrf)
      .send({ eventDate: '2027-02-18' });
    expect(response.status).toBe(404);
  });

  it('serves the updated schedule in the public event catalogue and detail endpoint', async () => {
    const publicEvent = await db.event.create({
      data: {
        slug: `event-update-public-${suffix}`,
        name: 'Schedule Update Public Test',
        festivalName: 'ZEAL 25.0',
        departmentId: originalEvent.departmentId,
        category: 'technical',
        description: 'Public API regression fixture.',
        rules: [],
        venue: 'Test Hall',
        published: true,
      },
    });
    try {
      const update = await adminAgent
        .patch(`/api/events/${publicEvent.id}`)
        .set('x-csrf-token', adminCsrf)
        .send({
          eventDate: '2027-02-18',
          startTime: '09:30',
          endTime: '11:00',
        });
      expect(update.status).toBe(200);
      expect(update.body.published).toBe(true);
      const [catalogue, detail] = await Promise.all([
        request(app).get('/api/events'),
        request(app).get(`/api/events/${publicEvent.slug}`),
      ]);
      expect(catalogue.status).toBe(200);
      expect(detail.status).toBe(200);
      const event = catalogue.body.find(
        (row: { id: string }) => row.id === publicEvent.id,
      );
      expect(event.eventDate).toBe('2027-02-18T00:00:00.000Z');
      expect(event.startTime).toBe('09:30');
      expect(event.endTime).toBe('11:00');
      expect(detail.body.eventDate).toBe(event.eventDate);
      expect(detail.body.startTime).toBe(event.startTime);
      expect(detail.body.endTime).toBe(event.endTime);
    } finally {
      await db.event.delete({ where: { id: publicEvent.id } });
    }
  });
});

describe('PATCH /api/settings registration window timezone validation', () => {
  it('independently updates opening and closing local times and converts to UTC correctly', async () => {
    const open = await adminAgent
      .patch('/api/settings')
      .set('x-csrf-token', adminCsrf)
      .send({ registrationOpensAt: '2027-02-18T09:00' });
    expect(open.status).toBe(200);
    expect(open.body.registrationOpensAt).toBe('2027-02-18T09:00');
    const close = await adminAgent
      .patch('/api/settings')
      .set('x-csrf-token', adminCsrf)
      .send({ registrationClosesAt: '2027-02-18T17:00' });
    expect(close.status).toBe(200);
    expect(close.body.registrationClosesAt).toBe('2027-02-18T17:00');
    const { kolkataDateTime } = await import('./registrationAvailability.js');
    expect(kolkataDateTime(close.body.registrationOpensAt)?.toISOString()).toBe(
      '2027-02-18T03:30:00.000Z',
    );
    expect(
      kolkataDateTime(close.body.registrationClosesAt)?.toISOString(),
    ).toBe('2027-02-18T11:30:00.000Z');
  });

  it('rejects closing before opening without changing the saved registration window', async () => {
    await adminAgent
      .patch('/api/settings')
      .set('x-csrf-token', adminCsrf)
      .send({
        registrationOpensAt: '2027-02-18T09:00',
        registrationClosesAt: '2027-02-18T17:00',
      });
    const response = await adminAgent
      .patch('/api/settings')
      .set('x-csrf-token', adminCsrf)
      .send({ registrationClosesAt: '2027-02-18T08:59' });
    expect(response.status).toBe(400);
    expect(response.body.error).toMatch(/after the opening/i);
    const saved = await db.portalSettings.findUniqueOrThrow({
      where: { id: 'main' },
    });
    expect(saved.registrationOpensAt).toBe('2027-02-18T09:00');
    expect(saved.registrationClosesAt).toBe('2027-02-18T17:00');
  });
});
