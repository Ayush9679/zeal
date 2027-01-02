import { apiRequest, hasSession, apiBaseUrl } from '../lib/api';
import type { Department, Event, PaymentReview, PortalSettings, Registration } from '../types/portal';
import type { EventFilters, PortalService, StudentCoordinatorContact } from './portalService';
import { resolveCollegeId } from '../features/registrations/resolveCollege';

type ApiEvent = Event & { eventRegistrationOpen?: boolean; feePaise?: number | null; displayPrice?: string | null; eventDate?: string | null; artworkKey?: string | null; department?: { id: string; name: string }; coordinators?: { coordinator: { name: string } }[] };
const mapEvent = (event: ApiEvent): Event => ({ ...event, eventRegistrationOpen: event.eventRegistrationOpen ?? event.registrationOpen, participationType: event.participationType || (event.pricingMode === 'team' ? 'group' : 'individual'), departmentName: event.department?.name?.trim() || undefined, fee: event.feePaise == null ? null : event.feePaise / 100, displayPrice: event.displayPrice || undefined, date: event.eventDate?.slice(0,10) ?? '', startTime: event.startTime ?? '', endTime: event.endTime ?? '', coordinatorIds: event.coordinators?.map(c => c.coordinator.name) ?? [], bannerUrl: event.artworkKey ?? undefined, rules: Array.isArray(event.rules) ? event.rules as string[] : [] });
export function paymentAmountFromDisplay(value: string): number | null {
  const text = value.trim();
  if (!text) return null;
  if (/^(free|registration included)$/i.test(text)) return 0;
  const match = text.match(/(\d+(?:\.\d{1,2})?)/);
  return match ? Math.round(Number(match[1]) * 100) : null;
}
type ApiRegistration = Registration & { applicantName: string; applicantEmail: string; phone: string; collegeId: string; college?: { name: string }; teamName?: string | null; teamMembers?: unknown; participantDetails?: unknown; participantCount?: number | null; participationMode?: 'individual' | 'team' | null; eventNameSnapshot: string; paymentProof?: { id: string; review?: { decision?: 'approved' | 'rejected' | null } | null } | null };
const mapRegistration = (r: ApiRegistration): Registration => { const teamMembers = Array.isArray(r.teamMembers) ? r.teamMembers.filter((member): member is string => typeof member === 'string') : undefined; const participationMode = r.participationMode ?? r.pricingMode; const participantCount = r.participantCount ?? (participationMode === 'team' ? 1 + (teamMembers?.length ?? 0) : 1); const storedParticipants = Array.isArray(r.participantDetails) ? r.participantDetails as Registration['student']['participantDetails'] : undefined; return { ...r, eventName: r.eventNameSnapshot, participationMode, participantCount, student: { fullName: r.applicantName, email: r.applicantEmail, phone: r.phone, collegeId: r.collegeId, collegeName: r.college?.name ?? r.student?.collegeName, otherCollegeName: r.college?.name === 'Others' ? r.student?.otherCollegeName : undefined, teamName: r.teamName || undefined, teamMembers, participationMode, participantCount, participantDetails: storedParticipants?.map(member => ({ ...member, collegeName: typeof member.collegeId === 'string' ? member.collegeId : undefined })) }, proofId: r.paymentProof?.id, proofPreviewUrl: r.paymentProof ? `${apiBaseUrl}/api/payment-proofs/${r.paymentProof.id}` : undefined, paymentStatus: r.paymentProof?.review?.decision ?? (r.paymentProof ? 'pending' : r.payablePaise === 0 ? 'not required' : 'no proof') }; };

