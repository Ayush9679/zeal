import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client.js';
import request from 'supertest';
import { hashIdempotencyKey } from './registrationIdempotency.js';
import { acquireDatabaseTestLock } from './databaseTestLock.js';

const isolatedProofStore = vi.hoisted(() => {
  const objects = new Map<string, Buffer>();
  let sequence = 0;
  return {
    objects,
    persist: vi.fn(async (bytes: Buffer) => { const key = `synthetic-proof-${++sequence}`; objects.set(key, Buffer.from(bytes)); return key; }),
    remove: vi.fn(async (key: string) => { objects.delete(key); }),
  };
});
vi.mock('./paymentStorage.js', () => ({ paymentStorage: isolatedProofStore }));
import { createApp } from './app.js';

const testUrl = process.env.ZEAL_TEST_DATABASE_URL;
const parsedUrl = testUrl ? new URL(testUrl) : undefined;
const isolatedLocalDatabase = !!parsedUrl
  && ['localhost', '127.0.0.1', '::1'].includes(parsedUrl.hostname)
  && (parsedUrl.port === '5433' || parsedUrl.port === '5432')
  && /^\/(?:zeal_test|test_zeal|zeal_isolated_test)(?:_|$)/i.test(parsedUrl.pathname);
const db = isolatedLocalDatabase
  ? new PrismaClient({ adapter: new PrismaPg({ connectionString: testUrl! }) })
  : undefined;
const app = createApp();
const keys: string[] = [];
const barcodes: string[] = [];
let collegeId = '';
let eventId = '';
let freeEventId = '';
let departmentId = '';
let releaseDatabaseTestLock: (() => Promise<void>) | undefined;
let originalPortalSettings: { globalRegistrationOpen: boolean; registrationOpensAt: string; registrationClosesAt: string; upiId: string | null; qrStorageKey: string | null } | null = null;

beforeAll(async () => {
  if (!db) return;
  releaseDatabaseTestLock = await acquireDatabaseTestLock();
  originalPortalSettings = await db.portalSettings.findUnique({ where: { id: 'main' }, select: { globalRegistrationOpen: true, registrationOpensAt: true, registrationClosesAt: true, upiId: true, qrStorageKey: true } });
  const suffix = randomBytes(6).toString('hex');
  const department = await db.department.create({ data: { name: `Idempotency ${suffix}` } });
  departmentId = department.id;
  const college = await db.college.upsert({ where: { name: 'Mangalmay Group of Institutions' }, update: {}, create: { name: 'Mangalmay Group of Institutions' } });
  collegeId = college.id;
  const [paid, free] = await Promise.all([
    db.event.create({ data: { slug: `idem-paid-${suffix}`, name: 'Synthetic paid event', festivalName: 'Synthetic festival', departmentId, category: 'technical', description: 'Synthetic test event', rules: [], feePaise: 10000, pricingMode: 'individual', participationType: 'individual', minTeamSize: 1, maxTeamSize: 1, venue: 'Test venue', published: true } }),
    db.event.create({ data: { slug: `idem-free-${suffix}`, name: 'Synthetic free event', festivalName: 'Synthetic festival', departmentId, category: 'technical', description: 'Synthetic free test event', rules: [], feePaise: 0, pricingMode: 'individual', participationType: 'individual', minTeamSize: 1, maxTeamSize: 1, venue: 'Test venue', published: true } }),
  ]);
  eventId = paid.id;
  freeEventId = free.id;
  await db.portalSettings.upsert({ where: { id: 'main' }, create: { id: 'main', globalRegistrationOpen: true, registrationOpensAt: '', registrationClosesAt: '', upiId: 'synthetic@upi', qrStorageKey: 'synthetic-qr' }, update: { globalRegistrationOpen: true, registrationOpensAt: '', registrationClosesAt: '', upiId: 'synthetic@upi', qrStorageKey: 'synthetic-qr' } });
});

beforeEach(() => {
  isolatedProofStore.objects.clear();
  isolatedProofStore.persist.mockClear();
  isolatedProofStore.remove.mockClear();
});

afterAll(async () => {
  if (db) {
    if (keys.length) await db.registration.deleteMany({ where: { idempotencyKey: { in: keys } } });
    if (barcodes.length) await db.collegeStudent.deleteMany({ where: { barcode: { in: barcodes } } });
    if (eventId) await db.event.deleteMany({ where: { id: { in: [eventId, freeEventId] } } });
    if (departmentId) await db.department.deleteMany({ where: { id: departmentId } });
    if (originalPortalSettings) await db.portalSettings.update({ where: { id: 'main' }, data: originalPortalSettings });
    await db.$disconnect();
  }
  await releaseDatabaseTestLock?.();
});

