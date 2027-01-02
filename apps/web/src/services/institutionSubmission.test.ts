import { describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../lib/api', () => ({ apiRequest: api.request, apiBaseUrl: '', hasSession: () => false }));
vi.mock('../features/registrations/resolveCollege', () => ({ resolveCollegeId: async (id: string) => `db-${id}` }));
import { createApiPortalService } from './apiPortalService';

describe('institution submission', () => {
  it('sends both external institution names and valid catalogue IDs', async () => {
    api.request.mockResolvedValue({ reference: 'TEST', eventId: 'event', eventNameSnapshot: 'Event', applicantName: 'Leader', applicantEmail: 'leader@example.test', phone: '9999999999', collegeId: 'db-others', pricingMode: 'individual', status: 'pending', idVerified: false, originalFeePaise: 10000, discountPaise: 0, payablePaise: 10000 });
    await createApiPortalService().submitRegistration('event', { fullName: 'Leader Name', email: 'leader@example.test', phone: '9999999999', collegeId: 'others', otherCollegeName: 'Leader College', participationMode: 'team', participantCount: 2, participantDetails: [{ fullName: 'Member Name', email: 'member@example.test', phone: '9999999998', collegeId: 'others', otherCollegeName: 'Member College' }] }, { utr: '', screenshot: null }, { idempotencyKey: '6ac4167c5fba4d129ff063810a871cbd' });
    const data = api.request.mock.calls[0][1].body as FormData;
    expect(data.get('collegeId')).toBe('db-others');
    expect(data.get('otherCollegeName')).toBe('Leader College');
    expect(JSON.parse(data.get('participantDetails') as string)[0]).toEqual({ fullName: 'Member Name', email: 'member@example.test', phone: '9999999998', collegeId: 'db-others', otherCollegeName: 'Member College' });
    expect(api.request.mock.calls[0][1].headers['Idempotency-Key']).toBe('6ac4167c5fba4d129ff063810a871cbd');
  });

  it('checks a lost submission through the same private attempt key', async () => {
    api.request.mockResolvedValue({ status: 'completed', reference: 'Z25-RECOVERED' });
    const key = '6ac4167c5fba4d129ff063810a871cbd';
    await expect(createApiPortalService().getRegistrationAttemptStatus(key)).resolves.toEqual({ status: 'completed', reference: 'Z25-RECOVERED' });
    expect(api.request).toHaveBeenCalledWith('/api/registrations/attempt-status', expect.objectContaining({
      method: 'POST',
      headers: { 'Idempotency-Key': key },
    }));
  });
});