export function createApiPortalService(): PortalService {
  return {
    async listDepartments() { return apiRequest<Department[]>(hasSession() ? '/api/admin/departments' : '/api/departments'); },
    async saveDepartment(department) { return apiRequest<Department>(department.id ? `/api/departments/${department.id}` : '/api/departments', { method: department.id ? 'PATCH' : 'POST', body: JSON.stringify(department) }); },
    async listEvents(filters: EventFilters = {}) { const params = new URLSearchParams(); if (filters.search) params.set('search', filters.search); if (filters.departmentId) params.set('departmentId', filters.departmentId); if (filters.category) params.set('category', filters.category); const rows = await apiRequest<ApiEvent[]>(`${hasSession() ? '/api/admin/events' : '/api/events'}?${params}`); return rows.map(mapEvent); },
    async getEvent(slug) { try { return mapEvent(await apiRequest<ApiEvent>(`/api/events/${slug}`)); } catch { return undefined; } },
    async saveEvent(event, artworkChange) {
      let artworkKey = event.bannerUrl ?? null;
      let uploadedArtworkKey: string | undefined;
      if (artworkChange?.remove) artworkKey = null;
      else if (artworkChange?.file) {
        const form = new FormData();
        form.append('banner', artworkChange.file);
        const uploaded = await apiRequest<{ artworkKey: string }>('/api/admin/event-banners', { method: 'POST', body: form });
        artworkKey = uploaded.artworkKey;
        uploadedArtworkKey = uploaded.artworkKey;
      }
      const feePaise = event.fee == null ? null : Math.round(event.fee * 100);
      try {
        const row = await apiRequest<ApiEvent>(event.id ? `/api/events/${event.id}` : '/api/events', { method: event.id ? 'PATCH' : 'POST', body: JSON.stringify({ ...event, artworkKey, displayPrice: event.displayPrice?.trim() || null, feePaise, eventDate: event.date || null }) });
        return mapEvent(row);
      } catch (error) {
        if (uploadedArtworkKey) {
          const filename = uploadedArtworkKey.split('/').at(-1);
          if (filename) await apiRequest(`/api/admin/event-banners/${encodeURIComponent(filename)}`, { method: 'DELETE' }).catch(() => undefined);
        }
        throw error;
      }
    },
    async deleteEvent(id) { await apiRequest(`/api/events/${id}`, { method: 'DELETE' }); },
    async archiveEvent(id) { await apiRequest(`/api/events/${id}/archive`, { method: 'POST', body: '{}' }); },
    async listRegistrations() { return (await apiRequest<ApiRegistration[]>('/api/registrations')).map(mapRegistration); },
    async submitRegistration(eventId, student, payment, options) { if (!options?.idempotencyKey) throw new Error('A registration attempt key is required.'); const data = new FormData(); data.append('eventId', eventId); data.append('fullName', student.fullName); data.append('email', student.email); data.append('phone', student.phone); data.append('collegeId', await resolveCollegeId(student.collegeId)); if (student.collegeId === 'others' && student.otherCollegeName) data.append('otherCollegeName', student.otherCollegeName); data.append('participationMode', student.participationMode || 'individual'); data.append('participantCount', String(student.participantCount || 1)); data.append('participantDetails', JSON.stringify(await Promise.all((student.participantDetails || []).map(async (member) => ({ fullName: member.fullName, email: member.email, phone: member.phone, collegeId: await resolveCollegeId(member.collegeId), ...(member.collegeId === 'others' && member.otherCollegeName ? { otherCollegeName: member.otherCollegeName } : {}), ...(member.collegeStudent && member.mangalmayId ? { mangalmayId: member.mangalmayId } : {}) }))))); if (student.mangalmayId && student.collegeStudent) data.append('mangalmayId', student.mangalmayId); if (student.teamName) data.append('teamName', student.teamName); if (payment.utr) data.append('utr', payment.utr); if (payment.screenshot) data.append('paymentScreenshot', payment.screenshot); const row = await apiRequest<ApiRegistration>('/api/registrations', { method: 'POST', body: data, headers: { ...(options?.idempotencyKey ? { 'Idempotency-Key': options.idempotencyKey } : {}) }, signal: options?.signal }); return mapRegistration(row); },
    async getRegistrationAttemptStatus(idempotencyKey) { return apiRequest<{ status: 'completed'; reference: string } | { status: 'not_found' }>('/api/registrations/attempt-status', { method: 'POST', headers: { 'Idempotency-Key': idempotencyKey }, body: '{}' }); },
    async getRegistration(reference, email) { if (!email) return undefined; const row = await apiRequest<{reference:string;eventId:string;eventNameSnapshot:string;applicantName:string;applicantEmail:string;collegeId:string;college:{name:string};participantDetails?:unknown;status:Registration['status'];rejectionReason?:string;submittedAt:string;payablePaise:number|null;originalFeePaise:number|null;discountPaise:number|null;pricingMode:Registration['pricingMode'];participationMode?:Registration['participationMode'];participantCount?:number;teamName?:string|null;idVerified:boolean;paymentStatus:string}>(`/api/registrations/${encodeURIComponent(reference)}?email=${encodeURIComponent(email)}`); return { reference: row.reference, eventId: row.eventId, eventName: row.eventNameSnapshot, student: { fullName: row.applicantName, email: row.applicantEmail, phone: '', collegeId: row.collegeId, collegeName: row.college.name, participantDetails: Array.isArray(row.participantDetails) ? row.participantDetails as Registration['student']['participantDetails'] : undefined, participationMode: row.participationMode, participantCount: row.participantCount, teamName: row.teamName ?? undefined }, participationMode: row.participationMode, participantCount: row.participantCount, status: row.status, rejectionReason: row.rejectionReason, submittedAt: row.submittedAt, payablePaise: row.payablePaise, originalFeePaise: row.originalFeePaise, discountPaise: row.discountPaise, pricingMode: row.pricingMode, idVerified: row.idVerified, paymentStatus: row.paymentStatus }; },
    async listPaymentReviews() { return apiRequest<PaymentReview[]>('/api/payment-reviews'); },
    async reviewPayment(reference, decision) { return apiRequest<Registration>(`/api/payment-reviews/${reference}/decision`, { method: 'POST', body: JSON.stringify({ decision }) }); },
    async getSettings() { const data = await apiRequest<PortalSettings & { qrStorageKey?: string | null }>('/api/settings/public'); return { ...data, qrImageUrl: data.qrStorageKey ?? undefined }; },
    async listStudentCoordinators() { return apiRequest<StudentCoordinatorContact[]>('/api/public/student-coordinators'); },
    async updateSettings(settings) { return apiRequest<PortalSettings>('/api/settings', { method: 'PATCH', body: JSON.stringify(settings) }); },
  };
}
