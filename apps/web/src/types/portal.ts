export type ApplicationStatus = 'pending' | 'approved' | 'rejected';
export type EventCategory = 'technical' | 'cultural' | 'general';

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
  category: EventCategory;
  description: string;
  rules: string[];
  coordinatorIds: string[];
  fee: number;
  date: string;
  startTime: string;
  endTime: string;
  venue: string;
  minTeamSize: number;
  maxTeamSize: number;
  bannerUrl?: string;
  registrationOpen: boolean;
}

export interface StudentDetails {
  fullName: string;
  email: string;
  phone: string;
  teamName?: string;
  teamMembers?: string[];
}

export interface PaymentDetails {
  utr: string;
  screenshot: File | null;
}

export interface Registration {
  reference: string;
  eventId: string;
  student: StudentDetails;
  utr?: string;
  status: ApplicationStatus;
  rejectionReason?: string;
  submittedAt: string;
  /** A transient object URL; never persisted or sent to storage by the mock. */
  proofPreviewUrl?: string;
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
  upiId: string;
  qrImageUrl?: string;
  contactEmail: string;
  contactPhone: string;
}
