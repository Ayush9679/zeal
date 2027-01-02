import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { ArrowRight, CheckCircle2, LoaderCircle, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { service, usePortal } from '../../App';
import {
  paymentDetailsSchemaFor,
  studentDetailsSchema,
  type PaymentDetailsForm,
  type StudentDetailsForm,
} from '../../features/registrations/validation';
import { PublicLayout, departmentName, formatFestivalRange } from '../public/Public';
import type { Registration, StudentDetails } from '../../types/portal';
import { EventArtwork } from '../../components/EventArtwork';
import { assetUrl } from '../../lib/assetUrl';
import { FeeBreakdown } from '../../components/FeeBreakdown';
import {
  collegeName,
  MANGALMAY_COLLEGE_ID,
  MANGALMAY_COLLEGE_NAME,
  normalizeCollegeName,
  orderCollegeCatalogue,
  OTHER_COLLEGE_ID,
} from '../../features/registrations/colleges';
import { loadCollegeCatalogue } from '../../features/registrations/resolveCollege';
import { mockStudentIdVerifier } from '../../features/registrations/verification';
import { ApiRequestError, apiRequest } from '../../lib/api';
import { paymentStatusLabel } from '../../features/registrations/paymentStatus';
import { isDiscountExcludedEvent } from '../../features/registrations/pricing';

import {
  eventDate,
  eventFee,
  eventTime,
  eventVenue,
} from '../../lib/eventPresentation';

function InstitutionFields({ collegeId, otherName, barcode, verified, error, barcodeError, fixedTeamMember, discountsEnabled = true, onInstitutionChange, onOtherNameChange, onBarcodeChange }: {
  collegeId: string; otherName: string; barcode: string; verified: boolean; error?: string; barcodeError?: string; fixedTeamMember?: boolean;
  discountsEnabled?: boolean;
  onInstitutionChange: (value: string, mangalmay: boolean) => void; onOtherNameChange: (value: string) => void; onBarcodeChange: (value: string, verified: boolean) => void;
}) {
  const current = useRef({ collegeId, barcode, mangalmay: false });
  const requestVersion = useRef(0);
  const selectId = useId();
  const [status, setStatus] = useState<'idle' | 'loading' | 'invalid' | 'error'>('idle');
  const [catalogue, setCatalogue] = useState<{ id: string; name: string }[]>([]);
  const [catalogueError, setCatalogueError] = useState('');
  useEffect(() => {
    requestVersion.current++;
    setStatus('idle');
  }, [discountsEnabled]);
  useEffect(() => () => { requestVersion.current++; }, []);
  useEffect(() => {
    let active = true;
    void loadCollegeCatalogue().then(rows => { if (active) setCatalogue(rows); }).catch(() => { if (active) setCatalogueError('College list is temporarily unavailable. Please try again.'); });
    return () => { active = false; };
  }, []);
  async function verify() {
    const value = barcode.trim();
    if (!value) { setStatus('invalid'); return; }
    const version = ++requestVersion.current;
    setStatus('loading');
    try {
      const valid = import.meta.env.TEST ? await mockStudentIdVerifier.verify(value) : (await apiRequest<{ verified: boolean }>('/api/student-ids/verify', { method: 'POST', body: JSON.stringify({ studentId: value }) })).verified;
      if (requestVersion.current !== version || !current.current.mangalmay || current.current.barcode.trim() !== value) return;
      onBarcodeChange(value, valid);
      setStatus(valid ? 'idle' : 'invalid');
    } catch { if (requestVersion.current === version && current.current.mangalmay && current.current.barcode.trim() === value) setStatus('error'); }
  }
  const selectedCollege = catalogue.find(row => row.id === collegeId) ?? catalogue.find(row => normalizeCollegeName(row.name) === normalizeCollegeName(collegeName(collegeId)));
  const isMangalmay = collegeId === MANGALMAY_COLLEGE_ID || normalizeCollegeName(selectedCollege?.name || '') === normalizeCollegeName(MANGALMAY_COLLEGE_NAME);
  current.current = { collegeId, barcode, mangalmay: isMangalmay && discountsEnabled };
  const selection = collegeId === OTHER_COLLEGE_ID ? OTHER_COLLEGE_ID : isMangalmay ? (selectedCollege?.id ?? MANGALMAY_COLLEGE_ID) : collegeId;
  const visible = orderCollegeCatalogue(catalogue);
  const mangalmay = visible.find(row => normalizeCollegeName(row.name) === normalizeCollegeName(MANGALMAY_COLLEGE_NAME));
  return <div className="institution-fields">
    <div className="institution-select">
      <label htmlFor={selectId}>College / Institution</label>
      <select id={selectId} aria-label="College / Institution" value={selection} onChange={event => { const value = event.target.value; requestVersion.current++; const selected = catalogue.find(row => row.id === value); const selectedMangalmay = !!selected && normalizeCollegeName(selected.name) === normalizeCollegeName(MANGALMAY_COLLEGE_NAME); const id = value === OTHER_COLLEGE_ID ? OTHER_COLLEGE_ID : selected?.id ?? value; current.current = { collegeId: id, barcode: '', mangalmay: selectedMangalmay }; setStatus('idle'); onInstitutionChange(id, selectedMangalmay); }}>
        <option value="">Select your college/institution</option>
        {mangalmay && <option value={mangalmay.id}>{mangalmay.name}</option>}
        {visible.filter(row => row !== mangalmay).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}
        <option value={OTHER_COLLEGE_ID}>Others</option>
      </select>
      {catalogueError && <small className="error" role="status">{catalogueError}</small>}
    </div>
    {selection === OTHER_COLLEGE_ID && <label>Enter your college/institution name<input required value={otherName} maxLength={200} onChange={event => onOtherNameChange(event.target.value)} /></label>}
    {isMangalmay && discountsEnabled && <><label>College ID Barcode<input value={barcode} onChange={event => { requestVersion.current++; current.current = { collegeId, barcode: event.target.value, mangalmay: true }; setStatus('idle'); onBarcodeChange(event.target.value, false); }} /></label>
      <p className="institution-hint">{fixedTeamMember ? 'For fixed team fees, only the team leader can receive a discount.' : 'Get 50% off your registration fee with a valid college ID.'}</p>
      <div className="barcode-verification"><button type="button" className="outline-button barcode-verify-button" disabled={status === 'loading'} onClick={() => void verify()}>{status === 'loading' ? 'Verifying...' : 'Verify barcode'}</button><small role="status" className={status === 'invalid' || status === 'error' ? 'error' : 'muted'}>{verified ? 'Barcode verified' : status === 'invalid' ? 'Barcode not found. Check and try again.' : status === 'error' ? 'Verification unavailable. Try again.' : ''}</small></div>
      {barcodeError && !verified && status !== 'invalid' && <small className="error">{barcodeError}</small>}
    </>}
    {error && <small className="error">{error}</small>}
  </div>;
}

function Stepper({ active }: { active: number }) {
  return (
    <ol className="stepper">
      {['Student Details', 'Payment Details', 'Confirmation'].map((x, i) => (
        <li key={x} className={i + 1 <= active ? 'active' : ''}>
          <span>{i + 1}</span>
          {x}
        </li>
      ))}
    </ol>
  );
}
export function StatusBadge({ status }: { status: Registration['status'] }) {
  return (
    <span className={`status status-${status}`}>
      {status === 'pending'
        ? 'Pending Review'
        : status[0].toUpperCase() + status.slice(1)}
    </span>
  );
}
export function RegisterPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { events, draft, setDraft, settings } = usePortal();
  const selectedId = searchParams.get('event') ?? draft?.eventId ?? '';
  const form = useForm<z.input<typeof studentDetailsSchema>, unknown, StudentDetailsForm>({
    resolver: zodResolver(studentDetailsSchema),
    defaultValues: {
      fullName: '',
      email: '',
      phone: '',
      collegeId: '',
      mangalmayId: '',
      otherCollegeName: '',
      idVerified: false,
      collegeStudent: false,
      teamName: '',
      teamMembers: [],
      participationMode: 'individual',
      participantCount: 1,
      participantDetails: [],
      ...draft,
      eventId: selectedId,
    },
  });
  useEffect(() => {
    form.setValue('eventId', selectedId);
  }, [selectedId, form]);
  const selected = events.find(
    (e) => e.id === form.watch('eventId') && e.published,
  );
  const discountExcluded = !!selected && isDiscountExcludedEvent(selected);
  const participationType = selected?.participationType || (selected?.pricingMode === 'team' ? 'group' : 'individual');
  const participationMode = form.watch('participationMode') || 'individual';
  const participantCount = form.watch('participantCount') || 1;
  const participantDetails = form.watch('participantDetails') || [];
  useEffect(() => {
    form.setValue('mangalmayId', '');
    form.setValue('idVerified', false);
    form.setValue('participantDetails', (form.getValues('participantDetails') || []).map(member => ({ ...member, mangalmayId: '', idVerified: false })));
  }, [selected?.id, form]);
  useEffect(() => {
    if (!selected) return;
    if (participationType === 'individual') {
      form.setValue('participationMode', 'individual');
      form.setValue('participantCount', 1);
      form.setValue('participantDetails', []);
      form.setValue('teamName', '');
    } else {
      const minimum = Math.max(2, selected.minTeamSize || 2);
      const maximum = Math.max(minimum, selected.maxTeamSize || minimum);
      if (participationType === 'group') form.setValue('participationMode', 'team');
      if (participationType === 'group' || form.getValues('participationMode') === 'team') {
        form.setValue('participantCount', Math.min(maximum, Math.max(minimum, form.getValues('participantCount') || 1)));
      }
    }
  }, [selected?.id, selected?.minTeamSize, selected?.maxTeamSize, participationType, form]);
  useEffect(() => {
    const extraCount = participationMode === 'team' ? Math.max(0, participantCount - 1) : 0;
    const current = form.getValues('participantDetails') || [];
    if (current.length !== extraCount) form.setValue('participantDetails', Array.from({ length: extraCount }, (_, i) => current[i] || { fullName: '', email: '', phone: '', collegeId: '' }));
  }, [participationMode, participantCount, form]);
  const verified = !!form.watch('idVerified');
  const verifiedCount = Number(verified) + (selected?.pricingMode === 'team' ? 0 : participantDetails.filter(member => member.idVerified).length);
  return (
    <PublicLayout>
      <main className="site-container page narrow">
        <p className="eyebrow">{settings.festivalName} {settings.edition} · STUDENT REGISTRATION</p>
        <p className="muted">Festival dates · {formatFestivalRange(settings.startsOn, settings.endsOn)} (IST)</p>
        <h1>Register for an event</h1>
        <Stepper active={1} />
        <div className="form-grid">
          <form
            className="panel form-panel"
            onSubmit={form.handleSubmit(async (v) => {
              setDraft(v);
              navigate('/payment');
            })}
          >
            <h2>{participationMode === 'team' ? 'Team leader details' : 'Student details'}</h2>
            <div className="fields">
              <label>
                Full Name
                <input {...form.register('fullName')} />
                {form.formState.errors.fullName && (
                  <small className="error">
                    {form.formState.errors.fullName.message}
                  </small>
                )}
              </label>
              <label>
                Email Address
                <input type="email" {...form.register('email')} />
                {form.formState.errors.email && (
                  <small className="error">
                    {form.formState.errors.email.message}
                  </small>
                )}
              </label>
              <label>
                Mobile Number
                <input {...form.register('phone')} />
                {form.formState.errors.phone && (
                  <small className="error">
                    {form.formState.errors.phone.message}
                  </small>
                )}
              </label>
              <InstitutionFields key={selected?.id || 'no-event'} collegeId={form.watch('collegeId')} otherName={form.watch('otherCollegeName') || ''} barcode={form.watch('mangalmayId') || ''} verified={verified} discountsEnabled={!discountExcluded} error={form.formState.errors.collegeId?.message || form.formState.errors.otherCollegeName?.message} barcodeError={form.formState.errors.mangalmayId?.message} onInstitutionChange={(value, mangalmay) => { form.setValue('collegeId', value, { shouldValidate: true }); form.setValue('collegeStudent', mangalmay); form.setValue('otherCollegeName', ''); form.setValue('mangalmayId', ''); form.setValue('idVerified', false); form.clearErrors(['otherCollegeName', 'mangalmayId']); }} onOtherNameChange={value => form.setValue('otherCollegeName', value, { shouldValidate: true })} onBarcodeChange={(value, valid) => { form.setValue('mangalmayId', value); form.setValue('idVerified', valid); if (valid) form.clearErrors('mangalmayId'); }} />
              <label>
                Selected Event
                <select
                  {...form.register('eventId', {
                    onChange: (change) => {
                      const id = change.target.value;
                      form.setValue('mangalmayId', '');
                      form.setValue('idVerified', false);
                      form.setValue('participantDetails', (form.getValues('participantDetails') || []).map(member => ({ ...member, mangalmayId: '', idVerified: false })));
                      setSearchParams(id ? { event: id } : {}, {
                        replace: true,
                      });
                    },
                  })}
                >
                  <option value="">Choose an event</option>
                  {events
                    .filter((event) => event.published)
                    .map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.name}
                      </option>
                    ))}
                </select>
                {form.formState.errors.eventId && (
                  <small className="error">
                    {form.formState.errors.eventId.message}
                  </small>
                )}
              </label>
            </div>
            {participationType === 'individual_and_group' && <label>Participation mode<select value={participationMode} onChange={(e) => { const mode = e.target.value as 'individual' | 'team'; form.setValue('participationMode', mode); form.setValue('participantCount', mode === 'team' ? Math.max(2, selected?.minTeamSize || 2) : 1); if (mode === 'individual') { form.setValue('participantDetails', []); form.setValue('teamName', ''); } }}><option value="individual">Individual</option><option value="team">Group</option></select></label>}
            {participationMode === 'team' && (
              <div className="team-fields">
                <h3>Group details</h3>
                <div className="fields">
                  <label>
                    Team name
                    <input required {...form.register('teamName')} />
                    {form.formState.errors.teamName && <small className="error">{form.formState.errors.teamName.message}</small>}
                  </label>
                  <label>Total participants (including team leader)<select value={participantCount} onChange={(e) => form.setValue('participantCount', Number(e.target.value))}>{Array.from({ length: Math.max(0, (selected?.maxTeamSize || 2) - Math.max(2, selected?.minTeamSize || 2) + 1) }, (_, i) => Math.max(2, selected?.minTeamSize || 2) + i).map((count) => <option key={count} value={count}>{count}</option>)}</select></label>
                </div>
                <p><strong>Participant 1 · Team leader</strong> — {form.watch('fullName') || 'Your details above'}</p>
                {participantDetails.map((_, index) => <fieldset className="participant-card" key={index}>
                  <legend>Participant {index + 2}</legend>
                  <div className="fields">
                    <label>Full Name<input required {...form.register(`participantDetails.${index}.fullName`)} />{form.formState.errors.participantDetails?.[index]?.fullName && <small className="error">{form.formState.errors.participantDetails[index]?.fullName?.message}</small>}</label>
                    <label>Email Address<input required type="email" {...form.register(`participantDetails.${index}.email`)} />{form.formState.errors.participantDetails?.[index]?.email && <small className="error">{form.formState.errors.participantDetails[index]?.email?.message}</small>}</label>
                    <label>Mobile Number<input required {...form.register(`participantDetails.${index}.phone`)} />{form.formState.errors.participantDetails?.[index]?.phone && <small className="error">{form.formState.errors.participantDetails[index]?.phone?.message}</small>}</label>
                    <InstitutionFields key={`${selected?.id || 'no-event'}-${index}`} collegeId={participantDetails[index]?.collegeId || ''} otherName={participantDetails[index]?.otherCollegeName || ''} barcode={participantDetails[index]?.mangalmayId || ''} verified={!!participantDetails[index]?.idVerified} fixedTeamMember={selected?.pricingMode === 'team'} discountsEnabled={!discountExcluded} error={form.formState.errors.participantDetails?.[index]?.collegeId?.message || form.formState.errors.participantDetails?.[index]?.otherCollegeName?.message} barcodeError={form.formState.errors.participantDetails?.[index]?.mangalmayId?.message} onInstitutionChange={(value, mangalmay) => { form.setValue(`participantDetails.${index}.collegeId`, value, { shouldValidate: true }); form.setValue(`participantDetails.${index}.collegeStudent`, mangalmay); form.setValue(`participantDetails.${index}.otherCollegeName`, ''); form.setValue(`participantDetails.${index}.mangalmayId`, ''); form.setValue(`participantDetails.${index}.idVerified`, false); form.clearErrors([`participantDetails.${index}.otherCollegeName`, `participantDetails.${index}.mangalmayId`]); }} onOtherNameChange={value => form.setValue(`participantDetails.${index}.otherCollegeName`, value, { shouldValidate: true })} onBarcodeChange={(value, valid) => { form.setValue(`participantDetails.${index}.mangalmayId`, value); form.setValue(`participantDetails.${index}.idVerified`, valid); if (valid) form.clearErrors(`participantDetails.${index}.mangalmayId`); }} />
                  </div>
                </fieldset>)}
              </div>
            )}
            {selected && !selected.registrationOpen && <p className="notice" role="status">{selected.registrationAvailabilityMessage || 'Registration is closed for this event.'}</p>}
            <button
              className="button"
              type="submit"
              disabled={!selected || !selected.registrationOpen}
            >
              Continue to Payment <ArrowRight size={16} />
            </button>
          </form>
          <aside className="panel tint">
            <p className="eyebrow">SELECTED EVENT</p>
            {selected && (
              <EventArtwork
                key={selected.id}
                event={selected}
                className="selected-event-art"
              />
            )}
            <h2>{selected?.name ?? 'Choose an event'}</h2>
            <p>{selected?.festivalName}</p>
            <hr />
            <p>
              Department ·{' '}
              {selected ? (selected.departmentName?.trim() || departmentName(selected.departmentId)) : '—'}
            </p>
            <p>
              Entry fee · {selected ? eventFee(selected) : 'To be announced'}
            </p>
            <p>Venue · {selected ? eventVenue(selected) : 'To be announced'}</p>
            <p>
              Pricing ·{' '}
              {selected?.pricingMode === 'team'
                ? 'Fixed per team'
                : 'Per participant'}
            </p>
            <FeeBreakdown event={selected} verifiedCount={verifiedCount} participantCount={participationMode === 'team' ? participantCount : 1} />
            {selected && (
              <p>
                Schedule · {eventDate(selected)} · {eventTime(selected)}
              </p>
            )}
          </aside>
        </div>
      </main>
    </PublicLayout>
  );
}
const REGISTRATION_ATTEMPT_STORAGE_KEY = 'zeal.registration-attempt.v1';
function storedRegistrationAttempt(): string {
  try { return window.sessionStorage.getItem(REGISTRATION_ATTEMPT_STORAGE_KEY) || ''; }
  catch { return ''; }
}
function saveRegistrationAttempt(key: string) {
  try { window.sessionStorage.setItem(REGISTRATION_ATTEMPT_STORAGE_KEY, key); } catch { /* Current page still retains the key in memory. */ }
}
function clearRegistrationAttempt() {
  try { window.sessionStorage.removeItem(REGISTRATION_ATTEMPT_STORAGE_KEY); } catch { /* Nothing to clear in memory-only mode. */ }
}
function newRegistrationAttemptKey() {
  return crypto.randomUUID().replaceAll('-', '');
}