function submission(key: string, barcode: string, options: { name?: string; event?: string; utr?: string; attachProof?: boolean } = {}) {
  const applicant = options.name ?? `Synthetic ${key.slice(0, 8)}`;
  const image = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
  const call = request(app).post('/api/registrations')
    .set('Idempotency-Key', key)
    .field('eventId', options.event ?? eventId)
    .field('fullName', applicant)
    .field('email', `${key.slice(0, 16)}@example.test`)
    .field('phone', '9999999999')
    .field('collegeId', collegeId)
    .field('participationMode', 'individual')
    .field('participantCount', '1')
    .field('participantDetails', '[]')
    .field('mangalmayId', barcode)
    .field('utr', options.utr ?? `UTR-${key.slice(0, 20)}`);
  if (options.attachProof !== false) call.attach('paymentScreenshot', image, { filename: 'proof.png', contentType: 'image/png' });
  return call;
}

describe.skipIf(!isolatedLocalDatabase)('registration idempotency against isolated local PostgreSQL', () => {
  it('serializes concurrent identical paid requests into one registration, proof and discount claim', async () => {
    const key = randomBytes(32).toString('hex');
    const barcode = `IDEM-${randomBytes(8).toString('hex')}`;
    const barcodeHashKey = hashIdempotencyKey(key);
    keys.push(barcodeHashKey);
    barcodes.push(barcode);
    await db!.collegeStudent.create({ data: { barcode } });
    const responses = await Promise.all([submission(key, barcode), submission(key, barcode)]);
    expect(responses.map((response) => response.status).sort(), JSON.stringify(responses.map((response) => response.body))).toEqual([200, 201]);
    expect(responses[0]!.body.reference).toBe(responses[1]!.body.reference);
    const registration = await db!.registration.findUnique({ where: { idempotencyKey: barcodeHashKey }, include: { paymentProof: true, discountedStudents: true } });
    expect(registration).toBeTruthy();
    expect(registration!.paymentProof).toBeTruthy();
    expect(registration!.discountedStudents).toHaveLength(1);
    expect(await db!.registration.count({ where: { idempotencyKey: barcodeHashKey } })).toBe(1);
    expect(isolatedProofStore.objects.has(registration!.paymentProof!.storageKey)).toBe(true);
    expect(isolatedProofStore.objects.size).toBe(1);
  });

  it('returns conflict for concurrent reuse of one key with different payloads', async () => {
    const key = randomBytes(32).toString('hex');
    const barcode = `IDEM-${randomBytes(8).toString('hex')}`;
    keys.push(hashIdempotencyKey(key));
    barcodes.push(barcode);
    await db!.collegeStudent.create({ data: { barcode } });
    const responses = await Promise.all([
      submission(key, barcode, { name: 'Synthetic First' }),
      submission(key, barcode, { name: 'Synthetic Different' }),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    expect(await db!.registration.count({ where: { idempotencyKey: hashIdempotencyKey(key) } })).toBe(1);
    expect(await db!.paymentProof.count({ where: { registration: { idempotencyKey: hashIdempotencyKey(key) } } })).toBe(1);
    expect(await db!.discountedRegistration.count({ where: { eventId, barcode } })).toBe(1);
    expect(isolatedProofStore.objects.size).toBe(1);
  });

  it('recovers the original reference after a committed response is lost', async () => {
    const key = randomBytes(32).toString('hex');
    const barcode = `IDEM-${randomBytes(8).toString('hex')}`;
    keys.push(hashIdempotencyKey(key));
    barcodes.push(barcode);
    await db!.collegeStudent.create({ data: { barcode } });
    const first = await submission(key, barcode);
    const status = await request(app).post('/api/registrations/attempt-status').set('Idempotency-Key', key).send({});
    const replay = await submission(key, barcode);
    expect(first.status).toBe(201);
    expect(status.body).toEqual({ status: 'completed', reference: first.body.reference });
    expect(replay.status).toBe(200);
    expect(replay.body.reference).toBe(first.body.reference);
    expect(await db!.registration.count({ where: { idempotencyKey: hashIdempotencyKey(key) } })).toBe(1);
    expect(isolatedProofStore.objects.size).toBe(1);
  });

  it('does not treat a not_found upload-in-flight status as permission to duplicate', async () => {
    const key = randomBytes(32).toString('hex');
    const barcode = `IDEM-${randomBytes(8).toString('hex')}`;
    keys.push(hashIdempotencyKey(key));
    barcodes.push(barcode);
    await db!.collegeStudent.create({ data: { barcode } });
    let release!: () => void;
    let started!: () => void;
    const uploadGate = new Promise<void>((resolve) => { release = resolve; });
    const uploadStarted = new Promise<void>((resolve) => { started = resolve; });
    const originalPersist = isolatedProofStore.persist.getMockImplementation()!;
    isolatedProofStore.persist.mockImplementationOnce(async (bytes) => {
      started();
      await uploadGate;
      return originalPersist(bytes);
    });
    const inFlight = submission(key, barcode).then((response) => response);
    await uploadStarted;
    const status = await request(app).post('/api/registrations/attempt-status').set('Idempotency-Key', key).send({});
    expect(status.body).toEqual({ status: 'not_found' });
    release();
    const first = await inFlight;
    const retry = await submission(key, barcode);
    expect([first.status, retry.status].sort()).toEqual([200, 201]);
    expect(first.body.reference).toBe(retry.body.reference);
    expect(await db!.registration.count({ where: { idempotencyKey: hashIdempotencyKey(key) } })).toBe(1);
    expect(await db!.paymentProof.count({ where: { registration: { idempotencyKey: hashIdempotencyKey(key) } } })).toBe(1);
    expect(await db!.discountedRegistration.count({ where: { eventId, barcode } })).toBe(1);
    expect(isolatedProofStore.objects.size).toBe(1);
  }, 15000);

  it('preserves the committed proof and avoids a duplicate upload on a completed replay', async () => {
    const key = randomBytes(32).toString('hex');
    const barcode = `IDEM-${randomBytes(8).toString('hex')}`;
    keys.push(hashIdempotencyKey(key));
    barcodes.push(barcode);
    await db!.collegeStudent.create({ data: { barcode } });
    const first = await submission(key, barcode);
    const saved = await db!.registration.findUniqueOrThrow({ where: { idempotencyKey: hashIdempotencyKey(key) }, include: { paymentProof: true } });
    const replay = await submission(key, barcode);
    expect(replay.status).toBe(200);
    expect(isolatedProofStore.persist).toHaveBeenCalledTimes(1);
    expect(isolatedProofStore.remove).not.toHaveBeenCalled();
    expect(isolatedProofStore.objects.has(saved.paymentProof!.storageKey)).toBe(true);
    expect((await db!.registration.findUniqueOrThrow({ where: { idempotencyKey: hashIdempotencyKey(key) }, include: { paymentProof: true } })).paymentProof!.storageKey).toBe(saved.paymentProof!.storageKey);
    expect(first.body.reference).toBe(replay.body.reference);
  });

  it('removes the uncommitted synthetic proof after a database validation failure', async () => {
    const keyOne = randomBytes(32).toString('hex');
    const keyTwo = randomBytes(32).toString('hex');
    const barcodeOne = `IDEM-${randomBytes(8).toString('hex')}`;
    const barcodeTwo = `IDEM-${randomBytes(8).toString('hex')}`;
    keys.push(hashIdempotencyKey(keyOne), hashIdempotencyKey(keyTwo));
    barcodes.push(barcodeOne, barcodeTwo);
    await db!.collegeStudent.createMany({ data: [{ barcode: barcodeOne }, { barcode: barcodeTwo }] });
    const first = await submission(keyOne, barcodeOne, { utr: `UTR-DUP-${keyOne.slice(0, 8)}` });
    const failed = await submission(keyTwo, barcodeTwo, { utr: `UTR-DUP-${keyOne.slice(0, 8)}` });
    expect(first.status).toBe(201);
    expect(failed.status).toBe(409);
    expect(await db!.registration.count({ where: { idempotencyKey: hashIdempotencyKey(keyTwo) } })).toBe(0);
    expect(isolatedProofStore.objects.size).toBe(1);
  });

  it('replays free registrations without creating a payment proof', async () => {
    const key = randomBytes(32).toString('hex');
    keys.push(hashIdempotencyKey(key));
    const response = await submission(key, '', { event: freeEventId, attachProof: false });
    expect(response.status).toBe(201);
    const replay = await submission(key, '', { event: freeEventId, attachProof: false });
    expect(replay.status).toBe(200);
    expect(replay.body.reference).toBe(response.body.reference);
    expect(await db!.paymentProof.count({ where: { registration: { idempotencyKey: hashIdempotencyKey(key) } } })).toBe(0);
    expect(isolatedProofStore.objects.size).toBe(0);
  });
});
