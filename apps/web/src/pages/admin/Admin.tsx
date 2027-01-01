import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { toast } from 'sonner';
import { service, usePortal, type Role } from '../../App';
import { apiBaseUrl, apiDownload, apiRequest, setCsrfToken } from '../../lib/api';
import type { Department, Event, PortalSettings, Registration } from '../../types/portal';
import { collegeName } from '../../features/registrations/colleges';
import { FeeBreakdown } from '../../components/FeeBreakdown';
import { eventFee } from '../../lib/eventPresentation';
import { assetUrl } from '../../lib/assetUrl';
import { searchRegistrations } from '../../features/registrations/search';

const links = [
  ['/admin', 'Overview'], ['/admin/events', 'Manage Events'], ['/admin/registrations', 'Registrations'],
  ['/admin/payment-reviews', 'Payment Reviews'], ['/admin/departments', 'Departments'], ['/admin/settings', 'Settings'],
] as const;
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Request failed. Please try again.';
const departmentLabel = (event: Event, departments: Department[]) => departments.find((department) => department.id === event.departmentId)?.name || event.departmentName || 'Department information pending';

function Page({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return <main className="admin-main"><div className="admin-page-head"><div><p className="muted">Admin / {title}</p><h1>{title}</h1></div>{action}</div>{children}</main>;
}

export function AdminLayout() {
  const { auth, authReady, role, setAuth } = usePortal();
  const navigate = useNavigate();
  const location = useLocation();
  if (!authReady) return <p>Loading session…</p>;
  if (!auth) return <Navigate to="/admin/login" replace />;
  const visible = links.filter(([path]) => role === 'ADMIN' || role === 'HOD' && ['/admin', '/admin/registrations', '/admin/departments'].includes(path) || role === 'OPERATOR' && path === '/admin/payment-reviews');
  if (!visible.some(([path]) => path === location.pathname)) return <Navigate to={visible[0]?.[0] || '/admin/login'} replace />;
  return <div className="admin-shell"><aside className="admin-sidebar">
    <Link className="admin-brand" to="/admin"><img src="/assets/mangalmay-logo.webp" alt="Mangalmay Group of Institutions" /><span>Mangalmay Events Portal</span></Link>
    <nav aria-label="Admin navigation">{visible.map(([path, label]) => <NavLink key={path} to={path} end={path === '/admin'}>{label}</NavLink>)}</nav>
    <button className="logout" onClick={async () => { try { if (!import.meta.env.TEST) await apiRequest('/api/auth/logout', { method: 'POST', body: '{}' }); setCsrfToken(''); setAuth(false); navigate('/admin/login'); } catch (error) { toast.error(errorText(error)); } }}>Logout</button>
  </aside><div className="admin-content"><header className="admin-topbar"><span>MANGALMAY EVENTS PORTAL</span><strong>{role}</strong></header><Outlet /></div></div>;
}

export function AdminLogin() {
  const { auth, authReady, setAuth, setRole } = usePortal();
  const navigate = useNavigate();
  const [email, setEmail] = useState(''); const [password, setPassword] = useState(''); const [show, setShow] = useState(false); const [error, setError] = useState('');
  if (!authReady) return <p>Loading session…</p>;
  if (auth) return <Navigate to="/admin" replace />;
  async function submit(e: FormEvent) { e.preventDefault(); try {
    if (import.meta.env.TEST) { if (!email.includes('@') || password.length < 6) throw new Error('Enter valid credentials'); setAuth(true); navigate('/admin'); return; }
    const result = await apiRequest<{ csrfToken: string; user: { role: Role } }>('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
    setCsrfToken(result.csrfToken); setRole(result.user.role); setAuth(true); navigate('/admin');
  } catch (cause) { setError(errorText(cause)); } }
  return <div className="login-page"><div className="panel login-card"><img src="/assets/mangalmay-logo.webp" alt="Mangalmay Group of Institutions" /><h1>Admin sign in</h1><p>Manage events and registrations securely.</p><form onSubmit={submit}>
    <label>Email<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
    <label>Password<div className="password-field"><input type={show ? 'text' : 'password'} required value={password} onChange={(e) => setPassword(e.target.value)} /><button type="button" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow(!show)}>{show ? <EyeOff size={20} /> : <Eye size={20} />}</button></div></label>
    {error && <p role="alert" className="error">{error}</p>}<button className="button" type="submit">Login</button>
  </form></div></div>;
}

type OverviewData = {
  summary: { totalEvents: number; registrations: number; pendingReviews: number; approvedPayments: number; rejectedPayments: number };
  collectionByEvent: { eventId: string; eventName: string; approvedPaise: number }[];
  registrationsByEvent: { eventId: string; eventName: string; registrations: number }[];
  registrationsByDepartment: { departmentId: string; departmentName: string; registrations: number }[];
  recentApplications: { reference: string; eventName: string; applicantName: string; submittedAt: string; status: Registration['status'] }[];
  pendingPayments: { reference: string; eventName: string; applicantName: string; submittedAt: string; payablePaise: number | null; proofId: string }[];
};

export function Dashboard() {
  const { role, registrations } = usePortal();
  const [overview, setOverview] = useState<OverviewData>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (import.meta.env.TEST || role === 'OPERATOR') return;
    let active = true;
    void apiRequest<OverviewData>('/api/admin/overview').then((data) => { if (active) { setOverview(data); setError(''); } }).catch((cause) => { if (active) setError(errorText(cause)); });
    return () => { active = false; };
  }, [role, registrations]);
  if (role === 'OPERATOR') return <Navigate to="/admin/payment-reviews" replace />;
  const collection = overview?.collectionByEvent.map((row) => ({ name: row.eventName, amount: row.approvedPaise / 100 })) || [];
  const participation = overview?.registrationsByDepartment.map((row) => ({ name: row.departmentName, registrations: row.registrations })) || [];
  const eventParticipation = overview?.registrationsByEvent.map((row) => ({ name: row.eventName, registrations: row.registrations })) || [];
  const date = (value: string) => new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  const money = (paise: number | null) => paise === null ? 'Fee unconfirmed' : `₹${(paise / 100).toLocaleString('en-IN')}`;
  return <Page title="Overview">
    {error && <p role="alert" className="error">{error}</p>}
    <div className="dashboard-grid">{([
      ['Total events', overview?.summary.totalEvents], ['Registrations', overview?.summary.registrations],
      ['Pending reviews', overview?.summary.pendingReviews], ['Approved payments', overview?.summary.approvedPayments],
      ['Rejected payments', overview?.summary.rejectedPayments],
    ] as const).map(([label, value]) => <div className="panel dashboard-stat" key={label}><span>{label}</span><strong>{value ?? (error ? '—' : '…')}</strong></div>)}</div>
    <div className="dashboard-charts"><section className="panel"><h2>Registrations by event</h2>{eventParticipation.length ? <div className="chart-frame"><ResponsiveContainer width="100%" height="100%"><BarChart data={eventParticipation} layout="vertical" margin={{ left: 8, right: 16 }}><CartesianGrid strokeDasharray="3 3" /><XAxis type="number" allowDecimals={false} /><YAxis type="category" dataKey="name" width={105} tick={{ fontSize: 11 }} /><Tooltip /><Bar dataKey="registrations" fill="#911e75" /></BarChart></ResponsiveContainer></div> : <p className="dashboard-empty">{overview ? 'No registrations yet.' : 'Loading registrations…'}</p>}</section>
    <section className="panel"><h2>Department-wise registration breakdown</h2>{participation.length ? <div className="chart-frame"><ResponsiveContainer width="100%" height="100%"><BarChart data={participation} layout="vertical" margin={{ left: 8, right: 16 }}><CartesianGrid strokeDasharray="3 3" /><XAxis type="number" allowDecimals={false} /><YAxis type="category" dataKey="name" width={105} tick={{ fontSize: 11 }} /><Tooltip /><Bar dataKey="registrations" fill="#911e75" /></BarChart></ResponsiveContainer></div> : <p className="dashboard-empty">{overview ? 'No registrations yet.' : 'Loading registrations…'}</p>}</section></div>
    <section className="panel"><h2>Approved payment collection by event</h2><p className="muted">INR · Approved payments only</p>{collection.length ? <div className="chart-frame"><ResponsiveContainer width="100%" height="100%"><BarChart data={collection} layout="vertical"><CartesianGrid strokeDasharray="3 3" /><XAxis type="number" /><YAxis type="category" dataKey="name" width={105} /><Tooltip formatter={(value) => `₹${Number(value).toLocaleString('en-IN')}`} /><Bar dataKey="amount" fill="#911e75" /></BarChart></ResponsiveContainer></div> : <p className="dashboard-empty">{overview ? 'No approved payments yet.' : 'Loading collection…'}</p>}</section>
    <div className="dashboard-tables"><section className="panel"><div className="dashboard-section-head"><h2>Recent applications</h2><Link to="/admin/registrations">View all</Link></div>{overview?.recentApplications.length ? <div className="table-wrap"><table><thead><tr><th>Reference</th><th>Applicant</th><th>Event</th><th>Submitted</th><th>Status</th></tr></thead><tbody>{overview.recentApplications.map((row) => <tr key={row.reference}><td>{row.reference}</td><td>{row.applicantName}</td><td>{row.eventName}</td><td>{date(row.submittedAt)}</td><td><span className={`dashboard-status ${row.status}`}>{row.status}</span></td></tr>)}</tbody></table></div> : <p className="dashboard-empty">{overview ? 'No applications submitted yet.' : 'Loading applications…'}</p>}</section>
    <section className="panel"><div className="dashboard-section-head"><h2>Pending payment review</h2>{role === 'ADMIN' && <Link to="/admin/payment-reviews">Open reviews</Link>}</div>{overview?.pendingPayments.length ? <>{role === 'ADMIN' && <div className="dashboard-proof-preview"><img src={`${apiBaseUrl}/api/payment-proofs/${encodeURIComponent(overview.pendingPayments[0].proofId)}`} alt={`Private payment proof for ${overview.pendingPayments[0].reference}`} /><p>Authenticated preview · {overview.pendingPayments[0].reference}</p></div>}<div className="table-wrap"><table><thead><tr><th>Reference</th><th>Applicant</th><th>Event</th><th>Amount</th><th>Proof</th></tr></thead><tbody>{overview.pendingPayments.map((row) => <tr key={row.reference}><td>{row.reference}</td><td>{row.applicantName}</td><td>{row.eventName}</td><td>{money(row.payablePaise)}</td><td>{role === 'ADMIN' ? <a href={`${apiBaseUrl}/api/payment-proofs/${encodeURIComponent(row.proofId)}`} target="_blank" rel="noreferrer">View private proof</a> : 'Review restricted'}</td></tr>)}</tbody></table></div></> : <p className="dashboard-empty">{overview ? 'No pending payment reviews.' : 'Loading reviews…'}</p>}</section></div>
  </Page>;
}

