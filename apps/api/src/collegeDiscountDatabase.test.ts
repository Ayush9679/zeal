import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

vi.mock('./paymentStorage.js', () => ({ paymentStorage: { persist: vi.fn().mockResolvedValue('isolated-test-receipt') } }));
import { createApp } from './app.js';
import { getPrisma } from './config/database.js';
import { acquireDatabaseTestLock } from './databaseTestLock.js';

const url = new URL(process.env.DATABASE_URL || 'postgresql://invalid/invalid');
const safeDatabase = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(url.hostname) && url.port === '5433' && /^\/zeal_isolated_test_[a-f0-9]{10}$/.test(url.pathname);
const suffix = randomBytes(5).toString('hex');
const barcode1 = `TEST-${suffix}-ONE`;
const barcode2 = `TEST-${suffix}-TWO`;
const app = createApp();
let departmentId = '';
let collegeId = '';
let mangalmayId = '';
let releaseDatabaseTestLock: (() => Promise<void>) | undefined;
let originalPortalSettings: { globalRegistrationOpen: boolean; registrationOpensAt: string; registrationClosesAt: string; upiId: string | null; qrStorageKey: string | null } | null = null;

async function event(overrides: { participationType?: 'individual' | 'group' | 'individual_and_group'; feePaise?: number } = {}) {
  const db = getPrisma();
  const individual = overrides.participationType === 'individual';
  return db.event.create({ data: { slug: `discount-${randomBytes(8).toString('hex')}`, name: 'Isolated pricing test', festivalName: 'Isolated fixture', departmentId, category: 'general', description: '', rules: [], feePaise: overrides.feePaise ?? 5000, pricingMode: 'individual', participationType: overrides.participationType ?? 'individual_and_group', minTeamSize: individual ? 1 : 2, maxTeamSize: individual ? 1 : 4, venue: 'Fixture', published: true, registrationOpen: true } });
}
async function submit(eventId: string, barcodes: (string | undefined)[], countOverride?: number, amount?: string, selectedCollegeId = mangalmayId) {
  const token = randomBytes(7).toString('hex');
  const participants = barcodes.slice(1).map((barcode, i) => ({ fullName: `Member ${i} ${token}`, email: `member${i}-${token}@example.test`, phone: '9999999998', collegeId: barcode ? mangalmayId : collegeId, ...(barcode ? { mangalmayId: barcode } : {}) }));
  let call = request(app).post('/api/registrations').set('Idempotency-Key', randomBytes(16).toString('hex')).field('eventId', eventId).field('fullName', `Leader ${token}`).field('email', `leader-${token}@example.test`).field('phone', '9999999999').field('collegeId', selectedCollegeId).field('participationMode', barcodes.length === 1 ? 'individual' : 'team').field('participantCount', String(countOverride ?? barcodes.length)).field('participantDetails', JSON.stringify(participants)).field('utr', `UTR-${token}`).attach('paymentScreenshot', Buffer.from('isolated'), { filename: 'receipt.png', contentType: 'image/png' });
  if (barcodes.length > 1) call = call.field('teamName', 'Isolated team');
  if (barcodes[0]) call = call.field('mangalmayId', barcodes[0]);
  if (amount) call = call.field('payablePaise', amount);
  return call;
}

describe.skipIf(!safeDatabase)('college discount API on isolated PostgreSQL', () => {
  beforeAll(async () => {
    releaseDatabaseTestLock = await acquireDatabaseTestLock();
    const db = getPrisma();
    const department = await db.department.create({ data: { name: `Discount Test ${suffix}` } });
    const college = await db.college.create({ data: { name: `Discount Test College ${suffix}` } });
    const mangalmay = await db.college.upsert({ where: { name: 'Mangalmay Group of Institutions' }, update: {}, create: { name: 'Mangalmay Group of Institutions' } });
    departmentId = department.id; collegeId = college.id; mangalmayId = mangalmay.id;
    await db.collegeStudent.createMany({ data: [{ barcode: barcode1 }, { barcode: barcode2 }] });
    originalPortalSettings = await db.portalSettings.findUnique({ where: { id: 'main' }, select: { globalRegistrationOpen: true, registrationOpensAt: true, registrationClosesAt: true, upiId: true, qrStorageKey: true } });
    await db.portalSettings.upsert({ where: { id: 'main' }, update: { globalRegistrationOpen: true, registrationOpensAt: '', registrationClosesAt: '', upiId: 'fixture@upi', qrStorageKey: 'fixture-qr' }, create: { id: 'main', globalRegistrationOpen: true, registrationOpensAt: '', registrationClosesAt: '', upiId: 'fixture@upi', qrStorageKey: 'fixture-qr' } });
  });
  afterAll(async () => {
    const db = getPrisma();
    if (originalPortalSettings) await db.portalSettings.update({ where: { id: 'main' }, data: originalPortalSettings });
    await releaseDatabaseTestLock?.();
  });
  it('returns the six required authoritative price combinations', async () => {
    for (const [barcodes, expected] of [
      [[undefined], 5000], [[barcode1], 2500], [[undefined, undefined], 10000], [[barcode1, barcode2], 5000], [[barcode1, undefined], 7500], [[barcode1, barcode2, undefined, undefined], 15000],
    ] as [(string | undefined)[], number][]) {
      const item = await event();
      const result = await submit(item.id, barcodes);
      expect(result.status, JSON.stringify(result.body)).toBe(201);
      expect(result.body.payablePaise).toBe(expected);
      expect(result.body.participantCount).toBe(barcodes.length);
      const saved = await getPrisma().registration.findUniqueOrThrow({ where: { reference: result.body.reference } });
      expect(saved.payablePaise).toBe(expected);
      expect(saved.status).toBe('pending');
    }
  });
  it('keeps future individual 5000-paise events undiscounted and creates no claim', async () => {
    const item = await event({ participationType: 'individual' });
    const result = await submit(item.id, [barcode1]);
    expect(result.status, JSON.stringify(result.body)).toBe(201);
    expect(result.body).toMatchObject({ originalFeePaise: 5000, discountPaise: 0, payablePaise: 5000, verifiedParticipantCount: 0, idVerified: false });
    expect(await getPrisma().discountedRegistration.count({ where: { eventId: item.id } })).toBe(0);
    expect((await submit(item.id, [barcode2], undefined, '2500')).status).toBe(400);
  });
  it('rejects fake, duplicate, manipulated-count and manipulated-price inputs', async () => {
    const item = await event();
    expect((await submit(item.id, ['FAKE-NONEXISTENT'])).status).toBe(400);
    expect((await submit(item.id, [barcode1, barcode1])).status).toBe(400);
    expect((await submit(item.id, [undefined, undefined], 1)).status).toBe(400);
    expect((await submit(item.id, [undefined], undefined, '1')).status).toBe(400);
  });
  it('rejects a valid barcode when the selected institution is external', async () => {
    const item = await event();
    expect((await submit(item.id, [barcode1], undefined, undefined, collegeId)).status).toBe(400);
  });
  it('allows one discounted registration per event under concurrent submissions', async () => {
    const item = await event();
    const responses = await Promise.all([submit(item.id, [barcode1]), submit(item.id, [barcode1])]);
    expect(responses.map(response => response.status).sort()).toEqual([201, 409]);
    const claims = await getPrisma().discountedRegistration.findMany({ where: { eventId: item.id, barcode: barcode1 } });
    expect(claims).toHaveLength(1);
    expect(await getPrisma().registration.count({ where: { eventId: item.id } })).toBe(1);
    const next = await event();
    expect((await submit(next.id, [barcode1])).status).toBe(201);
  });
});
