export function registrationsByEvent<T extends { id: string; name: string }>(events: T[], registrations: { eventId: string }[]) {
  const counts = new Map(events.map((event) => [event.id, 0]));
  for (const registration of registrations) {
    if (counts.has(registration.eventId)) counts.set(registration.eventId, counts.get(registration.eventId)! + 1);
  }
  return events.map((event) => ({ eventId: event.id, eventName: event.name, registrations: counts.get(event.id) ?? 0 }))
    .filter((row) => row.registrations > 0).sort((a, b) => b.registrations - a.registrations);
}
