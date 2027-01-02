import type {
  Department,
  Event,
  EventCategory,
  PaymentDetails,
  PaymentReview,
  PortalSettings,
  Registration,
  StudentDetails,
} from '../types/portal';

export interface EventFilters {
  search?: string;
  departmentId?: string;
  category?: EventCategory;
}
export interface StudentCoordinatorContact {
  departmentName: string;
  eventName: string;
  uniqueName: string;
  coordinatorName: string;
  phoneNumber: string | null;
  contactStatus: 'verified' | 'pending_verification';
}
export interface EventArtworkChange {
  file?: File;
  remove?: boolean;
}

export interface PortalService {
  listDepartments(): Promise<Department[]>;
  saveDepartment(department: Department): Promise<Department>;
  listEvents(filters?: EventFilters): Promise<Event[]>;
  getEvent(slug: string): Promise<Event | undefined>;
  saveEvent(event: Event, artworkChange?: EventArtworkChange): Promise<Event>;
  deleteEvent(id: string): Promise<void>;
  archiveEvent(id: string): Promise<void>;
  listRegistrations(): Promise<Registration[]>;
  submitRegistration(
    eventId: string,
    student: StudentDetails,
    payment: PaymentDetails,
    options?: { signal?: AbortSignal; idempotencyKey?: string },
  ): Promise<Registration>;
  getRegistrationAttemptStatus(idempotencyKey: string): Promise<{ status: 'completed'; reference: string } | { status: 'not_found' }>;
  getRegistration(reference: string, email?: string): Promise<Registration | undefined>;
  listPaymentReviews(): Promise<PaymentReview[]>;
  reviewPayment(
    reference: string,
    decision: 'approved' | 'rejected',
    reason?: string,
  ): Promise<Registration>;
  getSettings(): Promise<PortalSettings>;
  listStudentCoordinators(): Promise<StudentCoordinatorContact[]>;
  updateSettings(settings: PortalSettings): Promise<PortalSettings>;
}
