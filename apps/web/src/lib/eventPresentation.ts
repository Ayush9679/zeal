import type { Event } from '../types/portal';

export const eventFee = (event: Event) =>
  (/^\d+(?:\.\d{1,2})?$/.test(event.displayPrice?.trim() ?? '') ? `₹${event.displayPrice?.trim()}` : event.displayPrice?.trim()) || (event.fee !== null ? `₹${event.fee}${event.pricingMode === 'team' ? ' per team' : ''}` : 'Fee to be announced');
export const eventDate = (event: Event) => {
  if (!event.date) return 'Date to be announced';
  const date = new Date(`${event.date.slice(0, 10)}T00:00:00+05:30`);
  return Number.isNaN(date.getTime()) ? event.date : new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(date);
};
export const eventTime = (event: Event) =>
  [event.startTime, event.endTime].filter(Boolean).join('–') ||
  'Time to be announced';
export const eventVenue = (event: Event) =>
  event.venue || 'Venue to be announced';
export const eventTeamSize = (event: Event) => {
  const participation = event.participationType || (event.pricingMode === 'team' ? 'group' : 'individual');
  if (participation === 'individual') return 'Individual';
  const minSize = Math.max(2, event.minTeamSize);
  const group = minSize === event.maxTeamSize
    ? `Group of ${minSize}`
    : `Group of ${minSize}–${event.maxTeamSize}`;
  return participation === 'individual_and_group' ? `Individual or ${group.toLowerCase()}` : group;
};
export const coordinatorName = (name: string) => name;
