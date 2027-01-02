import { beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import request from 'supertest';

const fixtures = vi.hoisted(() => {
  const tx = {
    event: { findFirst: vi.fn() }, portalSettings: { findUnique: vi.fn() },
    college: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), upsert: vi.fn(), count: vi.fn() }, collegeStudent: { count: vi.fn(), findUnique: vi.fn() },
    registration: { create: vi.fn(), findUnique: vi.fn().mockResolvedValue(null) }, discountedRegistration: { createMany: vi.fn() },
    auditLog: { create: vi.fn() }, outboxEmail: { createMany: vi.fn() }, $queryRaw: vi.fn(),
  };
  const db = { ...tx, $transaction: vi.fn(async (fn) => fn(tx)), registration: { ...tx.registration, findUnique: vi.fn().mockResolvedValue(null) } };
  const paymentStorage = { persist: vi.fn().mockResolvedValue('private/test'), remove: vi.fn().mockResolvedValue(undefined) };
  return { tx, db, paymentStorage };
});
vi.mock('./config/database.js', () => ({ getPrisma: () => fixtures.db }));
vi.mock('./config/env.js', () => ({ env: { NODE_ENV: 'test', FRONTEND_URL: 'http://localhost:5173', REGISTRATION_ENABLED: true, MAX_UPLOAD_SIZE: 5242880 } }));
vi.mock('./paymentStorage.js', () => ({ paymentStorage: fixtures.paymentStorage }));
import { createApp } from './app.js';

const member = { fullName: 'Second Person', email: 'second@example.test', phone: '9999999998', collegeId: 'mangalmay' };
function submit(details: object[], leaderBarcode?: string, otherCollegeName?: string, mode: 'individual' | 'team' = 'team', manipulatedAmount?: string, idempotencyKey: string | null = randomUUID()) {
  let call = request(createApp()).post('/api/registrations');
  if (idempotencyKey) call = call.set('Idempotency-Key', idempotencyKey);
  call = call.field('eventId', 'event').field('fullName', 'First Person').field('email', 'first@example.test').field('phone', '9999999999').field('collegeId', leaderBarcode ? 'mangalmay' : 'college').field('participationMode', mode).field('participantCount', String(mode === 'individual' ? 1 : 1 + details.length)).field('participantDetails', JSON.stringify(details)).field('utr', 'TEST-UTR').attach('paymentScreenshot', Buffer.from('test'), { filename: 'receipt.png', contentType: 'image/png' });
  if (mode === 'team') call = call.field('teamName', 'Team');
  if (leaderBarcode) call = call.field('mangalmayId', leaderBarcode);
  if (otherCollegeName) call = call.field('otherCollegeName', otherCollegeName);
  if (manipulatedAmount) call = call.field('payablePaise', manipulatedAmount);
  return call;
}

beforeEach(() => {
  vi.clearAllMocks();
  fixtures.db.$transaction.mockImplementation(async (fn) => fn(fixtures.tx));
  fixtures.db.registration.findUnique.mockResolvedValue(null);
  fixtures.paymentStorage.persist.mockResolvedValue('private/test');
  fixtures.paymentStorage.remove.mockResolvedValue(undefined);
  fixtures.tx.registration.findUnique.mockResolvedValue(null);
  fixtures.tx.event.findFirst.mockResolvedValue({ id: 'event', name: 'Cook Without Fire', published: true, registrationOpen: true, participationType: 'group', minTeamSize: 2, maxTeamSize: 4, feePaise: 5000, pricingMode: 'individual' });
  fixtures.tx.portalSettings.findUnique.mockResolvedValue({ globalRegistrationOpen: true, upiId: 'example@upi', qrStorageKey: 'private/qr' });
  fixtures.tx.college.findUnique.mockImplementation(async ({ where }) => ({ id: where.id, name: where.id === 'mangalmay' ? 'Mangalmay Group of Institutions' : 'External' }));
  fixtures.tx.college.findFirst.mockImplementation(async ({ where }) => where.name?.equals === 'Mangalmay Group of Institutions' ? { id: 'mangalmay' } : null);
  fixtures.tx.college.count.mockResolvedValue(1);
  fixtures.tx.college.findMany.mockImplementation(async ({ where }) => where.id.in.map((id: string) => ({ id, name: id === 'mangalmay' ? 'Mangalmay Group of Institutions' : id.startsWith('id-') ? id.slice(3) : 'External' })));
  fixtures.tx.collegeStudent.count.mockImplementation(async ({ where }) => where.barcode.in.filter((barcode: string) => barcode === 'VALID-ONE' || barcode === 'VALID-TWO').length);
  fixtures.tx.collegeStudent.findUnique.mockImplementation(async ({ where }) => where.barcode === 'VALID-ONE' ? { barcode: where.barcode } : null);
  fixtures.tx.$queryRaw.mockResolvedValue([{ exists: false }]);
  fixtures.tx.registration.create.mockImplementation(async ({ data }) => ({ ...data, id: 'registration', submittedAt: new Date() }));
  fixtures.tx.discountedRegistration.createMany.mockResolvedValue({ count: 1 });
  fixtures.tx.auditLog.create.mockResolvedValue({});
  fixtures.tx.outboxEmail.createMany.mockResolvedValue({ count: 1 });
});

