import { describe, expect, it } from 'vitest';
import { registrationsByEvent } from './overviewCounts.js';

describe('overview registration counts', () => {
  it('counts stored registrations only for scoped events', () => {
    const scopedEvents = [{ id: 'a', name: 'Dance' }, { id: 'b', name: 'Coding' }];
    const registrations = [{ eventId: 'a' }, { eventId: 'a' }, { eventId: 'outside' }];
    expect(registrationsByEvent(scopedEvents, registrations)).toEqual([{ eventId: 'a', eventName: 'Dance', registrations: 2 }]);
  });
});
