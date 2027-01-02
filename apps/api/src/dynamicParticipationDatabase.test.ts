import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from './app.js';
import { getPrisma } from './config/database.js';
import { acquireDatabaseTestLock } from './databaseTestLock.js';

const db = getPrisma();
const suffix = randomBytes(6).toString('hex');
const references: string[] = [];
const eventIds: string[] = [];
const app = createApp();
let releaseDatabaseTestLock: (() => Promise<void>) | undefined;
let originalRegistrationWindow: { globalRegistrationOpen: boolean; registrationOpensAt: string; registrationClosesAt: string } | null = null;
let collegeId = '';
let departmentId = '';

async function createEvent(participationType: 'individual' | 'group' | 'individual_and_group') {
  const event = await db.event.create({ data: {
    slug: `participation-test-${participationType}-${suffix}`,
    name: `Participation ${participationType} ${suffix}`,
    festivalName: 'Isolated API Fixture', departmentId, category: 'general', description: '', rules: [],
    feePaise: 0, pricingMode: 'individual', participationType,
    minTeamSize: participationType === 'individual' ? 1 : 2,
    maxTeamSize: participationType === 'individual' ? 1 : 3,
    venue: 'Isolated test', registrationOpen: true, published: true,
  } });
  eventIds.push(event.id);
  return event;
}

async function submit(eventId: string, options: { mode?: 'individual' | 'team'; count?: number; participants?: unknown[]; teamName?: string; manipulatedAmount?: string } = {}) {
  let call = request(app).post('/api/registrations').set('Idempotency-Key', randomBytes(16).toString('hex'))
    .field('eventId', eventId)
    .field('fullName', `Leader ${suffix}`)
    .field('email', `leader-${suffix}-${references.length}@example.test`)
    .field('phone', '9999999999')
    .field('collegeId', collegeId)
    .field('participationMode', options.mode ?? 'individual')
    .field('participantCount', String(options.count ?? 1))
    .field('participantDetails', JSON.stringify(options.participants ?? []));
  if (options.teamName) call = call.field('teamName', options.teamName);
  if (options.manipulatedAmount !== undefined) call = call.field('payablePaise', options.manipulatedAmount);
  const result = await call;
  if (result.status === 201 && typeof result.body.reference === 'string') references.push(result.body.reference);
  return result;
}

describe('dynamic participation API (isolated database fixture)', () => {
  beforeAll(async () => {
    releaseDatabaseTestLock = await acquireDatabaseTestLock();
    const settings = await db.portalSettings.findUnique({ where: { id: 'main' }, select: { globalRegistrationOpen: true, registrationOpensAt: true, registrationClosesAt: true } });
    if (settings) originalRegistrationWindow = settings;
    await db.portalSettings.upsert({ where: { id: 'main' }, create: { id: 'main', globalRegistrationOpen: true, registrationOpensAt: '', registrationClosesAt: '' }, update: { globalRegistrationOpen: true, registrationOpensAt: '', registrationClosesAt: '' } });
    const [department, college] = await Promise.all([db.department.findFirst(), db.college.findFirst()]);
    if (!department || !college) throw new Error('Isolated test database must be seeded before this suite.');
    departmentId = department.id;
    collegeId = college.id;
  });

  afterAll(async () => {
    if (references.length) {
      const rows = await db.registration.findMany({ where: { reference: { in: references } }, select: { id: true } });
      const ids = rows.map((row) => row.id);
      if (ids.length) await db.outboxEmail.deleteMany({ where: { registrationId: { in: ids } } });
      await db.registration.deleteMany({ where: { reference: { in: references } } });
    }
    if (eventIds.length) await db.event.deleteMany({ where: { id: { in: eventIds } } });
    if (originalRegistrationWindow) await db.portalSettings.update({ where: { id: 'main' }, data: originalRegistrationWindow });
    await db.$disconnect();
    await releaseDatabaseTestLock?.();
  });

  it('accepts exactly one participant for Individual and rejects group mode there', async () => {
    const individual = await createEvent('individual');
    const accepted = await submit(individual.id);
    expect(accepted.status).toBe(201);
    expect(accepted.body.participantCount).toBe(1);
    expect(accepted.body.participationMode).toBe('individual');
    expect((await submit(individual.id, { mode: 'team', count: 2, participants: [{ fullName: 'Member Two', email: 'member@example.test', phone: '9999999998', collegeId }], teamName: 'Team One' })).status).toBe(400);
    expect((await submit(individual.id, { count: 2 })).status).toBe(400);
  });

  it('enforces Group minimum and maximum, requires all member fields, and stores one team registration', async () => {
    const group = await createEvent('group');
    const member = { fullName: 'Member Two', email: `member-${suffix}@example.test`, phone: '9999999998', collegeId };
    expect((await submit(group.id, { mode: 'team', count: 1, teamName: 'Small Team' })).status).toBe(400);
    expect((await submit(group.id, { mode: 'team', count: 4, teamName: 'Large Team' })).status).toBe(400);
    expect((await submit(group.id, { mode: 'team', count: 2, teamName: 'Missing Details' })).status).toBe(400);
    expect((await submit(group.id, { mode: 'team', count: 2, participants: [{ ...member, fullName: '' }], teamName: 'Invalid Details' })).status).toBe(400);
    const accepted = await submit(group.id, { mode: 'team', count: 3, participants: [member, { ...member, fullName: 'Member Three', email: `member-three-${suffix}@example.test` }], teamName: 'Valid Team' });
    expect(accepted.status).toBe(201);
    expect(accepted.body.participantCount).toBe(3);
    expect(accepted.body.teamName).toBe('Valid Team');
    expect(accepted.body.participantDetails).toHaveLength(2);
  });

  it('supports both permitted modes for Individual + Group and rejects client amount fields', async () => {
    const mixed = await createEvent('individual_and_group');
    const individual = await submit(mixed.id);
    expect(individual.status).toBe(201);
    const group = await submit(mixed.id, { mode: 'team', count: 2, teamName: 'Mixed Team', participants: [{ fullName: 'Mixed Member', email: `mixed-${suffix}@example.test`, phone: '9999999997', collegeId }] });
    expect(group.status).toBe(201);
    expect(group.body.participationMode).toBe('team');
    expect((await submit(mixed.id, { manipulatedAmount: '1' })).status).toBe(400);
  });
});
