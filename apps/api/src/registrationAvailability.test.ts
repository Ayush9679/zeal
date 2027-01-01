import { describe, expect, it } from 'vitest';
import { kolkataDateTime, registrationAvailability, validRegistrationWindow } from './registrationAvailability.js';

describe('registration availability', () => {
  const base = { environmentEnabled: true, globalEnabled: true, eventEnabled: true };

  it('uses Asia/Kolkata times and exact inclusive opening/exclusive closing boundaries', () => {
    const opensAt = '2026-12-28T12:00';
    const closesAt = '2026-12-29T12:00';
    expect(kolkataDateTime(opensAt)?.toISOString()).toBe('2026-12-28T06:30:00.000Z');
    expect(registrationAvailability({ ...base, opensAt, closesAt }, new Date('2026-12-28T06:29:59Z')).status).toBe('upcoming');
    expect(registrationAvailability({ ...base, opensAt, closesAt }, new Date('2026-12-28T06:30:00Z')).open).toBe(true);
    expect(registrationAvailability({ ...base, opensAt, closesAt }, new Date('2026-12-29T06:30:00Z')).status).toBe('closed');
  });

  it('keeps environment, global and individual controls restrictive', () => {
    expect(registrationAvailability({ ...base, environmentEnabled: false }).open).toBe(false);
    expect(registrationAvailability({ ...base, globalEnabled: false }).open).toBe(false);
    expect(registrationAvailability({ ...base, eventEnabled: false }).open).toBe(false);
  });

  it('returns the submission rejection for an event enabled under a globally closed portal', () => {
    expect(registrationAvailability({
      ...base,
      globalEnabled: false,
      opensAt: '2026-12-24T11:00',
      closesAt: '2026-12-31T16:59',
    }, new Date('2027-01-01T18:10:00Z'))).toEqual({
      open: false,
      status: 'closed',
      message: 'Registration is closed for this event.',
    });
  });

  it('rejects invalid dates and reversed windows', () => {
    expect(kolkataDateTime('2026-02-30T10:00')).toBeUndefined();
    expect(validRegistrationWindow('2026-12-30T10:00', '2026-12-30T09:59')).toBe(false);
    expect(validRegistrationWindow('2026-12-30T10:00', '2026-12-30T10:01')).toBe(true);
  });
});