const blankEvent: Event = { id: '', slug: '', name: '', festivalName: '', departmentId: '', category: 'technical', description: '', rules: [], coordinatorIds: [], fee: null, displayPrice: '', pricingMode: 'individual', published: false, date: '', startTime: '', endTime: '', venue: '', minTeamSize: 1, maxTeamSize: 1, registrationOpen: false, cancelled: false, notifyRegistrants: false, criticalUpdateNote: '' };
export function ManageEvents() {
  const { events, departments, refresh, role } = usePortal();
  const [editing, setEditing] = useState<Event | null>(null);
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('all');
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const [bannerRemoved, setBannerRemoved] = useState(false);
  const [bannerPreviewUrl, setBannerPreviewUrl] = useState('');
  const [bannerError, setBannerError] = useState('');
  const [bannerMaxBytes, setBannerMaxBytes] = useState(5 * 1024 * 1024);
  const [saving, setSaving] = useState(false);
  const editParticipationType = editing?.participationType || (editing?.pricingMode === 'team' ? 'group' : 'individual');
  const shown = events.filter((event) => (department === 'all' || event.departmentId === department) && `${event.name} ${event.festivalName}`.toLowerCase().includes(search.toLowerCase()));

  useEffect(() => {
    if (!editing || bannerRemoved) { setBannerPreviewUrl(''); return; }
    let active = true;
    let objectUrl = '';
    if (bannerFile) {
      objectUrl = URL.createObjectURL(bannerFile);
      setBannerPreviewUrl(objectUrl);
    } else if (editing.bannerUrl?.startsWith('/api/event-banners/')) {
      setBannerPreviewUrl('');
      void apiDownload(editing.bannerUrl).then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setBannerPreviewUrl(objectUrl);
      }).catch((error) => { if (active) setBannerError(errorText(error)); });
    } else {
      setBannerPreviewUrl(editing.bannerUrl ? assetUrl(editing.bannerUrl) : '');
    }
    return () => { active = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [editing?.id, editing?.bannerUrl, bannerFile, bannerRemoved]);
  useEffect(() => {
    void apiRequest<{ maxBytes: number }>('/api/event-banner-policy')
      .then((policy) => { if (Number.isFinite(policy.maxBytes) && policy.maxBytes > 0) setBannerMaxBytes(policy.maxBytes); })
      .catch(() => undefined);
  }, []);

  function openEditor(event: Event) {
    setBannerFile(null); setBannerRemoved(false); setBannerError(''); setEditing({ ...event, registrationOpen: event.eventRegistrationOpen ?? event.registrationOpen });
  }
  function chooseBanner(file?: File) {
    if (!file) return;
    const extension = file.name.toLowerCase().split('.').pop();
    if (!['jpg', 'jpeg', 'png', 'webp'].includes(extension || '')) { setBannerError('Choose a JPEG, PNG, or WebP image.'); return; }
    if (file.size > bannerMaxBytes) { setBannerError(`Banner images must be ${(bannerMaxBytes / (1024 * 1024)).toFixed(1)} MB or smaller.`); return; }
    setBannerError(''); setBannerRemoved(false); setBannerFile(file);
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!editing || saving) return;
    if (editParticipationType !== 'individual' && (!Number.isInteger(editing.minTeamSize) || !Number.isInteger(editing.maxTeamSize) || editing.minTeamSize < 2 || editing.maxTeamSize < editing.minTeamSize)) { toast.error('Group sizes must be whole numbers, start at 2, and maximum must be at least minimum.'); return; }
    setSaving(true);
    try {
      const artworkChange = bannerFile ? { file: bannerFile } : bannerRemoved ? { remove: true } : undefined;
      await service.saveEvent({ ...editing, participationType: editParticipationType }, artworkChange);
      await refresh(); setEditing(null); setBannerFile(null); setBannerRemoved(false); setBannerError(''); toast.success('Event saved');
    } catch (error) { toast.error(errorText(error)); }
    finally { setSaving(false); }
  }
  async function archive(event: Event) { try { await service.archiveEvent(event.id); await refresh(); toast.success('Event archived'); } catch (error) { toast.error(errorText(error)); } }
  async function remove(event: Event) { if (!window.confirm(`Delete ${event.name}?`)) return; try { await service.deleteEvent(event.id); await refresh(); toast.success('Event deleted'); } catch (error) { toast.error(errorText(error)); } }
  if (role !== 'ADMIN') return <Navigate to="/admin" replace />;

  return <Page title="Manage Events" action={<button className="button" onClick={() => openEditor({ ...blankEvent, departmentId: departments[0]?.id || '' })}>Add New Event</button>}>
    <div className="panel"><div className="toolbar"><input aria-label="Search events" placeholder="Search events" value={search} onChange={(e) => setSearch(e.target.value)} /><select aria-label="Department" value={department} onChange={(e) => setDepartment(e.target.value)}><option value="all">All departments</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
    <div className="table-wrap"><table className="manage-events-table"><thead><tr><th>Event Name</th><th>Festival Name</th><th>Department</th><th>Fee</th><th>Date</th><th>Venue</th><th>Status</th><th>Actions</th></tr></thead><tbody>{shown.map((event) => <tr key={event.id}><td>{event.name}</td><td>{event.festivalName}</td><td>{departmentLabel(event, departments)}</td><td>{eventFee(event)}</td><td>{event.date || 'Schedule confirmation required'}</td><td>{event.venue || 'Venue to be announced'}</td><td>{event.published ? 'Published' : 'Unpublished'} · {(event.eventRegistrationOpen ?? event.registrationOpen) ? 'Open' : 'Closed'}</td><td className="event-action-cell"><div className="row-actions"><button onClick={() => openEditor({ ...event, displayPrice: event.displayPrice || (event.fee === null ? '' : String(event.fee)) })}>Edit</button><button onClick={() => void archive(event)}>Archive</button><button onClick={() => void remove(event)}>Delete</button></div></td></tr>)}</tbody></table></div>
    {!shown.length && <p>No events found.</p>}</div>
    {editing && <div className="dialog-backdrop"><div className="dialog" role="dialog" aria-modal="true" aria-label={editing.id ? 'Edit event' : 'Add event'}><h2>{editing.id ? 'Edit Event' : 'Add Event'}</h2><form onSubmit={save}><div className="fields">
      <label>Event Name<input required value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></label>
      <label>Unique Festival Name<input required value={editing.festivalName} onChange={(e) => setEditing({ ...editing, festivalName: e.target.value })} /></label>
      <label>Department<select value={editing.departmentId} onChange={(e) => setEditing({ ...editing, departmentId: e.target.value })}>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
      <label>Category<select value={editing.category} onChange={(e) => setEditing({ ...editing, category: e.target.value as Event['category'] })}><option value="technical">Technical</option><option value="cultural">Cultural</option><option value="general">Management</option></select></label>
      <label>Description<textarea value={editing.description} onChange={(e) => setEditing({ ...editing, description: e.target.value })} /></label>
      <label>Rules and Guidelines<textarea value={editing.rules.join('\n')} onChange={(e) => setEditing({ ...editing, rules: e.target.value.split('\n').filter(Boolean) })} /></label>
      <label>{editing.pricingMode === 'team' ? 'Fixed team fee (INR)' : 'Fee per student (INR)'}<input type="number" min="0" step="0.01" value={editing.fee ?? ''} onChange={(e) => setEditing({ ...editing, fee: e.target.value === '' ? null : Number(e.target.value) })} /></label>
      <label>Price label shown to students<input type="text" maxLength={120} placeholder="₹100 per student, ₹100 per team, Free, or Contact the coordinator" value={editing.displayPrice ?? ''} onChange={(e) => setEditing({ ...editing, displayPrice: e.target.value })} /></label>
      <label>Participation Type<select value={editing.participationType || (editing.pricingMode === 'team' ? 'group' : 'individual')} onChange={(e) => { const participationType = e.target.value as NonNullable<Event['participationType']>; setEditing({ ...editing, participationType, minTeamSize: participationType === 'individual' ? 1 : Math.max(2, editing.minTeamSize), maxTeamSize: participationType === 'individual' ? 1 : Math.max(2, editing.maxTeamSize) }); }}><option value="individual">Individual</option><option value="group">Group</option><option value="individual_and_group">Individual + Group</option></select></label>
      <label>Pricing Basis<select value={editing.pricingMode} onChange={(e) => setEditing({ ...editing, pricingMode: e.target.value as Event['pricingMode'] })}><option value="individual">Per Student</option><option value="team" disabled={editParticipationType === 'individual_and_group'}>Fixed Per Team</option></select></label>
      {editParticipationType === 'individual_and_group' && <p className="muted">Mixed participation uses per-student pricing so the individual option has a clear fee. Existing fixed team fees remain unchanged until this setting is saved.</p>}
      {editParticipationType !== 'individual' && <><label>Minimum Group Size<input type="number" min="2" step="1" value={editing.minTeamSize} onChange={(e) => setEditing({ ...editing, minTeamSize: Number(e.target.value) })} /></label><label>Maximum Group Size<input type="number" min={Math.max(2, editing.minTeamSize)} step="1" value={editing.maxTeamSize} onChange={(e) => setEditing({ ...editing, maxTeamSize: Number(e.target.value) })} /></label></>}
      <label>Event Date<input type="date" value={editing.date} onChange={(e) => setEditing({ ...editing, date: e.target.value })} /></label>
      <label>Start Time<input type="time" value={editing.startTime} onChange={(e) => setEditing({ ...editing, startTime: e.target.value })} /></label>
      <label>End Time<input type="time" value={editing.endTime} onChange={(e) => setEditing({ ...editing, endTime: e.target.value })} /></label>
      <label>Venue<input value={editing.venue} onChange={(e) => setEditing({ ...editing, venue: e.target.value })} /></label>
      <section className="event-banner-manager" aria-labelledby="event-banner-heading">
        <div><h3 id="event-banner-heading">Event banner</h3><p className="muted">JPEG, PNG, or WebP · up to {(bannerMaxBytes / (1024 * 1024)).toFixed(1)} MB · optimized automatically</p></div>
        {bannerPreviewUrl && !bannerRemoved ? <img className="event-banner-preview" src={bannerPreviewUrl} alt={`${editing.name || 'Event'} banner preview`} /> : <div className="event-banner-empty">{bannerRemoved ? 'Banner will be removed when you save.' : 'No event banner selected.'}</div>}
        <label className="event-banner-drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); chooseBanner(e.dataTransfer.files[0]); }}>
          <span>{bannerFile ? bannerFile.name : 'Drop a banner image here, or choose a file'}</span>
          <input aria-label="Choose event banner" type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" onChange={(e) => chooseBanner(e.target.files?.[0])} />
        </label>
        <div className="event-banner-actions">
          {bannerFile && <button type="button" className="outline-button" onClick={() => { setBannerFile(null); setBannerError(''); }}>Cancel replacement</button>}
          {!!editing.bannerUrl && !bannerRemoved && <button type="button" className="outline-button" onClick={() => { if (window.confirm('Remove this event banner? It will be removed after you save the event.')) { setBannerRemoved(true); setBannerFile(null); setBannerError(''); } }}>Remove banner</button>}
          {bannerRemoved && <button type="button" className="outline-button" onClick={() => setBannerRemoved(false)}>Keep current banner</button>}
        </div>
        {bannerError && <p role="alert" className="error">{bannerError}</p>}
        {saving && <div className="event-banner-progress" role="status" aria-live="polite"><progress aria-label={bannerFile ? 'Uploading and optimizing banner' : 'Saving event'} />{bannerFile ? 'Uploading and optimizing banner…' : 'Saving event…'}</div>}
      </section>
      <label>Coordinator 1<textarea value={editing.coordinatorIds.join('\n')} onChange={(e) => setEditing({ ...editing, coordinatorIds: e.target.value.split('\n').filter(Boolean) })} /></label>
      <label className="checkbox-label"><input type="checkbox" checked={!!editing.cancelled} onChange={(e) => setEditing({ ...editing, cancelled: e.target.checked })} /> Event cancelled (notify approved registrants)</label>
      {editing.id && <label className="checkbox-label"><input type="checkbox" checked={!!editing.notifyRegistrants} onChange={(e) => setEditing({ ...editing, notifyRegistrants: e.target.checked })} /> Send an important update to approved registrants</label>}
      {editing.id && editing.notifyRegistrants && <label>Attendee update instructions<textarea maxLength={1000} value={editing.criticalUpdateNote || ''} onChange={(e) => setEditing({ ...editing, criticalUpdateNote: e.target.value })} /></label>}
      <label className="checkbox-label"><input type="checkbox" checked={editing.registrationOpen} onChange={(e) => setEditing({ ...editing, registrationOpen: e.target.checked })} /> Registration Open</label>
      <label className="checkbox-label"><input type="checkbox" checked={editing.published} onChange={(e) => setEditing({ ...editing, published: e.target.checked })} /> Published</label>
    </div><div className="actions"><button type="button" disabled={saving} onClick={() => { setEditing(null); setBannerFile(null); setBannerError(''); }}>Cancel</button><button className="button" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save Changes'}</button></div></form></div></div>}
  </Page>;
}

