import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

const fixtures = vi.hoisted(() => {
  const tx = {
    event: { findFirst: vi.fn() }, portalSettings: { findUnique: vi.fn() },
    college: { findUnique: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), upsert: vi.fn(), count: vi.fn() }, collegeStudent: { count: vi.fn(), findUnique: vi.fn() },
    registration: { create: vi.fn() }, discountedRegistration: { createMany: vi.fn() },
    auditLog: { create: vi.fn() }, outboxEmail: { createMany: vi.fn() }, $queryRaw: vi.fn(),
  };
  return { tx, db: { ...tx, $transaction: vi.fn(async (fn) => fn(tx)) } };
});
vi.mock('./config/database.js', () => ({ getPrisma: () => fixtures.db }));
vi.mock('./config/env.js', () => ({ env: { NODE_ENV: 'test', FRONTEND_URL: 'http://localhost:5173', REGISTRATION_ENABLED: true, MAX_UPLOAD_SIZE: 5242880 } }));
vi.mock('./paymentStorage.js', () => ({ paymentStorage: { persist: vi.fn().mockResolvedValue('private/test') } }));
import { createApp } from './app.js';

const member = { fullName: 'Second Person', email: 'second@example.test', phone: '9999999998', collegeId: 'mangalmay' };
function submit(details: object[], leaderBarcode?: string, otherCollegeName?: string, mode: 'individual' | 'team' = 'team', manipulatedAmount?: string) {
  let call = request(createApp()).post('/api/registrations').field('eventId', 'event').field('fullName', 'First Person').field('email', 'first@example.test').field('phone', '9999999999').field('collegeId', leaderBarcode ? 'mangalmay' : 'college').field('participationMode', mode).field('participantCount', String(mode === 'individual' ? 1 : 1 + details.length)).field('participantDetails', JSON.stringify(details)).field('utr', 'TEST-UTR').attach('paymentScreenshot', Buffer.from('test'), { filename: 'receipt.png', contentType: 'image/png' });
  if (mode === 'team') call = call.field('teamName', 'Team');
  if (leaderBarcode) call = call.field('mangalmayId', leaderBarcode);
  if (otherCollegeName) call = call.field('otherCollegeName', otherCollegeName);
  if (manipulatedAmount) call = call.field('payablePaise', manipulatedAmount);
  return call;
}

beforeEach(() => {
  vi.clearAllMocks();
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
