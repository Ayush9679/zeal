import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';

const { findRegistration } = vi.hoisted(() => ({ findRegistration: vi.fn() }));

vi.mock('./config/database.js', () => ({
  getPrisma: () => ({ registration: { findFirst: findRegistration } }),
}));

import { createApp } from './app.js';

const reference = 'Z20-LOOKUP-TEST';
const email = 'student@example.test';

function registration(status: 'pending' | 'approved' | 'rejected') {
  return {
    reference,
    eventId: 'event-1',
    eventNameSnapshot: 'Demo Event',
    applicantName: 'Demo Student',
    applicantEmail: email,
    status,
    rejectionReason: status === 'rejected' ? 'Payment proof was unclear' : null,
    submittedAt: new Date('2026-12-26T00:00:00.000Z'),
    payablePaise: 10000,
    originalFeePaise: 10000,
    discountPaise: 0,
    pricingMode: 'individual',
    idVerified: false,
    paymentProof: { review: { decision: 'approved' } },
  };
}

async function lookup(ref = reference, address = email) {
  return request(createApp()).get(`/api/registrations/${encodeURIComponent(ref)}`).query({ email: address });
}

afterEach(() => vi.clearAllMocks());

describe('public registration lookup', () => {
  it.each(['pending', 'approved', 'rejected'] as const)(
    'returns a valid %s registration and its independent payment status',
    async (status) => {
      findRegistration.mockResolvedValue(registration(status));

      const response = await lookup();

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ reference, status, paymentStatus: 'approved' });
      expect(findRegistration).toHaveBeenCalledWith(expect.objectContaining({
        where: { reference, applicantEmail: email },
      }));
      expect(findRegistration.mock.calls[0][0].where).not.toHaveProperty('status');
    },
  );

  it('finds the same stable reference before and after admin approval', async () => {
    findRegistration
      .mockResolvedValueOnce(registration('pending'))
      .mockResolvedValueOnce(registration('approved'));

    const before = await lookup();
    const after = await lookup();

    expect(before.body.status).toBe('pending');
    expect(after.body.status).toBe('approved');
    expect(after.body.reference).toBe(before.body.reference);
    expect(findRegistration.mock.calls.map(([args]) => args.where)).toEqual([
      { reference, applicantEmail: email },
      { reference, applicantEmail: email },
    ]);
  });

  it('normalizes email the same way registration creation does', async () => {
    findRegistration.mockResolvedValue(registration('approved'));

    const response = await lookup(reference, '  STUDENT@EXAMPLE.TEST  ');

    expect(response.status).toBe(200);
    expect(findRegistration).toHaveBeenCalledWith(expect.objectContaining({
      where: { reference, applicantEmail: email },
    }));
  });

  it.each([
    ['unknown reference', 'Z20-UNKNOWN', email],
    ['incorrect email', reference, 'other@example.test'],
  ])('keeps %s private with a safe not-found response', async (_case, ref, address) => {
    findRegistration.mockResolvedValue(null);

    const response = await lookup(ref, address);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'Application not found' });
  });

  it('rejects malformed email without querying registration data', async () => {
    const response = await lookup(reference, 'not-an-email');

    expect(response.status).toBe(400);
    expect(findRegistration).not.toHaveBeenCalled();
  });
});
