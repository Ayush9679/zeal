import { describe, expect, it } from 'vitest';
import { findExistingRegistrationAttempt, hashIdempotencyKey, hashRegistrationRequest } from './registrationIdempotency.js';

describe('registration idempotency fingerprints', () => {
  it('stores a one-way key digest instead of the browser bearer key', () => {
    const key = '6ac4167c5fba4d129ff063810a871cbd';
    expect(hashIdempotencyKey(key)).not.toContain(key);
    expect(hashIdempotencyKey(key)).toHaveLength(64);
  });

  it('canonicalizes equivalent object key order and binds the payment proof bytes', () => {
    const left = hashRegistrationRequest({ eventId: 'e1', details: { email: 'a@example.test', name: 'A' } });
    const right = hashRegistrationRequest({ details: { name: 'A', email: 'a@example.test' }, eventId: 'e1' });
    expect(left).toBe(right);
    const proof = Buffer.from('proof bytes');
    expect(hashRegistrationRequest({ eventId: 'e1' }, { buffer: proof, mimetype: 'image/png' })).not.toBe(
      hashRegistrationRequest({ eventId: 'e1' }, { buffer: Buffer.from('different proof'), mimetype: 'image/png' }),
    );
    expect(hashRegistrationRequest({ eventId: 'e1' }, { buffer: proof, mimetype: 'image/png' })).not.toBe(
      hashRegistrationRequest({ eventId: 'e1' }, { buffer: proof, mimetype: 'image/jpeg' }),
    );
  });

  it('checks the existing request only after acquiring the database transaction lock', async () => {
    const order: string[] = [];
    const found = { idempotencyRequestHash: 'same-payload', reference: 'Z25-ORIGINAL' };
    const replay = await findExistingRegistrationAttempt(
      async () => { order.push('lock'); },
      async () => { order.push('lookup'); return found; },
      'same-payload',
    );
    expect(order).toEqual(['lock', 'lookup']);
    expect(replay).toBe(found);
    await expect(findExistingRegistrationAttempt(async () => undefined, async () => found, 'different-payload')).rejects.toMatchObject({ status: 409 });
  });
});
