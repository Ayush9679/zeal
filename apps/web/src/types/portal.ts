export type ApplicationStatus = 'pending' | 'approved' | 'rejected';
export type EventCategory = 'technical' | 'cultural' | 'general';
export type ParticipationType = 'individual' | 'group' | 'individual_and_group';
export type ParticipationMode = 'individual' | 'team';

export interface Coordinator {
  id: string;
  name: string;
  email: string;
}

export interface Department {
  id: string;
  name: string;
  coordinator: string;
}

export interface Event {
  id: string;
  slug: string;
  name: string;
  festivalName: string;
  departmentId: string;
  departmentName?: string;
  category: EventCategory;
  description: string;
  rules: string[];
  coordinatorIds: string[];
  fee: number | null;
  displayPrice?: string;
  pricingMode: 'individual' | 'team';
  participationType?: ParticipationType;
  published: boolean;
  date: string;
  startTime: string;
  endTime: string;
  venue: string;
  minTeamSize: number;
  maxTeamSize: number;
  bannerUrl?: string;
  registrationOpen: boolean;
  /** Event-level setting before global, environment, publication, and schedule gates are applied. */
  eventRegistrationOpen?: boolean;
  cancelled?: boolean;
  scheduleVersion?: number;
  notifyRegistrants?: boolean;
  criticalUpdateNote?: string;
  registrationAvailabilityMessage?: string;
  registrationAvailabilityStatus?: 'open' | 'closed' | 'upcoming';
}

export interface StudentDetails {
  fullName: string;
  email: string;
  phone: string;
  collegeId: string;
  collegeName?: string;
  otherCollegeName?: string;
  mangalmayId?: string;
  collegeStudent?: boolean;
  idVerified?: boolean;
  teamName?: string;
  teamMembers?: string[];
  participationMode?: ParticipationMode;
  participantCount?: number;
  participantDetails?: ParticipantDetails[];
}

export interface ParticipantDetails {
  fullName: string;
  email: string;
  phone: string;
  collegeId: string;
  collegeName?: string;
  otherCollegeName?: string;
  course?: string;
  branch?: string;
  year?: string;
  mangalmayId?: string;
  collegeStudent?: boolean;
  idVerified?: boolean;
}

export interface PaymentDetails {
  utr: string;
  screenshot: File | null;
}

export interface Registration {
  reference: string;
  eventId: string;
  eventName: string;
  student: StudentDetails;
  idVerified: boolean;
  verifiedParticipantCount?: number | null;
  originalFeePaise: number | null;
  discountPaise: number | null;
  payablePaise: number | null;
  pricingMode: Event['pricingMode'];
  participationMode?: ParticipationMode;
  participantCount?: number;
  participantDetails?: ParticipantDetails[];
  utr?: string;
  status: ApplicationStatus;
  rejectionReason?: string;
  submittedAt: string;
  /** Private review endpoint in live mode; transient object URL in the mock. */
  proofPreviewUrl?: string;
  proofId?: string;
  paymentStatus?: string;
}

export interface PaymentReview {
  reference: string;
  expectedFee: number;
  status: ApplicationStatus;
  reviewedAt?: string;
  rejectionReason?: string;
}

export interface PortalSettings {
  festivalName: string;
  edition: string;
  startsOn: string;
  endsOn: string;
  timezone?: string;
  upiId: string;
  paymentInstructions?: string;
  qrImageUrl?: string;
  contactEmail: string;
  contactPhone: string;
  heroAsset?: string;
  logoAsset?: string;
  venue?: string;
  registrationOpensAt?: string;
  registrationClosesAt?: string;
  globalRegistrationOpen?: boolean;
}
