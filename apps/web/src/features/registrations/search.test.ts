import { describe, expect, it } from 'vitest';
import type { Event, Registration } from '../../types/portal';
import { searchRegistrations } from './search';

const event: Event = { id: 'event-1', slug: 'robo-race', name: 'Robo Race', festivalName: 'ZEAL', departmentId: 'dept', category: 'technical', description: '', rules: [], coordinatorIds: [], fee: 100, pricingMode: 'individual', published: true, date: '', startTime: '', endTime: '', venue: '', minTeamSize: 1, maxTeamSize: 1, registrationOpen: true };
const rows: Registration[] = [{ reference: 'Z20-ABC', eventId: event.id, eventName: event.name, student: { fullName: 'Asha Sharma', email: 'asha@example.test', phone: '9876543210', collegeId: 'college-1' }, idVerified: false, originalFeePaise: 10000, discountPaise: 0, payablePaise: 10000, pricingMode: 'individual', utr: 'UPI9XYZ', status: 'pending', submittedAt: '2026-12-25', paymentStatus: 'pending' }];

describe('registration search', () => {
  it.each([' asha ', 'ASHA@EXAMPLE.TEST', 'upi9', 'Z20-AB', '98765', 'robo', 'sample college', 'pending'])('finds partial, case-insensitive matches for %s', (query) => {
    expect(searchRegistrations(rows, [event], () => 'Sample College', query)).toHaveLength(1);
  });
  it('returns no rows for an unmatched query', () => {
    expect(searchRegistrations(rows, [event], () => 'Sample College', 'missing')).toEqual([]);
  });
});
