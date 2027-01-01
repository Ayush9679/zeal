import { describe, expect, it } from 'vitest';
import { colleges } from './colleges';
import { calculateFee, isDiscountExcludedEvent } from './pricing';
import { mockEvents } from '../../services/mockPortalService';

describe('registration catalogues and pricing', () => {
  it('keeps all supplied college names with stable unique IDs', () => {
    expect(colleges).toHaveLength(55);
    expect(colleges[0].name).toBe('Mangalmay Group of Institutions');
    expect(new Set(colleges.map((college) => college.id)).size).toBe(55);
    expect(colleges.at(-1)?.name).toBe('Others');
  });
  it('calculates the event discount in integer paise and preserves unknown fees', () => {
    const event = mockEvents.find((item) => item.id === 'turbo-ai-challenge')!;
    expect(calculateFee(event, true)).toEqual({
      originalFeePaise: 20000,
      discountPaise: 10000,
      payablePaise: 10000,
    });
    expect(calculateFee({ ...event, fee: null }, true)).toEqual({
      originalFeePaise: null,
      discountPaise: null,
      payablePaise: null,
    });
    expect(calculateFee({ ...event, fee: 100.01 }, true)).toEqual({
      originalFeePaise: 10001,
      discountPaise: 5001,
      payablePaise: 5000,
    });
  });
  it('prices each group member independently and preserves fixed-team pricing', () => {
    const event = { ...mockEvents.find(item => item.id === 'cook')!, participationType: 'group' as const, pricingMode: 'individual' as const, fee: 50 };
    for (const [count, verified, expected] of [[1, 0, 5000], [1, 1, 2500], [2, 0, 10000], [2, 2, 5000], [2, 1, 7500], [4, 2, 15000]]) {
      expect(calculateFee(event, verified, count).payablePaise).toBe(expected);
    }
    expect(calculateFee({ ...event, pricingMode: 'team' }, 0, 4).payablePaise).toBe(5000);
  });
  it('excludes only original ₹50 fees on individual events', () => {
    const base = mockEvents.find(item => item.id === 'poster')!;
    const individual50 = { ...base, participationType: 'individual' as const, pricingMode: 'individual' as const, fee: 50 };
    expect(isDiscountExcludedEvent(individual50)).toBe(true);
    expect(calculateFee(individual50, true)).toEqual({ originalFeePaise: 5000, discountPaise: 0, payablePaise: 5000 });
    expect(calculateFee({ ...individual50, fee: 100 }, true).payablePaise).toBe(5000);
    expect(calculateFee({ ...individual50, fee: 150 }, true).payablePaise).toBe(7500);
    expect(calculateFee({ ...individual50, fee: 200 }, true).payablePaise).toBe(10000);
    expect(calculateFee({ ...individual50, participationType: 'group' }, true, 2).payablePaise).toBe(7500);
    expect(calculateFee({ ...individual50, participationType: 'individual_and_group' }, true).payablePaise).toBe(2500);
    expect(calculateFee({ ...individual50, pricingMode: 'team' }, true).payablePaise).toBe(2500);
  });
});
