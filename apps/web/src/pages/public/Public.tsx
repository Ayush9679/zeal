import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useParams } from 'react-router-dom';
import {
  ArrowRight,
  CalendarDays,
  Music2,
  UtensilsCrossed,
  UsersRound,
  Wrench,
  MapPin,
  Menu,
  Search,
  Phone,
  Trophy,
  X,
} from 'lucide-react';
import { service, usePortal } from '../../App';
import type { StudentCoordinatorContact } from '../../services/portalService';
import type { Event, PortalSettings } from '../../types/portal';
import { EventArtwork } from '../../components/EventArtwork';
import { EventCardSkeletonGrid } from '../../components/EventCardSkeleton';
import { assetUrl } from '../../lib/assetUrl';
import {
  coordinatorName,
  eventDate,
  eventFee,
  eventTeamSize,
  eventTime,
  eventVenue,
} from '../../lib/eventPresentation';

export const departmentName = (id: string) =>
  ({
    btech: 'B.Tech',
    bca: 'BCA',
    mba: 'MBA',
    'bba-bcom': 'BBA & B.Com',
    'ba-bed': 'B.A.B.Ed',
  })[id] ?? 'Department information pending';
function formatFestivalDate(value: string) {
  if (!value) return '';
  const date = new Date(`${value.slice(0, 10)}T00:00:00+05:30`);
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(date);
}
export function formatFestivalRange(startsOn: string, endsOn: string) {
  const start = formatFestivalDate(startsOn);
  const end = formatFestivalDate(endsOn);
  if (!start) return end || 'Dates to be announced';
  if (!end || end === start) return start;
  const startDate = new Date(`${startsOn.slice(0, 10)}T00:00:00+05:30`);
  const endDate = new Date(`${endsOn.slice(0, 10)}T00:00:00+05:30`);
  if (startDate.getUTCMonth() === endDate.getUTCMonth() && startDate.getUTCFullYear() === endDate.getUTCFullYear()) {
    const day = new Intl.DateTimeFormat('en-IN', { day: 'numeric', timeZone: 'Asia/Kolkata' });
    const monthYear = new Intl.DateTimeFormat('en-IN', { month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
    return `${day.format(startDate)}–${day.format(endDate)} ${monthYear.format(endDate)}`;
  }
  return `${start}–${end}`;
}
const festivalDescription = (settings: PortalSettings) => `Step into ${settings.festivalName} ${settings.edition}, Mangalmay’s techno-cultural festival, where innovation, creativity and talent come together. Explore exciting competitions, represent your department and register for the events that inspire you.`;
export function PublicLayout({ children }: { children: ReactNode }) {
  const { settings } = usePortal();
  const [open, setOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [studentContacts, setStudentContacts] = useState<StudentCoordinatorContact[]>([]);
  const [contactsLoading, setContactsLoading] = useState(false);
  const [contactsError, setContactsError] = useState(false);
  const [contactSearch, setContactSearch] = useState('');
  const [contactDepartment, setContactDepartment] = useState('all');
  const contactRef = useRef<HTMLDivElement>(null);
  const contactTrigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!contactOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    contactRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setContactOpen(false);
      if (event.key !== 'Tab' || !contactRef.current) return;
      const focusable = [...contactRef.current.querySelectorAll<HTMLElement>('button, a[href], input, select')];
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => { document.body.style.overflow = previousOverflow; document.removeEventListener('keydown', onKeyDown); contactTrigger.current?.focus(); };
  }, [contactOpen]);
  useEffect(() => {
    if (!contactOpen) return;
    let active = true;
    setContactsLoading(true);
    setContactsError(false);
    void service.listStudentCoordinators().then(rows => {
      if (active) setStudentContacts(rows);
    }).catch(() => {
      if (active) { setStudentContacts([]); setContactsError(true); }
    }).finally(() => { if (active) setContactsLoading(false); });
    return () => { active = false; };
  }, [contactOpen]);
  const searchText = contactSearch.trim().toLocaleLowerCase();
  const filteredContacts = studentContacts.filter(contact =>
    (contactDepartment === 'all' || contact.departmentName === contactDepartment) &&
    (!searchText || `${contact.departmentName} ${contact.eventName} ${contact.uniqueName} ${contact.coordinatorName}`.toLocaleLowerCase().includes(searchText)),
  );
  const contactDepartments = [...new Set(studentContacts.map(contact => contact.departmentName))].sort((a, b) => a.localeCompare(b));
  const contactsByDepartment = contactDepartments.flatMap(department => {
    if (contactDepartment !== 'all' && department !== contactDepartment) return [];
    const rows = filteredContacts.filter(contact => contact.departmentName === department);
    if (!rows.length) return [];
    const byEvent = new Map<string, StudentCoordinatorContact[]>();
    for (const contact of rows) {
      const key = `${contact.eventName}\u0000${contact.uniqueName}`;
      byEvent.set(key, [...(byEvent.get(key) ?? []), contact]);
    }
    return [{ department, events: [...byEvent.values()] }];
  });
  const festivalTitle = `${settings.festivalName} ${settings.edition}`.trim();
  return (
    <>
      <div className="announcement">
        {festivalTitle} · Techno-Cultural Festival · {formatFestivalRange(settings.startsOn, settings.endsOn)}
      </div>
      <header className="public-header">
        <div className="site-container header-inner">
          <Link className="brand" to="/">
            <img
              src={assetUrl(settings.logoAsset || '/assets/mangalmay-logo.webp')}
              alt="Mangalmay Group of Institutions"
            />
            <strong>Events Portal</strong>
          </Link>
          <button
            className="mobile-menu icon-button"
            aria-label="Open navigation menu"
            onClick={() => setOpen(!open)}
          >
            {open ? <X /> : <Menu />}
          </button>
          <nav
            className={open ? 'public-nav open' : 'public-nav'}
            aria-label="Main navigation"
            onClick={() => setOpen(false)}
          >
            <NavLink to="/" end>
              Home
            </NavLink>
            <NavLink to="/events">Explore Events</NavLink>
            <NavLink to="/application-status">Application Status</NavLink>
            <button ref={contactTrigger} type="button" className="nav-contact" onClick={() => { setOpen(false); setContactOpen(true); }}>Contact</button>
          </nav>
        </div>
      </header>
      {children}
      {contactOpen && <div className="contact-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setContactOpen(false); }}><aside ref={contactRef} className="contact-modal panel" role="dialog" aria-modal="true" aria-labelledby="student-coordinators-title"><button type="button" className="contact-close icon-button" aria-label="Close contact information" onClick={() => setContactOpen(false)}><X size={20} /></button><div className="contact-scroll"><section className="student-contact-section" aria-labelledby="student-coordinators-title"><h2 id="student-coordinators-title">Student Coordinators</h2><label className="contact-search-label" htmlFor="student-coordinator-search">Search event or coordinator</label><input id="student-coordinator-search" className="contact-search" type="search" placeholder="Search events, names, departments" value={contactSearch} onChange={event => setContactSearch(event.target.value)} /><label className="contact-search-label" htmlFor="student-coordinator-department">Department</label><select id="student-coordinator-department" className="contact-filter" value={contactDepartment} onChange={event => setContactDepartment(event.target.value)}><option value="all">All departments</option>{contactDepartments.map(department => <option key={department} value={department}>{department}</option>)}</select>{contactsLoading ? <p role="status">Loading student coordinators…</p> : contactsError ? <p role="alert">Student coordinator contacts are temporarily unavailable. Please try again later.</p> : contactsByDepartment.length ? contactsByDepartment.map(group => <section className="contact-department" key={group.department}><h4>{group.department}</h4>{group.events.map((eventContacts, index) => { const event = eventContacts[0]; return <article className="student-contact-event" key={`${group.department}-${event.eventName}-${event.uniqueName}-${index}`}><h5>{event.eventName}</h5>{eventContacts.map((contact, contactIndex) => { const valid = contact.contactStatus === 'verified' && Boolean(contact.phoneNumber && /^\+91[6-9]\d{9}$/.test(contact.phoneNumber)); return <p className="student-contact-row" key={`${contact.coordinatorName}-${contact.phoneNumber ?? 'pending'}-${contactIndex}`}><span className="student-contact-name">{contact.coordinatorName}</span><span className="student-contact-phone">{valid ? <a href={`tel:${contact.phoneNumber}`} aria-label={`Call ${contact.coordinatorName} at ${contact.phoneNumber}`}><Phone size={15} aria-hidden="true" />{contact.phoneNumber}</a> : <span className="contact-pending">Contact number pending verification</span>}</span></p>; })}</article>; })}</section>) : <p className="contact-empty">No student coordinators match your search.</p>}</section></div></aside></div>}
      <footer className="footer" id="contact">
        <div className="site-container footer-grid">
          <div>
            <img className="footer-logo" src={assetUrl(settings.logoAsset || '/assets/mangalmay-logo.webp')} alt="Mangalmay Group of Institutions" loading="lazy" decoding="async" />
            <p>Plot No. 8 & 9, Knowledge Park II, Greater Noida, Uttar Pradesh 201310</p>
          </div>
          <div>
            <h2>{festivalTitle}</h2>
            <p>{festivalDescription(settings)}</p>
            <p>{formatFestivalRange(settings.startsOn, settings.endsOn)} (Asia/Kolkata)</p>
          </div>
          <div>
            <h2>Quick links</h2>
            <Link to="/events">Explore events</Link>
            <Link to="/register">Student registration</Link>
            <Link to="/application-status">Application Status</Link>
          </div>
        </div>
        <div className="site-container footer-end">
          © Mangalmay Group of Institutions. All rights reserved.
        </div>
      </footer>
    </>
  );
}
function EventCard({ event }: { event: Event }) {
  const festivalLabel = event.festivalName.trim();
  const showFestivalLabel =
    festivalLabel && festivalLabel.toLocaleLowerCase() !== event.name.trim().toLocaleLowerCase();
  return (
    <article className="event-card">
      <div className="event-art-frame">
        <EventArtwork event={event} />
      </div>
      <div className="event-card-body">
        <div className="event-card-title">
          <div>
            <h3>{event.name}</h3>
            {showFestivalLabel && <p>{festivalLabel}</p>}
          </div>
        </div>
        <p className="muted">
          {event.category === 'general'
            ? 'Management'
            : event.category[0].toUpperCase() + event.category.slice(1)}
        </p>
        <div className="event-meta">
          <span>
            Entry fee<strong>{eventFee(event)}</strong>
          </span>
          <span>
            Team size<strong>{eventTeamSize(event)}</strong>
          </span>
          <span>
            Venue<strong>{eventVenue(event)}</strong>
          </span>
          <span>
            Date<strong>{eventDate(event)}</strong>
          </span>
          {event.startTime && (
            <span>
              Timing<strong>{eventTime(event)}</strong>
            </span>
          )}
        </div>
        {!event.registrationOpen && event.registrationAvailabilityMessage && <small className="muted registration-availability">{event.registrationAvailabilityMessage}</small>}
        <div className="card-actions">
          <Link className="outline-button" to={`/events/${event.slug}`}>
            View Details
          </Link>
          {event.registrationOpen ? (
            <Link className="button" to={`/register?event=${event.id}`}>
              Register
            </Link>
          ) : (
            <span className="button disabled-button" aria-disabled="true" title={event.registrationAvailabilityMessage}>
              Register
            </span>
          )}
        </div>
      </div>
    </article>
  );
}
export function EventCardsState({ events, loading, error, onRetry, empty }: {
  events: Event[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  empty: ReactNode;
}) {
  if (loading) return <EventCardSkeletonGrid />;
  if (error) return (
    <div className="event-load-error" role="alert">
      <p>Unable to load events: {error}</p>
      <button className="outline-button" type="button" onClick={onRetry}>Retry loading events</button>
    </div>
  );
  if (!events.length) return <>{empty}</>;
  return <div className="event-grid">{events.map((event) => <EventCard key={event.id} event={event} />)}</div>;
}
export function HomePage() {
  const { events, eventsLoading, eventsError, retryEvents, departments, settings } = usePortal();
  const [dept, setDept] = useState('all');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const normalizedSearch = search.trim().toLocaleLowerCase();
  const filtered = events.filter((event) =>
    event.published &&
    (dept === 'all' || event.departmentId === dept) &&
    (category === 'all' || (category === 'management' ? event.category === 'general' : event.category === category)) &&
    (!normalizedSearch || `${event.name} ${event.festivalName}`.toLocaleLowerCase().includes(normalizedSearch)),
  );
  return (
    <PublicLayout>
      <main>
        <section className="hero">
          <div className="site-container hero-grid">
            <div className="hero-copy">
              <span className="eyebrow pill">UPCOMING EDITION</span>
              <img
                className="wordmark"
                src={assetUrl('/assets/wordmark.png')}
                alt="ZEAL 25.0 — techno-cultural festival logo"
                width={1005}
                height={754}
              />
              <p className="eyebrow">TECHNO-CULTURAL FESTIVAL</p>
              <p className="hero-description">
                {festivalDescription(settings)}
              </p>
              <div className="hero-facts">
                <span>
                  <CalendarDays />
                  {settings.festivalName} {settings.edition}
                  <br />
                  {formatFestivalRange(settings.startsOn, settings.endsOn)}
                </span>
                <span>
                  <MapPin />
                  {settings.venue?.trim() || 'Festival venue to be announced'}
                </span>
              </div>
              <div className="actions">
                <Link className="button" to="/events">
                  Explore Events <ArrowRight size={16} />
                </Link>
                <a className="outline-button" href="#how-it-works">
                  How to Register
                </a>
              </div>
            </div>
            <img
              className="hero-art"
              src={assetUrl(settings.heroAsset || '/assets/hero-stage.png')}
              alt="ZEAL festival stage with crowd under purple and gold lights"
              width={1920}
              height={1080}
              fetchPriority="high"
            />
          </div>
        </section>
        <div className="site-container">
          <section className="section" id="events">
            <div className="section-heading">
              <div>
                <p className="eyebrow">THE LINEUP</p>
                <h2>Featured events</h2>
              </div>
              <div className="filter-chips">
                <span>Department</span>
                <button
                  className={dept === 'all' ? 'selected' : ''}
                  onClick={() => setDept('all')}
                >
                  All
                </button>
                {departments.map((d) => (
                  <button
                    key={d.id}
                    className={dept === d.id ? 'selected' : ''}
                    onClick={() => setDept(d.id)}
                  >
                    {d.name}
                  </button>
                ))}
              </div>
            </div>
            <div className="featured-controls">
              <label className="search-field featured-search">
                <Search size={18} aria-hidden="true" />
                <input
                  aria-label="Search featured events"
                  placeholder="Search events..."
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
                {search && (
                  <button
                    className="featured-search-clear"
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setSearch('')}
                  >
                    <X size={17} aria-hidden="true" />
                  </button>
                )}
              </label>
              <label className="featured-category">
                <span>Category</span>
                <select
                  aria-label="Featured event category"
                  value={category}
                  onChange={(event) => setCategory(event.target.value)}
                >
                  <option value="all">All Categories</option>
                  <option value="technical">Technical</option>
                  <option value="cultural">Cultural</option>
                  <option value="management">Management</option>
                </select>
              </label>
            </div>
            <EventCardsState
              events={filtered}
              loading={eventsLoading}
              error={eventsError}
              onRetry={() => { void retryEvents().catch(() => undefined); }}
              empty={<p className="featured-empty" role="status">No featured events match your filters.</p>}
            />
          </section>
          <section className="how-section" id="how-it-works">
            <div>
              <p className="eyebrow">YOUR FESTIVAL, MADE SIMPLE</p>
              <h2>How it works</h2>
            </div>
            <div className="steps">
              {[
                [
                  '1',
                  'Register online',
                  'Choose an event and submit your details.',
                ],
                [
                  '2',
                  'Payment review',
                  'Our team manually verifies payment proof.',
                ],
                [
                  '3',
                  'Application status',
                  'Track review updates with your reference.',
                ],
              ].map(([n, t, d]) => (
                <div key={n}>
                  <span>{n}</span>
                  <p>
                    <strong>{t}</strong>
                    <br />
                    {d}
                  </p>
                </div>
              ))}
            </div>
          </section>
          <section className="highlights">
            <div className="highlight-heading">
              <div>
                <p className="eyebrow">ON CAMPUS</p>
                <h2>Festival highlights</h2>
              </div>
            </div>
            <div className="highlight-grid">
              {[
                ['Live Performances', Music2],
                ['Competitions', Trophy],
                ['Workshops', Wrench],
                ['Food Stalls', UtensilsCrossed],
                ['Networking', UsersRound],
              ].map(([label, Icon]) => (
                <div key={label as string}>
                  <Icon aria-hidden="true" />
                  {label as string}
                </div>
              ))}
            </div>
          </section>
        </div>
      </main>
    </PublicLayout>
  );
}
export function EventsPage() {
  const { events, eventsLoading, eventsError, retryEvents } = usePortal();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [status, setStatus] = useState('all');
  const shown = events.filter(
    (e) =>
      e.published &&
      `${e.name} ${e.festivalName}`
        .toLowerCase()
        .includes(search.toLowerCase()) &&
      (category === 'all' ||
        (category === 'management'
          ? e.category === 'general'
          : e.category === category)) &&
      (status === 'all' ||
        (status === 'open' ? e.registrationOpen : !e.registrationOpen)),
  );
  return (
    <PublicLayout>
      <main className="site-container page">
        <h1>Explore events</h1>
        <p className="lead">Choose your next campus story.</p>
        <div className="catalog-controls">
          <label className="search-field">
            <Search size={18} />
            <input
              aria-label="Search events"
              placeholder="Search events"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <div className="filter-chips">
            {['all', 'technical', 'cultural', 'management'].map((c) => (
              <button
                key={c}
                className={category === c ? 'selected' : ''}
                onClick={() => setCategory(c)}
              >
                {c[0].toUpperCase() + c.slice(1)}
              </button>
            ))}
          </div>
          <select
            aria-label="Registration status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="all">All status</option>
            <option value="open">Open</option>
            <option value="closed">Closed</option>
          </select>
        </div>
        {!eventsLoading && !eventsError && <div className="results-bar">
          {shown.length} results{' '}
          <button
            className="text-button"
            onClick={() => {
              setSearch('');
              setCategory('all');
              setStatus('all');
            }}
          >
            Clear filters
          </button>
        </div>}
        <EventCardsState
          events={shown}
          loading={eventsLoading}
          error={eventsError}
          onRetry={() => { void retryEvents().catch(() => undefined); }}
          empty={<div className="empty">
            <Search />
            <h2>No events found</h2>
            <p>Try another search or clear the filters.</p>
          </div>}
        />
      </main>
    </PublicLayout>
  );
}
export function EventDetailsPage() {
  const { slug } = useParams();
  const { events, settings } = usePortal();
  const event = events.find((e) => e.slug === slug && e.published);
  if (!event) return <NotFound />;
  const availableRules = event.rules.filter((rule) => rule.trim() && !rule.includes('Official event rules will be published before registration opens.'));
  return (
    <PublicLayout>
      <main className="site-container page">
        <Link className="back-link" to="/events">
          ← Explore events
        </Link>
        <div className="detail-heading">
          <div>
            <span className="badge">{event.departmentName?.trim() || departmentName(event.departmentId)}</span>
            <h1>{event.name}</h1>
            <p className="lead">{event.festivalName} · {settings.festivalName} {settings.edition}</p>
          </div>
          <span className="badge">
            {event.registrationOpen
              ? 'Registration open'
              : 'Registration closed'}
          </span>
        </div>
        <div className="detail-grid">
          <div>
            <EventArtwork event={event} />
            <section className="panel">
              <h2>About the event</h2>
              <p>{event.description.trim() && !event.description.includes('Full details will follow the approved catalogue.') ? event.description : 'Event details will be announced soon.'}</p>
              {availableRules.length > 0 && (
                <>
                  <h2>Rules and guidelines</h2>
                  {availableRules.map((rule) => <p key={rule}>• {rule}</p>)}
                </>
              )}
              <h2>Event coordinators</h2>
              <p>
                {event.coordinatorIds.length
                  ? event.coordinatorIds.map(coordinatorName).join(', ')
                  : 'To be announced'}
              </p>
            </section>
          </div>
          <aside className="panel detail-summary">
            <h2>Registration summary</h2>
            <dl>
              <dt>Entry fee</dt>
              <dd>{eventFee(event)}</dd>
              <dt>Team size</dt>
              <dd>{eventTeamSize(event)}</dd>
              <dt>Date</dt>
              <dd>{eventDate(event)}</dd>
              <dt>Timing</dt>
              <dd>{eventTime(event)}</dd>
              <dt>Venue</dt>
              <dd>{eventVenue(event)}</dd>
            </dl>
            {event.registrationOpen ? (
              <Link className="button full" to={`/register?event=${event.id}`}>
                Register Now <ArrowRight size={16} />
              </Link>
            ) : (
              <span
                className="button full disabled-button"
                aria-disabled="true"
              >
                Registration closed
              </span>
            )}
          </aside>
        </div>
      </main>
    </PublicLayout>
  );
}
export function NotFound() {
  return (
    <PublicLayout>
      <main className="site-container page centered">
        <h1>Page not found</h1>
        <p>The page you requested is not available.</p>
        <Link className="button" to="/">
          Back to home
        </Link>
      </main>
    </PublicLayout>
  );
}

