import { describe, expect, it } from 'vitest';
import { DUPLICATE_UTR_MESSAGE, normalizeUtr } from './utr.js';

describe('UTR normalization', () => {
  it('trims whitespace and compares casing consistently', () => {
    expect(normalizeUtr('  AbC123  ')).toBe('ABC123');
    expect(normalizeUtr('abc123')).toBe(normalizeUtr('  AbC123  '));
  });

  it('keeps missing UTRs absent for free registrations', () => {
    expect(normalizeUtr('   ')).toBeUndefined();
    expect(normalizeUtr(undefined)).toBeUndefined();
  });

  it('returns a safe duplicate message without registration details', () => {
    expect(DUPLICATE_UTR_MESSAGE).toMatch(/already been submitted/i);
    expect(DUPLICATE_UTR_MESSAGE).not.toMatch(/email|phone|student name/i);
  });
});
