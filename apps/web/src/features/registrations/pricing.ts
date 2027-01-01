import type { Event } from '../../types/portal';

export interface FeeBreakdown {
  originalFeePaise: number | null;
  discountPaise: number | null;
  payablePaise: number | null;
}

export const formatPaise = (paise: number | null) =>
  paise === null
    ? 'Fee to be announced'
    : `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

export function isDiscountExcludedEvent(event: Event): boolean {
  const participationType = event.participationType || (event.pricingMode === 'team' ? 'group' : 'individual');
  return participationType === 'individual' && event.pricingMode === 'individual' && event.fee !== null && Math.round(event.fee * 100) === 5_000;
}

export function calculateFee(event: Event, verified: boolean | number, participantCount = 1): FeeBreakdown {
  if (event.fee === null)
    return { originalFeePaise: null, discountPaise: null, payablePaise: null };
  const unitFeePaise = Math.round(event.fee * 100);
  const multiplier = event.pricingMode === 'team' ? 1 : participantCount;
  const originalFeePaise = unitFeePaise * multiplier;
  const count = typeof verified === 'boolean' ? Number(verified) : verified;
  const discountPaise = isDiscountExcludedEvent(event)
    ? 0
    : Math.round(unitFeePaise / 2) * (event.pricingMode === 'team' ? Math.min(1, count) : count);
  return {
    originalFeePaise,
    discountPaise,
    payablePaise: originalFeePaise - discountPaise,
  };
}
