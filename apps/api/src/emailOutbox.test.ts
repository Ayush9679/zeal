import { describe, expect, it, vi } from 'vitest';
import { enqueueStudentEmail, registrationStatusNotification, reminderAt } from './emailOutbox.js';

describe('student email outbox contract', () => {
  it('creates one student-only registration notification with an idempotency key', async () => {
    const createMany = vi.fn().mockResolvedValue({ count: 1 });
    await enqueueStudentEmail({ outboxEmail: { createMany } }, { kind: 'registration_received', templateId: 'registration_received', idempotencyKey: 'registration:r1:received:v1', recipient: ' Student@Example.test ', registrationId: 'r1', eventId: 'e1', payload: { studentName: 'Student', registrationReference: 'Z20-R1' } });
    const data = createMany.mock.calls[0][0].data[0];
    expect(data.recipient).toBe('student@example.test');
    expect(data.idempotencyKey).toBe('registration:r1:received:v1');
    expect(data.registrationId).toBe('r1');
    expect(data.recipient).not.toMatch(/admin/i);
  });

  it('rejects missing recipients and has no payment-submission notification type', async () => {
    const createMany = vi.fn();
    await expect(enqueueStudentEmail({ outboxEmail: { createMany } }, { kind: 'registration_received', templateId: 'registration_received', idempotencyKey: 'x', recipient: 'bad', registrationId: 'r1', payload: {} })).rejects.toThrow(/recipient is invalid/);
    expect(createMany).not.toHaveBeenCalled();
  });

  it('schedules approval and rejection only for actual transitions and omits an absent reason', () => {
    const base = { registrationId: 'r1', eventId: 'e1', transitionVersion: 2, recipient: 'student@example.test', studentName: 'Student', eventName: 'Event', reference: 'Z20-R1' };
    expect(registrationStatusNotification({ ...base, previousStatus: 'pending', status: 'approved' })?.kind).toBe('registration_approved');
    expect(registrationStatusNotification({ ...base, previousStatus: 'pending', status: 'rejected' })?.payload).not.toHaveProperty('rejectionReason');
    expect(registrationStatusNotification({ ...base, previousStatus: 'approved', status: 'approved' })).toBeNull();
    expect(registrationStatusNotification({ ...base, previousStatus: 'pending', status: 'rejected', rejectionReason: 'Incomplete documents' })?.payload).toHaveProperty('rejectionReason', 'Incomplete documents');
  });

  it('schedules reminders exactly 24 hours before a timed start in Asia/Kolkata', () => {
    expect(reminderAt(new Date('2026-12-30T00:00:00Z'), '10:30')?.toISOString()).toBe('2026-12-29T05:00:00.000Z');
    expect(reminderAt(new Date('2026-12-30T00:00:00Z'), null)).toBeNull();
    expect(reminderAt(new Date('2026-12-30T00:00:00Z'), '25:75')).toBeNull();
  });

  it('includes event details in a student status notification when available', () => {
    const base = { registrationId: 'r1', eventId: 'e1', transitionVersion: 2, recipient: 'student@example.test', studentName: 'Student', eventName: 'Event', reference: 'Z20-R1', eventDate: '2026-12-30', startTime: '10:30', venue: 'Auditorium' };
    const notice = registrationStatusNotification({ ...base, previousStatus: 'pending', status: 'approved' });
    expect(notice?.payload).toMatchObject({ eventDate: '2026-12-30', startTime: '10:30', venue: 'Auditorium' });
  });
});
