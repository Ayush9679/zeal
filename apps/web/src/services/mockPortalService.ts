import type {
  Event,
  Department,
  Coordinator,
  PaymentReview,
  PortalSettings,
  Registration,
} from '../types/portal';
import type { EventFilters, PortalService } from './portalService';

/** Fictional, in-memory prototype data. No student details or image bytes enter localStorage. */
export const mockDepartments: Department[] = [
  {
    id: 'computer-science',
    name: 'Computer Science',
    coordinator: 'Dr. Mira Rao',
  },
  { id: 'engineering', name: 'Engineering', coordinator: 'Prof. A. Sen' },
  { id: 'cultural', name: 'Cultural Committee', coordinator: 'Prof. N. Shah' },
];

export const mockCoordinators: Coordinator[] = [
  { id: 'c1', name: 'Prof. A. Sen', email: 'coordinator@example.test' },
  { id: 'c2', name: 'Dr. Mira Rao', email: 'events@example.test' },
  { id: 'c3', name: 'Prof. N. Shah', email: 'culture@example.test' },
];

const event = (
  id: string,
  name: string,
  departmentId: string,
  category: Event['category'],
  fee: number,
): Event => ({
  id,
  slug: id,
  name,
  festivalName: 'ZEAL 20.0',
  departmentId,
  category,
  description: `A ZEAL 20.0 ${category} event. Full details will follow the approved catalogue.`,
  rules: ['Official event rules will be published before registration opens.'],
  coordinatorIds: [
    departmentId === 'cultural'
      ? 'c3'
      : departmentId === 'engineering'
        ? 'c1'
        : 'c2',
  ],
  fee,
  date: '',
  startTime: '',
  endTime: '',
  venue: 'To be announced',
  minTeamSize: 1,
  maxTeamSize: 4,
  registrationOpen: true,
});

export const mockEvents: Event[] = [
  event(
    'turbo-ai-challenge',
    'Turbo AI Challenge',
    'computer-science',
    'technical',
    200,
  ),
  event('inno-quest', 'INNO Quest', 'engineering', 'technical', 200),
  event('robo-race', 'Robo Race', 'engineering', 'technical', 250),
  event('coding', 'Coding', 'computer-science', 'technical', 100),
  event(
    'quiz-competition',
    'Quiz Competition',
    'computer-science',
    'general',
    100,
  ),
  event('dance-competition', 'Dance Competition', 'cultural', 'cultural', 150),
];

export function createMockPortalService(): PortalService {
  if (!import.meta.env.DEV && !import.meta.env.TEST)
    throw new Error('Mock service is development-only');

  const events = structuredClone(mockEvents);
  const departments = structuredClone(mockDepartments);
  const registrations: Registration[] = [];
  const reviews: PaymentReview[] = [];
  let settings: PortalSettings = {
    festivalName: 'ZEAL',
    edition: '20.0',
    startsOn: '',
    endsOn: '',
    upiId: '',
    contactEmail: 'zeal@example.test',
    contactPhone: '',
  };

  return {
    async listDepartments() {
      return structuredClone(departments);
    },
    async listEvents(filters: EventFilters = {}) {
      const search = filters.search?.trim().toLocaleLowerCase() ?? '';
      return structuredClone(
        events.filter(
          (item) =>
            (!search ||
              `${item.name} ${item.description}`
                .toLocaleLowerCase()
                .includes(search)) &&
            (!filters.departmentId ||
              item.departmentId === filters.departmentId) &&
            (!filters.category || item.category === filters.category),
        ),
      );
    },
    async getEvent(slug) {
      return structuredClone(events.find((item) => item.slug === slug));
    },
    async saveEvent(value) {
      const index = events.findIndex((item) => item.id === value.id);
      if (index >= 0) events[index] = structuredClone(value);
      else events.push(structuredClone(value));
      return structuredClone(value);
    },
    async archiveEvent(id) {
      const item = events.find((entry) => entry.id === id);
      if (!item) throw new Error('Event not found');
      item.registrationOpen = false;
    },
    async listRegistrations() {
      return structuredClone(registrations);
    },
    async submitRegistration(eventId, student, payment) {
      const selected = events.find((item) => item.id === eventId);
      if (!selected || !selected.registrationOpen)
        throw new Error('Event is unavailable');
      if (selected.fee > 0 && (!payment.utr.trim() || !payment.screenshot))
        throw new Error('UTR and screenshot are required');
      const registration: Registration = {
        reference: `Z20-${String(registrations.length + 1).padStart(5, '0')}`,
        eventId,
        student: structuredClone(student),
        utr: payment.utr.trim() || undefined,
        status: 'pending',
        submittedAt: new Date().toISOString(),
        proofPreviewUrl: payment.screenshot
          ? URL.createObjectURL(payment.screenshot)
          : undefined,
      };
      registrations.push(registration);
      if (selected.fee > 0)
        reviews.push({
          reference: registration.reference,
          expectedFee: selected.fee,
          status: 'pending',
        });
      return structuredClone(registration);
    },
    async getRegistration(reference) {
      return structuredClone(
        registrations.find((item) => item.reference === reference),
      );
    },
    async listPaymentReviews() {
      return structuredClone(reviews);
    },
    async reviewPayment(reference, decision, reason) {
      const registration = registrations.find(
        (item) => item.reference === reference,
      );
      const review = reviews.find((item) => item.reference === reference);
      if (!registration || !review) throw new Error('Payment review not found');
      if (decision === 'rejected' && !reason?.trim())
        throw new Error('A rejection reason is required');
      registration.status = decision;
      registration.rejectionReason =
        decision === 'rejected' ? reason?.trim() : undefined;
      review.status = decision;
      review.rejectionReason = registration.rejectionReason;
      review.reviewedAt = new Date().toISOString();
      return structuredClone(registration);
    },
    async getSettings() {
      return structuredClone(settings);
    },
    async updateSettings(value) {
      settings = structuredClone(value);
      return structuredClone(settings);
    },
  };
}
