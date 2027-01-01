import { env } from './config/env.js';

/* Prisma transaction clients expose the same outbox delegate used here. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type OutboxTransaction = { outboxEmail: any };

export type StudentEmail = {
  kind: 'registration_received' | 'registration_approved' | 'registration_rejected' | 'event_reminder' | 'event_rescheduled' | 'event_updated' | 'event_cancelled';
  templateId: string;
  idempotencyKey: string;
  recipient: string;
  registrationId: string;
  eventId?: string;
  scheduleVersion?: number;
  payload: Record<string, unknown>;
  nextAttempt?: Date;
  status?: 'PENDING' | 'SUPPRESSED';
  lastError?: string;
};

export function registrationStatusNotification(input: {
  registrationId: string;
  eventId: string;
  transitionVersion: number;
  previousStatus: string;
  status: 'approved' | 'rejected';
  recipient: string;
  studentName: string;
  eventName: string;
  reference: string;
  eventDate?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  venue?: string | null;
  rejectionReason?: string | null;
}): StudentEmail | null {
  if (input.previousStatus === input.status) return null;
  const kind = input.status === 'approved' ? 'registration_approved' : 'registration_rejected';
  return {
    kind,
    templateId: kind,
    idempotencyKey: `registration:${input.registrationId}:transition:${input.transitionVersion}:${input.status}`,
    recipient: input.recipient,
    registrationId: input.registrationId,
    eventId: input.eventId,
    payload: {
      studentName: input.studentName,
      eventName: input.eventName,
      registrationReference: input.reference,
      status: input.status,
      ...(input.eventDate ? { eventDate: input.eventDate } : {}),
      ...(input.startTime ? { startTime: input.startTime } : {}),
      ...(input.endTime ? { endTime: input.endTime } : {}),
      ...(input.venue ? { venue: input.venue } : {}),
      ...(input.status === 'rejected' && input.rejectionReason ? { rejectionReason: input.rejectionReason } : {}),
    },
  };
}

export async function enqueueStudentEmail(tx: OutboxTransaction, message: StudentEmail) {
  return enqueueStudentEmails(tx, [message]);
}

export async function enqueueStudentEmails(tx: OutboxTransaction, messages: StudentEmail[]) {
  for (const message of messages) if (!message.recipient.includes('@')) throw new Error('Student notification recipient is invalid');
  if (!messages.length) return;
  await tx.outboxEmail.createMany({
    data: messages.map((message) => ({
      kind: message.kind,
      templateId: message.templateId,
      idempotencyKey: message.idempotencyKey,
      recipient: message.recipient.trim().toLowerCase(),
      registrationId: message.registrationId,
      eventId: message.eventId,
      scheduleVersion: message.scheduleVersion,
      payload: { ...message.payload, statusUrl: `${env.FRONTEND_URL}/application-status` },
      nextAttempt: message.nextAttempt ?? new Date(),
      status: message.status ?? 'PENDING',
      maxAttempts: env.EMAIL_MAX_ATTEMPTS,
      maxRedrives: env.EMAIL_MAX_REDRIVES,
      lastError: message.lastError,
    })),
    skipDuplicates: true,
  });
}

export function reminderAt(eventDate: Date | string | null, startTime: string | null): Date | null {
  if (!eventDate || !startTime) return null;
  const date = typeof eventDate === 'string' ? eventDate.slice(0, 10) : eventDate.toISOString().slice(0, 10);
  const start = startTime.match(/^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?$/);
  if (!start) return null;
  const eventStart = new Date(`${date}T${start[1]}:${start[2]}:00+05:30`);
  if (Number.isNaN(eventStart.getTime())) return null;
  return new Date(eventStart.getTime() - 24 * 60 * 60 * 1000);
}

export function schedulePayload(event: { name: string; eventDate: Date | null; startTime: string | null; endTime: string | null; venue: string }) {
  return {
    eventName: event.name,
    eventDate: event.eventDate?.toISOString().slice(0, 10) ?? 'Date to be announced',
    startTime: event.startTime || 'Time to be announced',
    endTime: event.endTime || '',
    venue: event.venue || 'Venue to be announced',
  };
}
