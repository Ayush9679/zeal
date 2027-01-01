import { describe, expect, it } from 'vitest';
import { paymentStatusLabel } from './paymentStatus';

describe('payment status labels', () => {
  it('distinguishes a submitted claim from administrator verification', () => {
    expect(paymentStatusLabel('pending')).toBe('Payment submitted — awaiting administrator verification');
    expect(paymentStatusLabel('approved')).toBe('Payment verified by an administrator');
    expect(paymentStatusLabel('rejected')).toBe('Payment not verified — contact the ZEAL team');
  });

  it('labels free and unsubmitted registrations clearly', () => {
    expect(paymentStatusLabel('not required')).toBe('Payment not required');
    expect(paymentStatusLabel('no proof')).toBe('Payment details not submitted');
    expect(paymentStatusLabel()).toBe('Unavailable');
  });
});
