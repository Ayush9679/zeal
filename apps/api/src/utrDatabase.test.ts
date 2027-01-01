import { randomBytes } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { getPrisma } from './config/database.js';

const db = getPrisma();
const createdReferences: string[] = [];

afterAll(async () => {
  if (createdReferences.length) await db.registration.deleteMany({ where: { reference: { in: createdReferences } } });
  await db.$disconnect();
});

describe.skipIf(!process.env.DATABASE_URL)('database UTR uniqueness', () => {
  it('allows a unique UTR, rejects case and whitespace variants, and keeps the first registration readable', async () => {
    const [event, college] = await Promise.all([db.event.findFirst(), db.college.findFirst()]);
    expect(event && college).toBeTruthy();
    if (!event || !college) return;
    const suffix = randomBytes(8).toString('hex').toUpperCase();
    const utr = `ZEALUTR${suffix}`;
    const reference = `Z20-UTR-${suffix}`;
    createdReferences.push(reference);
    const first = await db.registration.create({ data: { reference, eventId: event.id, eventNameSnapshot: event.name, collegeId: college.id, applicantName: 'UTR Constraint Test', applicantEmail: `${suffix.toLowerCase()}@example.test`, phone: '9999999999', pricingMode: event.pricingMode, utr, originalFeePaise: 10000, discountPaise: 0, payablePaise: 10000 } });
    expect((await db.registration.findUnique({ where: { reference: first.reference } }))?.utr).toBe(utr);
    await expect(db.registration.create({ data: { reference: `${reference}-DUP`, eventId: event.id, eventNameSnapshot: event.name, collegeId: college.id, applicantName: 'UTR Constraint Test', applicantEmail: `dup-${suffix.toLowerCase()}@example.test`, phone: '9999999999', pricingMode: event.pricingMode, utr: `  ${utr.toLowerCase()}  ` } })).rejects.toMatchObject({ code: 'P2002' });
  });

  it('allows only one of two concurrent registrations using equivalent UTRs', async () => {
    const [event, college] = await Promise.all([db.event.findFirst(), db.college.findFirst()]);
    expect(event && college).toBeTruthy();
    if (!event || !college) return;
    const suffix = randomBytes(8).toString('hex').toUpperCase();
    const utr = `ZEALRACE${suffix}`;
    const references = [`Z20-RACE-${suffix}-A`, `Z20-RACE-${suffix}-B`];
    createdReferences.push(...references);
    const attempts = await Promise.allSettled(references.map((reference, index) => db.registration.create({ data: { reference, eventId: event.id, eventNameSnapshot: event.name, collegeId: college.id, applicantName: 'UTR Race Test', applicantEmail: `${suffix.toLowerCase()}-${index}@example.test`, phone: '9999999999', pricingMode: event.pricingMode, utr: index ? utr.toLowerCase() : utr } })));
    expect(attempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(1);
    expect(attempts.filter((attempt) => attempt.status === 'rejected')).toHaveLength(1);
    const stored = await db.registration.findMany({ where: { reference: { in: references } }, select: { id: true } });
    expect(stored).toHaveLength(1);
  });

  it('allows free registrations without a UTR or payment proof', async () => {
    const [event, college] = await Promise.all([db.event.findFirst(), db.college.findFirst()]);
    expect(event && college).toBeTruthy();
    if (!event || !college) return;
    const suffix = randomBytes(8).toString('hex').toUpperCase();
    const reference = `Z20-FREE-${suffix}`;
    createdReferences.push(reference);
    const registration = await db.registration.create({ data: { reference, eventId: event.id, eventNameSnapshot: event.name, collegeId: college.id, applicantName: 'Free Event Test', applicantEmail: `${suffix.toLowerCase()}@example.test`, phone: '9999999999', pricingMode: event.pricingMode, utr: null, originalFeePaise: 0, discountPaise: 0, payablePaise: 0 } });
    expect(registration.utr).toBeNull();
    expect(await db.paymentProof.findUnique({ where: { registrationId: registration.id } })).toBeNull();
  });
});
