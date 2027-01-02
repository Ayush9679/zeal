import type {
  Event,
  Department,
  Coordinator,
  PaymentReview,
  PortalSettings,
  Registration,
} from '../types/portal';
import type { EventFilters, PortalService } from './portalService';
import { mockStudentIdVerifier } from '../features/registrations/verification';
import { calculateFee } from '../features/registrations/pricing';

/** Fictional, in-memory prototype data. No student details or image bytes enter localStorage. */
export const mockDepartments: Department[] = [
  { id: 'btech', name: 'B.Tech', coordinator: 'Demo Coordinator' },
  { id: 'bca', name: 'BCA', coordinator: 'Demo Coordinator' },
  { id: 'mba', name: 'MBA', coordinator: 'Demo Coordinator' },
  { id: 'bba-bcom', name: 'BBA & B.Com', coordinator: 'Demo Coordinator' },
  { id: 'ba-bed', name: 'B.A.B.Ed', coordinator: 'Demo Coordinator' },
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
  festivalName: name,
  departmentId,
  category,
  description: `A ZEAL 25.0 ${category} event. Full details will follow the approved catalogue.`,
  rules: ['Official event rules will be published before registration opens.'],
  coordinatorIds: ['c1'],
  fee,
  pricingMode: 'individual',
  published: true,
  date: '',
  startTime: '',
  endTime: '',
  venue: 'Mangalmay Campus',
  minTeamSize: 1,
  maxTeamSize: 4,
  registrationOpen: true,
});