export function PaymentPage() {
  const navigate = useNavigate();
  const { draft, events, settings, setLatest, setDraft, refresh } = usePortal();
  const selected = events.find((e) => e.id === draft?.eventId);
  const paidEvent = !!selected && selected.fee !== null && selected.fee > 0;
  const paymentConfigured = !!settings.upiId.trim() && !!settings.qrImageUrl?.trim();
  const [uploadPolicy, setUploadPolicy] = useState<{ maxBytes: number; acceptedMimeTypes: string[] }>();
  const [uploadPolicyError, setUploadPolicyError] = useState('');
  useEffect(() => {
    if (import.meta.env.TEST) { setUploadPolicy({ maxBytes: 5 * 1024 * 1024, acceptedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'] }); return; }
    void apiRequest<{ maxBytes: number; acceptedMimeTypes: string[] }>('/api/payment-proof-policy').then(setUploadPolicy).catch((error: unknown) => setUploadPolicyError(error instanceof Error ? error.message : 'Upload limits are unavailable'));
  }, []);
  const form = useForm<PaymentDetailsForm>({
    resolver: zodResolver(paymentDetailsSchemaFor(paidEvent, uploadPolicy?.maxBytes, uploadPolicy?.acceptedMimeTypes)),
    defaultValues: { utr: '', screenshot: null },
  });
  const [preview, setPreview] = useState<string>();
  const [drag, setDrag] = useState(false);
  const [attemptKey, setAttemptKey] = useState(storedRegistrationAttempt);
  const submissionLock = useRef(Boolean(storedRegistrationAttempt()));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionUncertain, setSubmissionUncertain] = useState(Boolean(storedRegistrationAttempt()));
  const [isRecoveringSubmission, setIsRecoveringSubmission] = useState(false);
  const [submissionError, setSubmissionError] = useState('');
  const submissionControlsLocked = isSubmitting || submissionUncertain;
  async function recoverSubmission(key = attemptKey) {
    if (!key || isRecoveringSubmission) return;
    setIsRecoveringSubmission(true);
    try {
      const status = await service.getRegistrationAttemptStatus(key);
      if (status.status === 'completed') {
        if (draft) {
          const recovered = await service.getRegistration(status.reference, draft.email).catch(() => undefined);
          if (recovered) setLatest(recovered);
          setDraft(null);
        }
        clearRegistrationAttempt();
        setAttemptKey('');
        navigate(`/application-submitted?reference=${encodeURIComponent(status.reference)}`, { replace: true });
        return;
      }
      if (!draft) {
        setSubmissionUncertain(true);
        setSubmissionError('No completed application was found yet. Your previous request may still be in progress. Check its status again before starting another application.');
        return;
      }
      submissionLock.current = false;
      setSubmissionUncertain(false);
      setSubmissionError('No completed application was found. You can safely retry; this attempt will keep the same secure request key.');
    } catch {
      setSubmissionUncertain(true);
      setSubmissionError('ZEAL could not check the submission status yet. Your application may have been received. Check status again before trying another submission.');
    } finally {
      setIsRecoveringSubmission(false);
    }
  }
  const recoveryStarted = useRef(false);
  useEffect(() => {
    if (attemptKey && !recoveryStarted.current) {
      recoveryStarted.current = true;
      void recoverSubmission(attemptKey);
    }
  }, []);
  function choose(f?: File) {
    if (submissionLock.current) return;
    setSubmissionError('');
    if (preview) URL.revokeObjectURL(preview);
    if (f && uploadPolicy && (f.size > uploadPolicy.maxBytes || !uploadPolicy.acceptedMimeTypes.includes(f.type))) {
      form.setValue('screenshot', null, { shouldValidate: true });
      setPreview(undefined);
      form.setError('screenshot', { message: f.size > uploadPolicy.maxBytes ? `Payment screenshot must be ${uploadPolicy.maxBytes / (1024 * 1024)} MiB or smaller` : 'Use a PNG, JPEG, or WebP image' });
      return;
    }
    form.setValue('screenshot', f ?? null, { shouldValidate: true });
    setPreview(f ? URL.createObjectURL(f) : undefined);
  }
  async function submit(v: PaymentDetailsForm) {
    if (submissionLock.current) return;
    if (!draft || !selected || !service) {
      toast.error('Registration details are unavailable. Please return to event selection.');
      return;
    }
    submissionLock.current = true;
    setIsSubmitting(true);
    setSubmissionError('');
    const key = attemptKey || newRegistrationAttemptKey();
    setAttemptKey(key);
    saveRegistrationAttempt(key);
    const student: StudentDetails = {
      fullName: draft.fullName,
      email: draft.email,
      phone: draft.phone,
      collegeId: draft.collegeId,
      mangalmayId: draft.collegeStudent ? draft.mangalmayId : undefined,
      collegeStudent: draft.collegeStudent,
      otherCollegeName: draft.otherCollegeName,
      teamName: draft.teamName,
      teamMembers: draft.teamMembers,
      participationMode: draft.participationMode,
      participantCount: draft.participantCount,
      participantDetails: selected.pricingMode === 'team' ? draft.participantDetails.map(member => ({ ...member, collegeStudent: false, mangalmayId: undefined })) : draft.participantDetails,
    };
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort('zeal-submission-timeout'), 120_000);
    try {
      const result = await service.submitRegistration(selected.id, student, { ...v, utr: v.utr.trim() }, { signal: controller.signal, idempotencyKey: key });
      clearRegistrationAttempt();
      setAttemptKey('');
      setLatest(result);
      setDraft(null);
      navigate('/application-submitted', { replace: true });
      void refresh().catch((error: unknown) => toast.error(error instanceof Error ? error.message : 'Unable to refresh application data'));
    } catch (error) {
      const apiError = error instanceof ApiRequestError ? error : undefined;
      const idempotencyConflict = apiError?.kind === 'http' && apiError.status === 409 && /idempotency key was already used/i.test(apiError.message);
      const ambiguous = !!apiError && (
        apiError.kind === 'network' || apiError.kind === 'timeout' || apiError.kind === 'response' ||
        (apiError.kind === 'http' && ((apiError.status ?? 0) >= 500 || idempotencyConflict))
      );
      if (apiError?.kind === 'http' && /transaction reference number has already been submitted/i.test(apiError.message)) {
        form.setError('utr', { type: 'server', message: apiError.message });
      }
      if (ambiguous) {
        setSubmissionUncertain(true);
        setSubmissionError(apiError?.kind === 'timeout'
          ? 'The request timed out. Checking whether ZEAL accepted your application…'
          : apiError?.kind === 'network'
            ? 'The connection was interrupted. Checking whether ZEAL accepted your application…'
            : 'The server could not confirm the result. Checking whether ZEAL accepted your application…');
        await recoverSubmission(key);
      } else {
        submissionLock.current = false;
        // A rejection of a retry only describes that request. The original may still be in flight.
        if (!attemptKey) {
          clearRegistrationAttempt();
          setAttemptKey('');
        }
        setSubmissionError(error instanceof Error ? error.message : 'Application submission failed. Check the information and try again.');
      }
    } finally {
      window.clearTimeout(timeoutId);
      setIsSubmitting(false);
    }
  }
  if (!draft || !selected)
    return (
      <PublicLayout>
        <main className="site-container page">
          {attemptKey ? (
            <>
              <h1>Check your submission</h1>
              {submissionError && <p role="status">{submissionError}</p>}
              <button className="outline-button" type="button" disabled={isRecoveringSubmission} onClick={() => void recoverSubmission()}>
                {isRecoveringSubmission ? 'Checking Status…' : 'Check Submission Status'}
              </button>
              {!isRecoveringSubmission && submissionError && <Link to="/register">Re-enter the same registration details</Link>}
            </>
          ) : (
            <>
              <h1>Start with student details</h1>
              <Link className="button" to="/register">Register</Link>
            </>
          )}
        </main>
      </PublicLayout>
    );
  return (
    <PublicLayout>
      <main className="site-container page narrow">
        <p className="eyebrow">{settings.festivalName} {settings.edition} · REGISTRATION</p>
        <p className="muted">Festival dates · {formatFestivalRange(settings.startsOn, settings.endsOn)} (IST)</p>
        <h1>Payment Details</h1>
        <Stepper active={2} />
        <div className="form-grid">
          <form
            className="panel form-panel"
            onSubmit={form.handleSubmit(submit)}
          >
            <h2>Submit payment information</h2>
            {!settings.upiId && <div className="notice">Payment instructions will be available when the campus payment destination is configured. Do not send a payment until then.</div>}
            {paidEvent && !paymentConfigured && <div className="notice" role="alert">Payment setup is incomplete. Registration will open after the approved UPI ID and payment QR are configured.</div>}
            {settings.paymentInstructions?.trim() && <p className="payment-instructions">{settings.paymentInstructions}</p>}
            {selected.fee === null && (
              <div className="notice">
                Fee to be announced. Payment submission opens after the event
                fee is configured.
              </div>
            )}
            <label>
              UPI ID
              <input
                value={settings.upiId}
                placeholder="Awaiting approved campus UPI ID"
                readOnly
                aria-label="Configured UPI ID"
              />
            </label>
            <button className="outline-button" type="button" disabled={submissionControlsLocked || !settings.upiId} onClick={() => void navigator.clipboard?.writeText(settings.upiId)}>
              Copy UPI ID
            </button>
            <div className="payment-qr-panel" aria-label="Scan to pay"><p>Scan to pay</p>{settings.qrImageUrl ? <img className="payment-qr" src={assetUrl(settings.qrImageUrl)} alt="Campus payment QR code" /> : <div className="qr-placeholder">Approved campus payment QR will appear here</div>}</div>
            <p className="payment-verification-note">{paidEvent ? 'Submitting a UTR or receipt does not verify payment. An administrator must check the bank transaction before approving your application.' : 'Your application remains pending until an administrator reviews it.'}</p>
            <label>
              UTR / Transaction Reference Number
              <input disabled={submissionControlsLocked} {...form.register('utr', { onChange: () => setSubmissionError('') })} />
              {form.formState.errors.utr && (
                <small className="error">
                  {form.formState.errors.utr.message}
                </small>
              )}
            </label>
            <div
              className={drag ? 'dropzone dragging' : 'dropzone'}
              aria-disabled={submissionControlsLocked}
              onDragOver={(e) => {
                e.preventDefault();
                if (submissionLock.current) return;
                setDrag(true);
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDrag(false);
                if (submissionLock.current) return;
                choose(e.dataTransfer.files[0]);
              }}
            >
              <Upload />
              <strong>Payment Screenshot</strong>
              <p>Drag and drop or browse a JPG, JPEG, PNG, or WebP image</p>
              <p>{uploadPolicy ? `Maximum allowed size: ${uploadPolicy.maxBytes / (1024 * 1024)} MiB` : uploadPolicyError || 'Loading upload limit…'}</p>
              <label className="outline-button">
                Browse files
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  hidden
                  disabled={submissionControlsLocked}
                  onChange={(e) => choose(e.target.files?.[0])}
                />
              </label>
            </div>
            {form.formState.errors.screenshot && (
              <small className="error">
                {form.formState.errors.screenshot.message}
              </small>
            )}
            {preview && (
              <div className="upload-preview">
                <img src={preview} alt="Selected payment screenshot preview" />
                <button type="button" disabled={submissionControlsLocked} onClick={() => choose()}>
                  Remove image
                </button>
                <label>
                  Replace image
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    disabled={submissionControlsLocked}
                    onChange={(e) => choose(e.target.files?.[0])}
                  />
                </label>
              </div>
            )}
            {(isSubmitting || isRecoveringSubmission) && <p className="submission-pending" role="status">{isSubmitting ? 'Please wait. Do not refresh or close this page while your application is being submitted.' : 'Checking the secure submission status. Please wait.'}</p>}
            {submissionError && <p className={submissionUncertain ? 'submission-uncertain' : 'submission-error'} role="alert">{submissionError}</p>}
            <div className="actions">
              {submissionUncertain && <button className="outline-button" type="button" disabled={isRecoveringSubmission} onClick={() => void recoverSubmission()}>{isRecoveringSubmission ? 'Checking Status…' : 'Check Submission Status'}</button>}
              <button
                className="outline-button"
                type="button"
                disabled={submissionControlsLocked}
                onClick={() => navigate('/register')}
              >
                Back
              </button>
              <button
                className="button"
                type="submit"
                disabled={submissionControlsLocked || selected.fee === null || (paidEvent && (!paymentConfigured || !uploadPolicy))}
                aria-busy={isSubmitting}
              >
                {isSubmitting ? <><LoaderCircle className="submission-spinner" size={18} aria-hidden="true" />Submitting Application...</> : submissionUncertain ? 'Submission Status Unclear' : 'Submit Application'}
              </button>
            </div>
          </form>
          <aside className="panel tint">
            <p className="eyebrow">PAYMENT SUMMARY</p>
            <EventArtwork event={selected} className="selected-event-art" />
            <h2>{selected.name}</h2>
            <p>
              {selected.festivalName} · {selected.departmentName?.trim() || departmentName(selected.departmentId)}
            </p>
            <p>{draft.fullName}</p>
            <hr />
            <p>Expected fee · {eventFee(selected)}</p>
            <p>Participation · {draft.participationMode === 'team' ? 'Group' : 'Individual'}{draft.participationMode === 'team' ? ` · ${draft.teamName || 'Team'} · ${draft.participantCount || 1} participants` : ''}</p>
            <p>
              {draft.otherCollegeName || collegeName(draft.collegeId)} ·{' '}
              {draft.idVerified
                ? 'Student ID verified'
                : 'Regular fee'}
            </p>
            <FeeBreakdown
              event={selected}
              participantCount={draft.participantCount || 1}
              verifiedCount={Number(draft.idVerified) + (selected.pricingMode === 'team' ? 0 : (draft.participantDetails || []).filter(member => member.idVerified).length)}
            />
            <p>Payment details are configurable and manually reviewed.</p>
          </aside>
        </div>
      </main>
    </PublicLayout>
  );
}
export function SubmittedPage() {
  const { latest, events, settings } = usePortal();
  const [searchParams] = useSearchParams();
  const recoveredReference = searchParams.get('reference');
  const event = events.find((e) => e.id === latest?.eventId);
  return (
    <PublicLayout>
      <main className="site-container page centered">
        <span className="success-icon-frame"><CheckCircle2 className="success-icon" size={56} /></span>
        <h1>Application Submitted</h1>
        <p className="muted">Festival dates · {formatFestivalRange(settings.startsOn, settings.endsOn)} (IST)</p>
        <div className="panel submission">
          <p className="eyebrow">REGISTRATION REFERENCE</p>
          <strong className="reference">
            {latest?.reference ?? recoveredReference ?? 'No application in this session'}
          </strong>
          <dl>
            <dt>Student</dt>
            <dd>{latest?.student.fullName ?? '—'}</dd>
            <dt>Event</dt>
            <dd>{latest?.eventName ?? event?.name ?? '—'}</dd>
            {latest && (
              <>
                <dt>College</dt>
                <dd>{latest.student.otherCollegeName || latest.student.collegeName || collegeName(latest.student.collegeId)}</dd>
                <dt>ID verification</dt>
                <dd>
                  {latest.idVerified
                    ? 'Verified'
                    : 'Not verified'}
                </dd>
              </>
            )}
            <dt>Submitted</dt>
            <dd>
              {latest ? new Date(latest.submittedAt).toLocaleDateString() : '—'}
            </dd>
            <dt>Status</dt>
            <dd>
              <StatusBadge status="pending" />
            </dd>
            {latest?.student.participationMode === 'team' && <><dt>Participation</dt><dd>Group · {latest.student.teamName || 'Team'} · {latest.student.participantCount || 1} participants</dd></>}
          </dl>
          {latest && <FeeBreakdown snapshot={latest} />}
        </div>
        <div className="panel tint">
          <h2>Next steps</h2>
          <p>
            Keep your reference number. {latest?.payablePaise != null && latest.payablePaise > 0
              ? 'Your UTR and receipt are unverified claims. An administrator must verify the bank transaction before approving payment.'
              : 'An administrator will review your application before making a decision.'}
          </p>
        </div>
        <div className="actions">
          <Link className="button" to="/application-status">
            Check Application Status
          </Link>
          <Link className="outline-button" to="/events">
            Back to Events
          </Link>
        </div>
      </main>
    </PublicLayout>
  );
}
export function StatusPage() {
  const { latest, registrations, events, settings } = usePortal();
  const [reference, setReference] = useState(latest?.reference ?? '');
  const [email, setEmail] = useState(latest?.student.email ?? '');
  const [found, setFound] = useState<Registration | null>(latest);
  const [error, setError] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  async function lookup(e: FormEvent) {
    e.preventDefault();
    setLookingUp(true);
    try {
      const record = registrations.find(
        (r) => r.reference.toLowerCase() === reference.trim().toLowerCase() && r.student.email.toLowerCase() === email.trim().toLowerCase(),
      ) ?? await service.getRegistration(reference.trim(), email.trim());
      setFound(record ?? null);
      setError(record ? '' : 'No application matches that reference and email address.');
    } catch (cause) {
      setFound(null);
      setError(cause instanceof Error ? cause.message : 'Unable to check application status. Please try again.');
    } finally {
      setLookingUp(false);
    }
  }
  return (
    <PublicLayout>
      <main className="site-container page narrow">
        <h1>Application Status</h1>
        <p className="muted">Festival dates · {formatFestivalRange(settings.startsOn, settings.endsOn)} (IST)</p>
        <div className="form-grid">
          <form className="panel form-panel" onSubmit={lookup}>
            <h2>Check status</h2>
            <label>
              Registration reference
              <input
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                required
              />
            </label>
            <label>
              Email Address
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </label>
            <button className="button" type="submit" disabled={lookingUp}>
              {lookingUp ? 'Checking…' : 'Check status'}
            </button>
            {error && <p className="error">{error}</p>}
          </form>
          <section className="panel tint">
            <h2>Payment and application status</h2>
            {found ? (
              <>
                <StatusBadge status={found.status} />
                <p>{found.status === 'approved' ? 'Your application has been approved.' : found.status === 'rejected' ? 'Your application has been rejected.' : 'Your application is awaiting review.'}</p>
                <dl>
                  <dt>Reference</dt>
                  <dd>{found.reference}</dd>
                  <dt>Payment status</dt>
                  <dd>{paymentStatusLabel(found.paymentStatus)}</dd>
                  <dt>Student</dt>
                  <dd>{found.student.fullName}</dd>
                  <dt>College</dt>
                  <dd>{found.student.otherCollegeName || found.student.collegeName || collegeName(found.student.collegeId)}</dd>
                  <dt>Event</dt>
                  <dd>{found.eventName ?? events.find((event) => event.id === found.eventId)?.name ?? found.eventId}</dd>
                  {found.participationMode === 'team' && <><dt>Participation</dt><dd>Group · {found.student.teamName || 'Team'} · {found.participantCount || 1} participants</dd></>}
                </dl>
                {found.rejectionReason && (
                  <p className="error">Reason: {found.rejectionReason}</p>
                )}
                <p>
                  Applications are reviewed manually. This is the current recorded status.
                </p>
              </>
            ) : (
              <p>Enter your registration reference and email to check an application.</p>
            )}
          </section>
        </div>
      </main>
    </PublicLayout>
  );
}

