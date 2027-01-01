import type { Event, Registration } from '../../types/portal';

export function searchRegistrations(
  registrations: Registration[],
  events: Event[],
  collegeName: (collegeId: string) => string,
  search: string,
): Registration[] {
  const query = search.trim().toLocaleLowerCase();
  if (!query) return registrations;
  return registrations.filter((registration) => {
    const eventName = registration.eventName || events.find((event) => event.id === registration.eventId)?.name || '';
    return [
      registration.student.fullName,
      registration.reference,
      registration.student.email,
      registration.student.phone,
      eventName,
      registration.student.otherCollegeName || collegeName(registration.student.collegeId),
      registration.utr,
      registration.status,
      registration.paymentStatus,
    ].some((value) => value?.toLocaleLowerCase().includes(query));
  });
}