export const mockEvents: Event[] = [
  {
    ...event(
      'turbo-ai-challenge',
      'Turbo AI Challenge',
      'btech',
      'technical',
      200,
    ),
    festivalName: 'AI Velocity',
    bannerUrl: '/assets/turbo-ai.png',
  },
  {
    ...event('inno-quest', 'INNO Quest', 'btech', 'general', 200),
    festivalName: 'IdeaSprint',
    bannerUrl: '/assets/inno-quest.png',
  },
  {
    ...event('robo-race', 'Robo Race', 'btech', 'technical', 250),
    festivalName: 'SpeedBot Rally',
    bannerUrl: '/assets/robo-race.png',
  },
  {
    ...event('coding', 'Coding', 'btech', 'technical', 100),
    festivalName: 'CodeCrack Arena',
    bannerUrl: '/assets/coding.png',
  },
  {
    ...event('beat-boxing', 'Beat Boxing', 'btech', 'technical', 100),
    festivalName: 'Vocal Warfare',
    bannerUrl: '/assets/beat-boxing.png',
  },
  {
    ...event('clip-clash', 'Clip Clash - REEL', 'btech', 'technical', 100),
    festivalName: 'TechReel Fest',
    bannerUrl: '/assets/clip-clash.png',
  },
  {
    ...event('quiz-competition', 'Quiz Competition', 'bca', 'technical', 100),
    festivalName: 'TechnoQuiz',
    bannerUrl: '/assets/quiz-competition.png',
  },
  {
    ...event('bca-dance', 'Dance Competition', 'bca', 'technical', 100),
    festivalName: 'Rhythm Riot',
    bannerUrl: '/assets/danceing.png',
  },
  {
    ...event('poster', 'Poster Making (Tech Theme)', 'bca', 'technical', 100),
    festivalName: 'PosterPulse',
    bannerUrl: '/assets/poster-tech.png',
  },
  {
    ...event('rangoli', 'Rangoli Competition', 'bca', 'technical', 100),
    festivalName: 'Color Carnival',
    bannerUrl: '/assets/rangoli.png',
  },
  {
    ...event('pubg', 'PUBG', 'bca', 'technical', 100),
    festivalName: 'PUBG',
    bannerUrl: '/assets/pubg.png',
  },
  {
    ...event('cook', 'Cook Without Fire', 'bca', 'technical', 50),
    festivalName: 'Cook Without Fire',bannerUrl: '/assets/cook.png',
  },
  {
    ...event(
      'paper-peaks',
      'Paper/Balloon Tower making',
      'mba',
      'technical',
      100,
    ),
    festivalName: 'Paper Peaks',
    bannerUrl: '/assets/paper-peaks.png',
  },
  {
    ...event(
      'raga',
      'Singing Competition-(Solo/Duet)',
      'mba',
      'technical',
      100,
    ),
    festivalName: 'The Rising Raga',
    bannerUrl: '/assets/raga.png',
  },
  {
    ...event('deal-quest', 'Sales Pitching Contest', 'mba', 'technical', 100),
    festivalName: 'DealQuest',
    bannerUrl: '/assets/deal-quest.png',
  },
  {
    ...event(
      'business',
      'Business Idea Pitching Contest',
      'mba',
      'technical',
      100,
    ),
    festivalName: 'Zero to One',
    bannerUrl: '/assets/business.png',
  },
  {
    ...event('caselet', 'Caselet Solving Competition', 'mba', 'technical', 100),
    festivalName: 'Case Cracker',
    bannerUrl: '/assets/caselet.png',
  },
  {
    ...event('stand-up', 'Stand-Up Comedy', 'ba-bed', 'cultural', 100),
    festivalName: 'Mike & Madness',
    bannerUrl: '/assets/stand-up.png',
  },
  {
    ...event('nail-art', 'Nail Art Competition', 'ba-bed', 'cultural', 100),
    festivalName: 'Nail Fusion',
    bannerUrl: '/assets/nail-art.png',
  },
  {
    ...event('fashion', 'Fashion Show', 'ba-bed', 'cultural', 100),
    festivalName: 'Grace & Glam',
    bannerUrl: '/assets/fashion.png',
  },
  {
    ...event(
      'face-paint',
      'Face-Painting Competition',
      'ba-bed',
      'technical',
      100,
    ),
    festivalName: 'Brush & Bloom',
    bannerUrl: '/assets/face-paint.png',
  },
  {
    ...event(
      'dance-competition',
      'Dance Competition',
      'ba-bed',
      'cultural',
      150,
    ),
    festivalName: 'Jhankar-a-manch',
    bannerUrl: '/assets/dance.png',
  },
  {
    ...event('corporate-collage', 'Corporate Collage', 'mba', 'general', 150),
    festivalName: 'Bizmosaic',
    bannerUrl: '/assets/corporate.png',
  },
  {
    ...event(
      'ecofashion',
      'Eco-Fashion / Recycled Clothing Show',
      'bba-bcom',
      'general',
      150,
    ),
    festivalName: 'Style War',
    bannerUrl: '/assets/ecofashion.png',
  },
  {
    ...event(
      'ecodebate',
      'Eco-Voice Debate / GreenSpeak Debate',
      'bba-bcom',
      'general',
      150,
    ),
    festivalName: 'Speak up. Make a difference.',
    bannerUrl: '/assets/ecodebate.png',
  },
  {
    ...event('tshirt', 'T-shirt Painting', 'bba-bcom', 'general', 150),
    festivalName: 'Brush & Fabric',
    bannerUrl: '/assets/tshirt.png',
  },
  {
    ...event('admad', 'Ad-Mad Show', 'bba-bcom', 'general', 150),
    festivalName: 'Ad-Mad Show',
    bannerUrl: '/assets/admad.png',
  },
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
    edition: '25.0',
    startsOn: '2027-02-18',
    endsOn: '2027-02-19',
    timezone: 'Asia/Kolkata',
    upiId: '',
    contactEmail: 'zeal@example.test',
    contactPhone: '',
  };

  return {
    async listDepartments() {
      return structuredClone(departments);
    },
    async saveDepartment(value) {
      const index = departments.findIndex((item) => item.id === value.id);
      if (index >= 0) departments[index] = structuredClone(value);
      else departments.push(structuredClone(value));
      return structuredClone(value);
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
    async deleteEvent(id) {
      const index = events.findIndex((item) => item.id === id);
      if (index < 0) throw new Error('Event not found');
      events.splice(index, 1);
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
      if (!selected || !selected.published || !selected.registrationOpen)
        throw new Error('Event is unavailable');
      const idVerified =
        !!student.mangalmayId &&
        (await mockStudentIdVerifier.verify(student.mangalmayId));
      const verifiedCount = Number(idVerified) + (selected.pricingMode === 'team' ? 0 : (student.participantDetails || []).filter(member => member.idVerified).length);
      const fee = calculateFee(selected, verifiedCount, student.participationMode === 'team' ? 1 + (student.participantDetails || []).length : 1);
      if (
        selected.fee !== null &&
        selected.fee > 0 &&
        (!payment.utr.trim() || !payment.screenshot)
      )
        throw new Error('UTR and screenshot are required');
      const registration: Registration = {
        reference: `Z20-${String(registrations.length + 1).padStart(5, '0')}`,
        eventId,
        eventName: selected.name,
        student: structuredClone(student),
        idVerified,
        ...fee,
        pricingMode: selected.pricingMode,
        utr: payment.utr.trim() || undefined,
        status: 'pending',
        submittedAt: new Date().toISOString(),
        proofPreviewUrl: payment.screenshot
          ? URL.createObjectURL(payment.screenshot)
          : undefined,
      };
      registrations.push(registration);
      if (fee.payablePaise !== null && fee.payablePaise > 0)
        reviews.push({
          reference: registration.reference,
          expectedFee: fee.payablePaise / 100,
          status: 'pending',
        });
      return structuredClone(registration);
    },
    async getRegistrationAttemptStatus() {
      return { status: 'not_found' };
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
      if (review.status !== 'pending') throw new Error('Payment review already decided');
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
    async listStudentCoordinators() {
      return [];
    },
    async updateSettings(value) {
      settings = structuredClone(value);
      return structuredClone(settings);
    },
  };
}
