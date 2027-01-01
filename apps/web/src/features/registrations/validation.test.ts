import { describe, expect, it } from 'vitest';
import { paymentDetailsSchema, paymentDetailsSchemaFor, studentDetailsSchema } from './validation';

describe('registration validation', () => {
  it('requires a verified barcode for each Mangalmay participant and a name for other institutions', () => {
    const base = { fullName: 'Leader Name', email: 'leader@example.test', phone: '9999999999', eventId: 'event', collegeId: 'mangalmay-group-of-institutions', collegeStudent: true, idVerified: false, mangalmayId: 'TEST' };
    expect(studentDetailsSchema.safeParse(base).success).toBe(false);
    expect(studentDetailsSchema.safeParse({ ...base, idVerified: true }).success).toBe(true);
    expect(studentDetailsSchema.safeParse({ ...base, collegeId: 'others', collegeStudent: false, otherCollegeName: ' ' }).success).toBe(false);
    expect(studentDetailsSchema.safeParse({ ...base, collegeId: 'others', collegeStudent: false, otherCollegeName: 'Example College' }).success).toBe(true);
    const member = { fullName: 'Team Member', email: 'member@example.test', phone: '9999999998', collegeId: 'mangalmay-group-of-institutions', collegeStudent: true, idVerified: false, mangalmayId: 'TEST' };
    const group = { ...base, idVerified: true, teamName: 'Team', participationMode: 'team', participantCount: 2, participantDetails: [member] };
    expect(studentDetailsSchema.safeParse(group).success).toBe(false);
    expect(studentDetailsSchema.safeParse({ ...group, participantDetails: [{ ...member, idVerified: true }] }).success).toBe(false);
    expect(studentDetailsSchema.safeParse({ ...group, participantDetails: [{ ...member, idVerified: true, mangalmayId: 'OTHER' }] }).success).toBe(true);
  });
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
        collegeId: 'amity-university',
        idVerified: false,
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

  it('does not require payment evidence for a free event', () => {
    expect(paymentDetailsSchemaFor(false).safeParse({ utr: '', screenshot: null }).success).toBe(true);
    expect(paymentDetailsSchemaFor(true).safeParse({ utr: '', screenshot: null }).success).toBe(false);
  });
  it('accepts the configured limit exactly and rejects larger or unsupported uploads', () => {
    const maxBytes = 5 * 1024 * 1024;
    const proof = (size: number, type: string) => new File([new Uint8Array(size)], 'proof', { type });
    const schema = paymentDetailsSchemaFor(true, maxBytes);
    expect(schema.safeParse({ utr: 'TEST-UTR', screenshot: proof(maxBytes, 'image/png') }).success).toBe(true);
    expect(schema.safeParse({ utr: 'TEST-UTR', screenshot: proof(maxBytes + 1, 'image/png') }).success).toBe(false);
    expect(schema.safeParse({ utr: 'TEST-UTR', screenshot: proof(100, 'application/pdf') }).success).toBe(false);
  });
});