type DepartmentRegistration = { verifiedParticipantCount?: number | null; originalFeePaise?: number | null; discountPaise?: number | null; reference: string; applicantName: string; applicantEmail: string; phone: string; teamName: string | null; teamMembers: unknown; participantDetails?: unknown; participantCount?: number | null; participationMode?: 'individual' | 'team' | null; payablePaise?: number | null; pricingMode?: Event['pricingMode']; utr: string | null; status: Registration['status']; event: { id: string; name: string }; college: { name: string } };
export function Departments() {
  const { departments, events, registrations, refresh, role } = usePortal();
  const [params, setParams] = useSearchParams();
  const selected = params.get('department') || departments[0]?.id || '';
  const eventId = params.get('event') || '';
  const [rows, setRows] = useState<DepartmentRegistration[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<Department | null>(null);
  const selectedDepartment = departments.find((d) => d.id === selected);
  const selectedEvent = events.find((e) => e.id === eventId && e.departmentId === selected);
  useEffect(() => {
    if (!selected || !eventId || role === 'OPERATOR') { setRows([]); return; }
    if (import.meta.env.TEST) { setRows(registrations.filter((r) => r.eventId === eventId).map((r) => ({ reference: r.reference, applicantName: r.student.fullName, applicantEmail: r.student.email, phone: r.student.phone, teamName: r.student.teamName || null, teamMembers: r.student.teamMembers || null, participantDetails: r.student.participantDetails, participantCount: r.student.participantCount, participationMode: r.student.participationMode, utr: r.utr || null, status: r.status, event: { id: r.eventId, name: r.eventName }, college: { name: collegeName(r.student.collegeId) } }))); return; }
    let active = true; setLoading(true); setError('');
    void apiRequest<{ registrations: DepartmentRegistration[] }>(`/api/admin/departments/${encodeURIComponent(selected)}/registrations?eventId=${encodeURIComponent(eventId)}`).then((data) => { if (active) setRows(data.registrations); }).catch((cause) => { if (active) setError(errorText(cause)); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [selected, eventId, registrations, role]);
  if (role === 'OPERATOR') return <Navigate to="/admin/payment-reviews" replace />;
  function chooseDepartment(id: string) { setParams(id ? { department: id } : {}); }
  function chooseEvent(id: string) { setParams(id ? { department: selected, event: id } : { department: selected }); }
  async function exportPdf() { if (!selectedEvent) return; try { const blob = await apiDownload(`/api/admin/departments/${encodeURIComponent(selected)}/student-list.pdf?eventId=${encodeURIComponent(selectedEvent.id)}`); const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = `zeal-${selectedEvent.slug}-students.pdf`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); } catch (cause) { toast.error(errorText(cause)); } }
  async function saveDepartment(e: FormEvent) { e.preventDefault(); if (!editing) return; try { await service.saveDepartment(editing); await refresh(); setEditing(null); toast.success('Department saved'); } catch (cause) { toast.error(errorText(cause)); } }
  return <Page title="Departments" action={role === 'ADMIN' && <button className="button" onClick={() => setEditing({ id: '', name: '', coordinator: '' })}>Add Department</button>}>
    <div className="panel table-wrap"><table><thead><tr><th>Department Name</th><th>Coordinator</th><th>Events</th><th>Registrations</th><th>Actions</th></tr></thead><tbody>{departments.map((d) => <tr key={d.id}><td>{d.name}</td><td>{d.coordinator || 'To be assigned'}</td><td>{events.filter((e) => e.departmentId === d.id).length}</td><td>{registrations.filter((r) => events.some((e) => e.id === r.eventId && e.departmentId === d.id)).length}</td><td><div className="row-actions"><button onClick={() => chooseDepartment(d.id)}>View Events</button>{role === 'ADMIN' && <button onClick={() => setEditing(d)}>Edit Department</button>}</div></td></tr>)}</tbody></table></div>
    <section className="panel"><h2>Events and registrations by department</h2><select aria-label="Selected department" value={selected} onChange={(e) => chooseDepartment(e.target.value)}>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
      {selectedDepartment ? <><p>{selectedDepartment.name} · {events.filter((e) => e.departmentId === selected).length} events</p><div className="department-events">{events.filter((e) => e.departmentId === selected).map((event) => <div key={event.id} className="department-event-row"><strong>{event.name}</strong><span>{registrations.filter((r) => r.eventId === event.id).length} registrations</span><button onClick={() => chooseEvent(event.id)}>View registrations</button></div>)}</div>{!events.some((e) => e.departmentId === selected) && <p>No events in this department.</p>}</> : <p>Select a department.</p>}
    </section>
    {selectedEvent && <section className="panel"><h2>{selectedEvent.name} · Student registrations</h2><button className="outline-button" onClick={() => void exportPdf()}>Download student list PDF</button>{loading && <p role="status">Loading registrations…</p>}{error && <p role="alert" className="error">{error}</p>}{!loading && !error && !rows.length && <p>No registrations have been submitted for this event.</p>}{rows.length > 0 && <div className="table-wrap"><table><thead><tr><th>Reference</th><th>Team leader</th><th>Participation</th><th>Participants</th><th>Amount</th><th>UTR</th><th>Status</th></tr></thead><tbody>{rows.map((r) => <tr key={r.reference}><td>{r.reference}</td><td>{r.applicantName}<br />{r.applicantEmail}<br />{r.phone}<br />{r.college.name}</td><td>{r.participationMode === 'team' ? 'Group' : 'Individual'}{r.teamName ? ` · ${r.teamName}` : ''}</td><td>{Array.isArray(r.participantDetails) ? r.participantDetails.map((value) => { const person = value as Record<string, unknown>; return `${person.fullName || ''} · ${person.email || ''} · ${person.phone || ''} · ${person.collegeName || person.otherCollegeName || ''} · ${person.course || ''} / ${person.branch || ''} / ${person.year || ''}`; }).join('\n') : '—'}{r.participantCount ? <><br />Total: {r.participantCount}</> : null}</td><td>{r.payablePaise == null ? 'Fee to be announced' : `₹${(r.payablePaise / 100).toLocaleString('en-IN')}`}{r.pricingMode === 'team' ? ' fixed team fee' : ' per-student total'}{r.originalFeePaise != null && <><br />Original: {r.originalFeePaise / 100}<br />Discount: {(r.discountPaise || 0) / 100}<br />Verified participants: {r.verifiedParticipantCount ?? '?'}</>}</td><td>{r.utr || '—'}</td><td>{r.status}</td></tr>)}</tbody></table></div>}</section>}
    {editing && <div className="dialog-backdrop"><div className="dialog small" role="dialog" aria-modal="true" aria-label="Edit department"><h2>{editing.id ? 'Edit Department' : 'Add Department'}</h2><form onSubmit={saveDepartment}><label>Department Name<input required value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></label><label>Department Coordinator<input value={editing.coordinator} onChange={(e) => setEditing({ ...editing, coordinator: e.target.value })} /></label><div className="actions"><button type="button" onClick={() => setEditing(null)}>Cancel</button><button className="button" type="submit">Save Changes</button></div></form></div></div>}
  </Page>;
}

export function Registrations() {
  const { registrations, events, role } = usePortal();
  const [exporting, setExporting] = useState(false);
  const [search, setSearch] = useState('');
  if (role === 'OPERATOR') return <Navigate to="/admin/payment-reviews" replace />;
  async function downloadAll() {
    setExporting(true);
    try {
      const blob = await apiDownload('/api/admin/registrations/export.xlsx');
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `zeal-20-registrations-${new Date().toISOString().slice(0, 10)}.xlsx`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) { toast.error(errorText(cause)); }
    finally { setExporting(false); }
  }
  const matching = searchRegistrations(registrations, events, collegeName, search);
  return <Page title="Registrations" action={<button className="button" type="button" disabled={exporting} onClick={() => void downloadAll()}>{exporting ? 'Preparing export…' : 'Download All Registrations'}</button>}><section className="panel registrations-panel"><div className="registration-search"><label className="sr-only" htmlFor="registration-search">Search registrations</label><input id="registration-search" type="search" placeholder="Search by student, reference, email, phone, event, college or UTR..." value={search} onChange={(event) => setSearch(event.target.value)} />{search && <button className="outline-button" type="button" onClick={() => setSearch('')}>Clear search</button>}</div><p className="registration-result-count" aria-live="polite">{matching.length} {matching.length === 1 ? 'registration' : 'registrations'} found</p><div className="table-wrap"><table><thead><tr><th>Reference</th><th>Team leader</th><th>Participation</th><th>Other participants</th><th>Event</th><th>College</th><th>Status</th><th>Amount</th></tr></thead><tbody>{matching.map((r) => <tr key={r.reference}><td>{r.reference}</td><td>{r.student.fullName}<br />{r.student.email}<br />{r.student.phone}</td><td>{r.student.participationMode === 'team' ? 'Group' : 'Individual'}{r.student.participantCount ? ` · ${r.student.participantCount} participants` : ''}{r.student.teamName ? <><br />{r.student.teamName}</> : null}</td><td>{r.student.participantDetails?.map((member) => `${member.fullName} · ${member.email} · ${member.phone} · ${member.collegeName || member.otherCollegeName || ''} · ${member.course} / ${member.branch} / ${member.year}`).join('\n') || '—'}</td><td>{r.eventName || events.find((e) => e.id === r.eventId)?.name}</td><td>{r.student.otherCollegeName || r.student.collegeName || collegeName(r.student.collegeId)}</td><td>{r.status}{r.utr ? <><br />UTR {r.utr}</> : null}{r.proofId ? <><br />Receipt attached</> : null}</td><td><FeeBreakdown snapshot={r} participantCount={r.participantCount} /></td></tr>)}</tbody></table>{!matching.length && <p className="registration-empty">No registrations found</p>}</div></section>{role === 'HOD' && <p className="muted">Your export includes registrations in your assigned departments.</p>}</Page>;
}

export function PaymentReviews() {
  const { registrations, refresh, role } = usePortal();
  const [working, setWorking] = useState('');
  const [confirmation, setConfirmation] = useState<{ reference: string; decision: 'approved' | 'rejected' } | null>(null);
  const [proof, setProof] = useState<Registration | null>(null);
  const [proofUrl, setProofUrl] = useState('');
  const [proofError, setProofError] = useState('');
  const [proofLoading, setProofLoading] = useState(false);
  useEffect(() => () => { if (proofUrl.startsWith('blob:')) URL.revokeObjectURL(proofUrl); }, [proofUrl]);
  async function openProof(registration: Registration) {
    setProof(registration);
    setProofUrl(''); setProofError(''); setProofLoading(true);
    try {
      if (!registration.proofId) {
        if (!registration.proofPreviewUrl?.startsWith('blob:')) throw new Error('Payment proof is unavailable');
        setProofUrl(registration.proofPreviewUrl);
      } else {
        const blob = await apiDownload(`/api/payment-proofs/${encodeURIComponent(registration.proofId)}`);
        setProofUrl(URL.createObjectURL(blob));
      }
    } catch (cause) { setProofError(errorText(cause)); }
    finally { setProofLoading(false); }
  }
  async function decide() {
    if (!confirmation) return;
    const { reference, decision } = confirmation;
    setWorking(reference);
    try { await service.reviewPayment(reference, decision); await refresh(); setConfirmation(null); toast.success(`Payment ${decision}`); }
    catch (cause) { toast.error(errorText(cause)); }
    finally { setWorking(''); }
  }
  if (role === 'HOD') return <Navigate to="/admin" replace />;
  return <Page title="Payment Reviews"><div className="panel"><p className="muted">Submitted UTRs and receipts are unverified claims. Confirm the bank transaction before approving payment.</p><div className="table-wrap"><table><thead><tr><th>Reference</th><th>Student</th><th>Event</th><th>Payment amount</th><th>UTR / Transaction reference</th><th>Uploaded screenshot</th><th>Status</th><th>Actions</th></tr></thead><tbody>{registrations.filter((r) => r.status === 'pending').map((r) => <tr key={r.reference}><td>{r.reference}</td><td>{r.student.fullName}</td><td>{r.eventName}</td><td>{r.payablePaise === null ? 'Fee to be announced' : `₹${(r.payablePaise / 100).toLocaleString('en-IN')}`}</td><td><strong>{r.utr || 'No UTR'}</strong></td><td>{r.proofId || r.proofPreviewUrl ? <button className="outline-button" type="button" onClick={() => void openProof(r)}>View Receipt</button> : 'No receipt'}</td><td><span className="dashboard-status pending">{r.status}</span></td><td>{role === 'ADMIN' ? <div className="row-actions"><button disabled={working === r.reference || !r.proofPreviewUrl} onClick={() => setConfirmation({ reference: r.reference, decision: 'approved' })}>Approve Payment</button><button disabled={working === r.reference} onClick={() => setConfirmation({ reference: r.reference, decision: 'rejected' })}>Reject Payment</button></div> : 'Administrator approval required'}</td></tr>)}</tbody></table></div>{!registrations.some((r) => r.status === 'pending') && <p>No pending payment reviews.</p>}</div>
    {proof && <div className="dialog-backdrop"><div className="dialog" role="dialog" aria-modal="true" aria-label={`Payment proof ${proof.reference}`}><h2>Payment proof · {proof.reference}</h2><p>{proof.student.fullName} · {proof.eventName} · UTR {proof.utr || 'unavailable'}</p>{proofLoading && <p role="status">Loading private proof…</p>}{proofError && <p role="alert" className="error">{proofError}</p>}{proofUrl && !proofError && <img className="payment-proof-large" src={proofUrl} alt={`Uploaded payment proof for ${proof.reference}`} onError={() => setProofError('Payment proof could not be displayed.')} />}<div className="actions"><button type="button" className="outline-button" onClick={() => { setProof(null); setProofUrl(''); }}>Close</button></div></div></div>}
    {confirmation && <div className="dialog-backdrop"><div className="dialog small" role="dialog" aria-modal="true" aria-label={`Confirm ${confirmation.decision} payment`}><h2>{confirmation.decision === 'approved' ? 'Approve Payment' : 'Reject Payment'}</h2><p>Confirm {confirmation.decision} for registration {confirmation.reference}. This decision cannot be undone here.</p><div className="actions"><button type="button" onClick={() => setConfirmation(null)}>Cancel</button><button className="button" type="button" disabled={!!working} onClick={() => void decide()}>{working ? 'Saving…' : `Confirm ${confirmation.decision}`}</button></div></div></div>}
  </Page>;
}

export function AdminSettings() {
  const { refresh, role } = usePortal();
  const [value, setValue] = useState<PortalSettings>({ festivalName: 'ZEAL', edition: '25.0', startsOn: '2027-02-18', endsOn: '2027-02-19', timezone: 'Asia/Kolkata', venue: '', registrationOpensAt: '', registrationClosesAt: '', globalRegistrationOpen: true, upiId: '', paymentInstructions: '', contactEmail: '', contactPhone: '', logoAsset: '/assets/mangalmay-logo.webp', heroAsset: '/assets/hero-stage.png' });
  const [loading, setLoading] = useState(true);
  useEffect(() => { void apiRequest<PortalSettings & { qrStorageKey?: string }>('/api/settings').then((settings) => setValue({ ...settings, upiId: settings.upiId || '', paymentInstructions: settings.paymentInstructions || '', contactEmail: settings.contactEmail || '', contactPhone: settings.contactPhone || '', qrImageUrl: settings.qrStorageKey || '' })).catch((cause) => toast.error(errorText(cause))).finally(() => setLoading(false)); }, []);
  if (role !== 'ADMIN') return <Navigate to="/admin" replace />;
  async function save(e: FormEvent) { e.preventDefault(); try { const saved = await apiRequest<PortalSettings>('/api/settings', { method: 'PATCH', body: JSON.stringify({ ...value, qrStorageKey: value.qrImageUrl }) }); setValue({ ...saved, qrImageUrl: saved.qrImageUrl || value.qrImageUrl }); await refresh(); toast.success('Settings saved'); } catch (cause) { toast.error(errorText(cause)); } }
  const input = (label: string, key: keyof PortalSettings, type = 'text') => <label key={key}>{label}<input type={type} value={String(value[key] ?? '')} onChange={(e) => setValue({ ...value, [key]: e.target.value })} /></label>;
  return <Page title="Settings">{loading ? <p role="status">Loading settings…</p> : <form className="settings-form" onSubmit={save}><section className="panel"><h2>Festival identity</h2><div className="fields">{input('Festival Name', 'festivalName')}{input('Edition', 'edition')}{input('Festival Start Date', 'startsOn', 'date')}{input('Festival End Date', 'endsOn', 'date')}{input('Festival venue', 'venue')}{input('Logo asset path', 'logoAsset')}{input('Homepage banner asset path', 'heroAsset')}</div></section><section className="panel"><h2>Registration availability</h2><label className="checkbox-label"><input type="checkbox" checked={value.globalRegistrationOpen ?? true} onChange={(e) => setValue({ ...value, globalRegistrationOpen: e.target.checked })} /> Global registration is open</label><div className="fields">{input('Registration opens (IST)', 'registrationOpensAt', 'datetime-local')}{input('Registration closes (IST)', 'registrationClosesAt', 'datetime-local')}</div></section><section className="panel"><h2>Payment configuration</h2><div className="fields">{input('UPI ID', 'upiId')}{input('Payment QR asset path', 'qrImageUrl')}</div><label>Payment instructions<textarea value={value.paymentInstructions || ''} onChange={(e) => setValue({ ...value, paymentInstructions: e.target.value })} /></label></section><section className="panel"><h2>Contact</h2><div className="fields">{input('Festival email', 'contactEmail', 'email')}{input('Festival phone', 'contactPhone')}</div></section><button className="button" type="submit">Save Changes</button></form>}</Page>;
}

