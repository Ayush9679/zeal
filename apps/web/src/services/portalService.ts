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

export interface PortalService {
  listDepartments(): Promise<Department[]>;
  listEvents(filters?: EventFilters): Promise<Event[]>;
  getEvent(slug: string): Promise<Event | undefined>;
  saveEvent(event: Event): Promise<Event>;
  archiveEvent(id: string): Promise<void>;
  listRegistrations(): Promise<Registration[]>;
  submitRegistration(
    eventId: string,
    student: StudentDetails,
    payment: PaymentDetails,
  ): Promise<Registration>;
  getRegistration(reference: string): Promise<Registration | undefined>;
  listPaymentReviews(): Promise<PaymentReview[]>;
  reviewPayment(
    reference: string,
    decision: 'approved' | 'rejected',
    reason?: string,
  ): Promise<Registration>;
  getSettings(): Promise<PortalSettings>;
  updateSettings(settings: PortalSettings): Promise<PortalSettings>;
}
