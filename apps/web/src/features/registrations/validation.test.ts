import { describe, expect, it } from 'vitest';
import { paymentDetailsSchema, studentDetailsSchema } from './validation';

describe('registration validation', () => {
  it('requires valid student details and event selection', () => {
    expect(
      studentDetailsSchema.safeParse({
        fullName: '',
        email: 'bad',
        phone: '123',
        eventId: '',
      }).success,
    ).toBe(false);
    expect(
      studentDetailsSchema.safeParse({
        fullName: 'Sample Student',
        email: 'sample@example.test',
        phone: '9999999999',
        eventId: 'coding',
      }).success,
    ).toBe(true);
  });

  it('requires a UTR and valid image proof for a paid event', () => {
    expect(
      paymentDetailsSchema.safeParse({ utr: '', screenshot: null }).success,
    ).toBe(false);
    expect(
      paymentDetailsSchema.safeParse({
        utr: 'TEST123',
        screenshot: new File(['x'], 'proof.txt', { type: 'text/plain' }),
      }).success,
    ).toBe(false);
    expect(
      paymentDetailsSchema.safeParse({
        utr: 'TEST123',
        screenshot: new File(['x'], 'proof.png', { type: 'image/png' }),
      }).success,
    ).toBe(true);
  });
});
