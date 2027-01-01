import type { Event } from '../types/portal';
import {
  calculateFee,
  formatPaise,
  isDiscountExcludedEvent,
  type FeeBreakdown as Breakdown,
} from '../features/registrations/pricing';

export function FeeBreakdown({
  event,
  verified,
  snapshot,
  participantCount,
  verifiedCount,
}: {
  event?: Event;
  verified?: boolean;
  snapshot?: Breakdown & { pricingMode?: Event['pricingMode']; verifiedParticipantCount?: number | null; participantCount?: number | null };
  participantCount?: number;
  verifiedCount?: number;
}) {
  const fee = snapshot ?? (event ? calculateFee(event, verifiedCount ?? !!verified, participantCount) : null);
  if (!fee) return <p>Fee to be announced</p>;
  const discountExcluded = !!event && isDiscountExcludedEvent(event);
  const totalParticipants = participantCount ?? snapshot?.participantCount ?? undefined;
  const verifiedParticipants = verifiedCount ?? snapshot?.verifiedParticipantCount ?? undefined;
  return (
    <>
    <dl className="fee-breakdown">
      {event?.fee !== null && event?.fee !== undefined && <><dt>{event.pricingMode === 'team' ? 'Fixed team fee' : 'Fee per student'}</dt><dd>{formatPaise(Math.round(event.fee * 100))}</dd>{event.pricingMode !== 'team' && participantCount && participantCount > 1 ? <><dt>Participants</dt><dd>{participantCount}</dd></> : null}</>}
      {snapshot?.pricingMode && snapshot.originalFeePaise !== null && (snapshot.pricingMode === 'team' || totalParticipants) && <><dt>{snapshot.pricingMode === 'team' ? 'Fixed team fee' : 'Fee per student'}</dt><dd>{formatPaise(snapshot.pricingMode === 'team' ? snapshot.originalFeePaise : snapshot.originalFeePaise / totalParticipants!)}</dd></>}
      {totalParticipants !== undefined && <><dt>Total participants</dt><dd>{totalParticipants}</dd></>}
      {!discountExcluded && verifiedParticipants !== undefined && <><dt>Verified Mangalmay participants</dt><dd>{verifiedParticipants}</dd></>}
      <dt>Original registration amount</dt>
      <dd>{formatPaise(fee.originalFeePaise)}</dd>
      {!discountExcluded && <><dt>College discount</dt><dd>{fee.discountPaise === null ? 'Fee to be announced' : `−${formatPaise(fee.discountPaise)}`}</dd></>}
      <dt>Payable amount</dt>
      <dd>{formatPaise(fee.payablePaise)}</dd>
    </dl>
    {discountExcluded && <p className="fee-policy-note">This event has a fixed registration fee of ₹50 for all participants. College discounts are not applicable.</p>}
    </>
  );
}
