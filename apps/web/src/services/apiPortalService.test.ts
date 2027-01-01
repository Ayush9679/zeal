import { afterEach, describe, expect, it, vi } from 'vitest';
import { paymentAmountFromDisplay, createApiPortalService } from './apiPortalService';
import { setCsrfToken } from '../lib/api';

afterEach(() => {
  setCsrfToken('');
  vi.unstubAllGlobals();
});

describe('display pricing conversion', () => {
  it.each([
    ['₹100', 10000],
    ['₹100 per team', 10000],
    ['Early bird: ₹99', 9900],
    ['Free', 0],
    ['Registration included', 0],
    ['Contact the coordinator', null],
    ['', null],
  ])('converts %s to numeric payable paise %s', (label, expected) => {
    expect(paymentAmountFromDisplay(label)).toBe(expected);
  });
});

describe('authenticated event availability', () => {
  it('keeps the effective public state separate from the raw admin event toggle', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => [{
        id: 'event-1', slug: 'event-1', name: 'Event', festivalName: 'ZEAL', departmentId: 'dept',
        category: 'technical', description: '', rules: [], coordinatorIds: [], feePaise: 1000,
        pricingMode: 'individual', participationType: 'individual', published: true, date: '',
        startTime: '', endTime: '', venue: '', minTeamSize: 1, maxTeamSize: 1,
        registrationOpen: false, eventRegistrationOpen: true,
      }],
    });
    vi.stubGlobal('fetch', fetchMock);
    setCsrfToken('authenticated-test-session');

    const [event] = await createApiPortalService().listEvents();

    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(/\/api\/admin\/events\?$/);
    expect(event?.registrationOpen).toBe(false);
    expect(event?.eventRegistrationOpen).toBe(true);
  });
});