describe('authoritative college eligibility and pricing without a database', () => {
  it('returns only eligibility for exact matching barcodes', async () => {
    const app = createApp();
    expect((await request(app).post('/api/student-ids/verify').send({ studentId: 'VALID-ONE' })).body).toEqual({ verified: true });
    expect((await request(app).post('/api/student-ids/verify').send({ studentId: 'FAKE' })).body).toEqual({ verified: false });
  });
  it('prices a mixed team from server data and removes barcode from the stored roster', async () => {
    const response = await submit([{ ...member, mangalmayId: 'VALID-TWO' }]);
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ originalFeePaise: 10000, discountPaise: 2500, payablePaise: 7500, verifiedParticipantCount: 1, participantCount: 2 });
    expect(response.body.participantDetails[0]).not.toHaveProperty('mangalmayId');
    expect(response.body.participantDetails[0]).not.toHaveProperty('course');
    expect(response.body.participantDetails[0]).not.toHaveProperty('branch');
    expect(response.body.participantDetails[0]).not.toHaveProperty('year');
    expect(response.body).not.toHaveProperty('idempotencyKey');
    expect(response.body).not.toHaveProperty('idempotencyRequestHash');
    expect(fixtures.paymentStorage.persist.mock.invocationCallOrder[0]).toBeLessThan(fixtures.db.$transaction.mock.invocationCallOrder[0]);
  });
  it('removes only the duplicate temporary proof after a successful replay', async () => {
    let uploadNumber = 0;
    fixtures.paymentStorage.persist.mockImplementation(async () => `private/test-${++uploadNumber}`);
    const key = randomUUID();
    const first = await submit([{ ...member, mangalmayId: 'VALID-TWO' }], undefined, undefined, 'team', undefined, key);
    const saved = await fixtures.tx.registration.create.mock.results[0]!.value;
    fixtures.tx.registration.findUnique.mockResolvedValue(saved);
    const replay = await submit([{ ...member, mangalmayId: 'VALID-TWO' }], undefined, undefined, 'team', undefined, key);
    expect(first.status).toBe(201);
    expect(replay.status).toBe(200);
    expect(fixtures.paymentStorage.remove).toHaveBeenCalledOnce();
    expect(fixtures.paymentStorage.remove).toHaveBeenCalledWith('private/test-2');
    expect(saved.paymentProof.create.storageKey).toBe('private/test-1');
  });
  it('does not open a database transaction when the R2 upload fails', async () => {
    fixtures.paymentStorage.persist.mockRejectedValueOnce(new Error('R2 unavailable'));
    const response = await submit([{ ...member, mangalmayId: 'VALID-TWO' }]);
    expect(response.status).toBe(500);
    expect(fixtures.db.$transaction).not.toHaveBeenCalled();
    expect(fixtures.tx.registration.create).not.toHaveBeenCalled();
  });
  it('cleans its own temporary proof after a database failure', async () => {
    fixtures.db.$transaction.mockRejectedValueOnce(new Error('isolated database failure'));
    const response = await submit([{ ...member, mangalmayId: 'VALID-TWO' }]);
    expect(response.status).toBe(500);
    expect(fixtures.paymentStorage.remove).toHaveBeenCalledWith('private/test');
    expect(fixtures.tx.registration.create).not.toHaveBeenCalled();
  });
  it('returns the original application for a matching replay and rejects changed payload reuse', async () => {
    const key = randomUUID();
    const first = await submit([{ ...member, mangalmayId: 'VALID-TWO' }], undefined, undefined, 'team', undefined, key);
    expect(first.status).toBe(201);
    const original = await fixtures.tx.registration.create.mock.results[0]!.value;
    fixtures.tx.registration.findUnique.mockResolvedValue(original);
    const replay = await submit([{ ...member, mangalmayId: 'VALID-TWO' }], undefined, undefined, 'team', undefined, key);
    expect(replay.status).toBe(200);
    expect(replay.body.reference).toBe(first.body.reference);
    expect(fixtures.tx.registration.create).toHaveBeenCalledOnce();
    const changed = await submit([{ ...member, fullName: 'Different Person', mangalmayId: 'VALID-TWO' }], undefined, undefined, 'team', undefined, key);
    expect(changed.status).toBe(409);
    expect(fixtures.tx.registration.create).toHaveBeenCalledOnce();
  });
  it('does not deduplicate independent legacy submissions that omit an idempotency key', async () => {
    const first = await submit([{ ...member, mangalmayId: 'VALID-TWO' }], undefined, undefined, 'team', undefined, null);
    const replay = await submit([{ ...member, mangalmayId: 'VALID-TWO' }], undefined, undefined, 'team', undefined, null);
    expect(first.status).toBe(201);
    expect(replay.status).toBe(201);
    expect(replay.body.reference).not.toBe(first.body.reference);
    expect(fixtures.tx.registration.create).toHaveBeenCalledTimes(2);
  });
  it('charges an individual ₹50 event at full price and never creates a barcode claim', async () => {
    fixtures.tx.event.findFirst.mockResolvedValue({ id: 'event', name: 'Individual fixture', published: true, registrationOpen: true, participationType: 'individual', minTeamSize: 1, maxTeamSize: 1, feePaise: 5000, pricingMode: 'individual' });
    const withoutBarcode = await submit([], undefined, undefined, 'individual');
    expect(withoutBarcode.status).toBe(201);
    expect(withoutBarcode.body).toMatchObject({ originalFeePaise: 5000, discountPaise: 0, payablePaise: 5000, verifiedParticipantCount: 0, idVerified: false });
    expect(fixtures.tx.discountedRegistration.createMany).not.toHaveBeenCalled();
    const discountedAmount = await submit([], 'VALID-ONE', undefined, 'individual', '2500');
    expect(discountedAmount.status).toBe(400);
    const withValidBarcode = await submit([], 'VALID-ONE', undefined, 'individual');
    expect(withValidBarcode.status).toBe(201);
    expect(withValidBarcode.body).toMatchObject({ originalFeePaise: 5000, discountPaise: 0, payablePaise: 5000, verifiedParticipantCount: 0, idVerified: false });
    expect(fixtures.tx.discountedRegistration.createMany).not.toHaveBeenCalled();
  });
  it('rejects fake and repeated barcodes before saving', async () => {
    expect((await submit([{ ...member, mangalmayId: 'FAKE' }])).status).toBe(400);
    expect((await submit([{ ...member, mangalmayId: 'VALID-ONE' }], 'VALID-ONE')).status).toBe(400);
    expect(fixtures.tx.registration.create).not.toHaveBeenCalled();
  });
  it('rejects a valid barcode submitted for an external college', async () => {
    expect((await submit([{ ...member, collegeId: 'college', mangalmayId: 'VALID-TWO' }])).status).toBe(400);
  });
  it('does not grant a barcode discount through an Others institution name', async () => {
    fixtures.tx.college.findUnique.mockResolvedValue({ id: 'college', name: 'Others' });
    fixtures.tx.college.findFirst.mockImplementation(async ({ where }) => where.name?.equals === 'Mangalmay Group of Institutions' ? { id: 'mangalmay' } : null);
    expect((await submit([{ ...member, collegeId: 'college', mangalmayId: 'VALID-TWO' }], undefined, 'Mangalmay Group of Institutions')).status).toBe(400);
  });
  it('rejects an event-level unique constraint conflict', async () => {
    fixtures.tx.discountedRegistration.createMany.mockRejectedValue({ code: 'P2002' });
    const response = await submit([member], 'VALID-ONE');
    expect(response.status).toBe(409);
    expect(response.body.error).toMatch(/already received a discount/);
  });
  it('persists other institution names using college records for leader and member', async () => {
    fixtures.tx.college.findUnique.mockResolvedValue({ id: 'college', name: 'Others' });
    fixtures.tx.college.findFirst.mockResolvedValue(null);
    fixtures.tx.college.upsert.mockImplementation(async ({ create }) => ({ id: `id-${create.name}` }));
    const response = await submit([{ ...member, otherCollegeName: 'Member College' }], undefined, 'Leader College');
    expect(response.status).toBe(201);
    expect(response.body.collegeId).toBe('id-Leader College');
    expect(response.body.participantDetails[0]).toMatchObject({ collegeId: 'id-Member College', otherCollegeName: 'Member College' });
    expect(response.body.payablePaise).toBe(10000);
  });
});
