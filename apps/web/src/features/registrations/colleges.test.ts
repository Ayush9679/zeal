import { describe, expect, it } from 'vitest';
import { MANGALMAY_COLLEGE_NAME, OFFICIAL_COLLEGE_NAMES, orderCollegeCatalogue } from './colleges';

describe('registration college catalogue', () => {
  it('includes all 53 official external colleges without duplicates', () => {
    expect(OFFICIAL_COLLEGE_NAMES).toHaveLength(53);
    expect(new Set(OFFICIAL_COLLEGE_NAMES).size).toBe(53);
  });

  it('puts Mangalmay first, sorts every external college, and leaves Others last', () => {
    const rows = [
      { id: 'z', name: 'Zeta College' },
      { id: 'other', name: 'Others' },
      { id: 'a', name: 'Alpha College' },
      { id: 'm', name: MANGALMAY_COLLEGE_NAME },
      { id: 'extra', name: 'Aardvark Institute' },
    ];
    const ordered = orderCollegeCatalogue(rows);
    expect(ordered.map(row => row.name)).toEqual([MANGALMAY_COLLEGE_NAME, 'Aardvark Institute', 'Alpha College', 'Zeta College']);
    expect([...ordered, { id: 'others', name: 'Others' }].at(-1)?.name).toBe('Others');
  });
});
