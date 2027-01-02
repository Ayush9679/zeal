import { createContext, lazy, Suspense, useContext, useEffect, useState, type ReactNode } from 'react';
import { apiBaseUrl, apiRequest, setCsrfToken } from './lib/api';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { toast, Toaster } from 'sonner';
import {
  createMockPortalService,
  mockDepartments,
  mockEvents,
} from './services/mockPortalService';
import type { Department, Event, PortalSettings, Registration } from './types/portal';
import type { StudentDetailsForm } from './features/registrations/validation';
import { createApiPortalService } from './services/apiPortalService';

const HomePage = lazy(() => import('./pages/public/Public').then((module) => ({ default: module.HomePage })));
const EventsPage = lazy(() => import('./pages/public/Public').then((module) => ({ default: module.EventsPage })));
const EventDetailsPage = lazy(() => import('./pages/public/Public').then((module) => ({ default: module.EventDetailsPage })));
const NotFound = lazy(() => import('./pages/public/Public').then((module) => ({ default: module.NotFound })));
const RegisterPage = lazy(() => import('./pages/registration/Registration').then((module) => ({ default: module.RegisterPage })));
const PaymentPage = lazy(() => import('./pages/registration/Registration').then((module) => ({ default: module.PaymentPage })));
const SubmittedPage = lazy(() => import('./pages/registration/Registration').then((module) => ({ default: module.SubmittedPage })));
const StatusPage = lazy(() => import('./pages/registration/Registration').then((module) => ({ default: module.StatusPage })));
const AdminLogin = lazy(() => import('./pages/admin/Admin').then((module) => ({ default: module.AdminLogin })));
const AdminLayout = lazy(() => import('./pages/admin/Admin').then((module) => ({ default: module.AdminLayout })));
const Dashboard = lazy(() => import('./pages/admin/Admin').then((module) => ({ default: module.Dashboard })));
const ManageEvents = lazy(() => import('./pages/admin/Admin').then((module) => ({ default: module.ManageEvents })));
const Registrations = lazy(() => import('./pages/admin/Admin').then((module) => ({ default: module.Registrations })));
const PaymentReviews = lazy(() => import('./pages/admin/Admin').then((module) => ({ default: module.PaymentReviews })));
const Departments = lazy(() => import('./pages/admin/Admin').then((module) => ({ default: module.Departments })));
const AdminSettings = lazy(() => import('./pages/admin/Admin').then((module) => ({ default: module.AdminSettings })));

const queryClient = new QueryClient();
export const service = import.meta.env.TEST ? createMockPortalService() : createApiPortalService();
export type Role = 'ADMIN' | 'HOD' | 'OPERATOR';
type Store = {
  events: Event[];
  eventsLoading: boolean;
  eventsError: string | null;
  retryEvents: () => Promise<void>;
  departments: Department[];
  registrations: Registration[];
  settings: PortalSettings;
  auth: boolean;
  role: Role;
  authReady: boolean;
  setRole: (role: Role) => void;
  draft: StudentDetailsForm | null;
  latest: Registration | null;
  refresh: () => Promise<void>;
  setAuth: (x: boolean) => void;
  setDraft: (x: StudentDetailsForm | null) => void;
  setLatest: (x: Registration | null) => void;
};
const Context = createContext<Store | null>(null);
export function usePortal() {
  const value = useContext(Context);
  if (!value) throw new Error('Missing portal context');
  return value;
}
function Provider({ children }: { children: ReactNode }) {
  const [events, setEvents] = useState(import.meta.env.TEST ? mockEvents : []);
  const [eventsLoading, setEventsLoading] = useState(!import.meta.env.TEST);
  const [eventsError, setEventsError] = useState<string | null>(null);
  const [departments, setDepartments] = useState(import.meta.env.TEST ? mockDepartments : []);
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [settings, setSettings] = useState<PortalSettings>(import.meta.env.TEST
    ? { festivalName: 'ZEAL', edition: '25.0', startsOn: '2027-02-18', endsOn: '2027-02-19', timezone: 'Asia/Kolkata', upiId: '', contactEmail: 'contact@example.test', contactPhone: '+919999999999', heroAsset: '/assets/hero-stage.png', logoAsset: '/assets/mangalmay-logo.webp' }
    : { festivalName: 'ZEAL', edition: '25.0', startsOn: '2027-02-18', endsOn: '2027-02-19', timezone: 'Asia/Kolkata', upiId: '', contactEmail: '', contactPhone: '', heroAsset: '/assets/hero-stage.png', logoAsset: '/assets/mangalmay-logo.webp' });
  const [auth, setAuth] = useState(false);
  const [role, setRole] = useState<Role>('ADMIN');
  const [authReady, setAuthReady] = useState(import.meta.env.TEST);
  const [draft, setDraft] = useState<StudentDetailsForm | null>(null);
  const [latest, setLatest] = useState<Registration | null>(null);
  async function retryEvents() {
    if (!service) return;
    setEventsLoading(true);
    setEventsError(null);
    try {
      setEvents(await service.listEvents());
    } catch (error) {
      setEventsError(error instanceof Error ? error.message : 'The event catalogue could not be loaded.');
      throw error;
    } finally {
      setEventsLoading(false);
    }
  }
  async function refresh() {
    if (!service) return;
    await retryEvents();
    if (role !== 'OPERATOR') setDepartments(await service.listDepartments());
    else setDepartments([]);
    setSettings(await service.getSettings());
    if (auth || import.meta.env.TEST) {
      if (role === 'OPERATOR' && !import.meta.env.TEST) {
        const reviews = await apiRequest<{paymentProof:{id:string; registration: Registration & {applicantName:string;eventNameSnapshot:string}}}[]>('/api/payment-reviews');
        setRegistrations(reviews.map(({paymentProof:p})=>({...p.registration,eventName:p.registration.eventNameSnapshot, student:{fullName:p.registration.applicantName,email:'',phone:'',collegeId:''}, proofId:p.id, proofPreviewUrl:`${apiBaseUrl}/api/payment-proofs/${p.id}`})));
      } else setRegistrations(await service.listRegistrations());
    }
  }
  useEffect(() => {
    if (import.meta.env.TEST) return;
    apiRequest<{ user: { role: Role }; csrfToken: string }>('/api/auth/me').then(({ user, csrfToken }) => {
      setCsrfToken(csrfToken); setRole(user.role); setAuth(true);
    }).catch(() => setAuth(false)).finally(() => setAuthReady(true));
  }, []);
  useEffect(() => {
    const handleUnauthorized = () => {
      setCsrfToken('');
      setRole('ADMIN');
      setAuth(false);
    };
    window.addEventListener('zeal:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('zeal:unauthorized', handleUnauthorized);
  }, []);
  useEffect(() => {
    if (!authReady || import.meta.env.TEST) return;
    if (!auth) setRegistrations([]);
    void refresh().catch((error: Error) => { toast.error(error.message); });
  }, [auth, authReady, role]);
  return (
    <Context.Provider
      value={{
        events,
        eventsLoading,
        eventsError,
        retryEvents,
        departments,
        registrations,
        settings,
        auth,
        role, setRole, authReady,
        draft,
        latest,
        refresh,
        setAuth,
        setDraft,
        setLatest,
      }}
    >
      {children}
    </Context.Provider>
  );
}

function RouteMetadata() {
  const { pathname } = useLocation();
  const { events, settings } = usePortal();

  useEffect(() => {
    const eventSlug = pathname.match(/^\/events\/([^/]+)\/?$/)?.[1];
    const event = eventSlug ? events.find((row) => row.slug === decodeURIComponent(eventSlug)) : undefined;
    const isEventRoute = Boolean(eventSlug);
    const publicRoute = pathname === '/' || pathname === '/events' || Boolean(event?.published);
    const privateRoute = /^\/(admin|register|payment|application-submitted|application-status)(\/|$)/.test(pathname);
    const festival = `${settings.festivalName} ${settings.edition}`.trim();
    const title = event?.name
      ? `${event.name} | Mangalmay ${festival}`
      : pathname === '/events'
        ? `Explore Events | Mangalmay ${festival}`
        : pathname === '/'
          ? `Mangalmay ${festival} | Annual Festival`
          : `Mangalmay ${festival}`;
    const pageDescription = event?.description && !event.description.includes('Full details will follow')
      ? event.description
      : pathname === '/events'
        ? `Browse cultural, technical, and management events at Mangalmay ${festival}.`
        : `Explore student-run cultural, technical, and management events at Mangalmay ${festival}.`;
    const description = `${pageDescription} ZEAL 25.0 takes place 18–19 February 2027 (Asia/Kolkata).`;
    const canonicalBase = import.meta.env.VITE_PUBLIC_SITE_URL?.replace(/\/+$/, '');

    document.title = title;
    const setMeta = (selector: string, attribute: 'name' | 'property', key: string, content: string) => {
      let tag = document.head.querySelector<HTMLMetaElement>(selector);
      if (!tag) {
        tag = document.createElement('meta');
        tag.setAttribute(attribute, key);
        document.head.append(tag);
      }
      tag.content = content;
    };
    setMeta('meta[name="description"]', 'name', 'description', description);
    setMeta('meta[name="robots"]', 'name', 'robots', privateRoute || (isEventRoute && !event?.published) ? 'noindex, nofollow' : 'index, follow');
    setMeta('meta[property="og:title"]', 'property', 'og:title', title);
    setMeta('meta[property="og:description"]', 'property', 'og:description', description);

    let canonical = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (canonicalBase && publicRoute) {
      if (!canonical) {
        canonical = document.createElement('link');
        canonical.rel = 'canonical';
        document.head.append(canonical);
      }
      canonical.href = `${canonicalBase}${pathname}`;
    } else {
      canonical?.remove();
    }
  }, [events, pathname, settings.edition, settings.festivalName, settings.startsOn, settings.endsOn]);

  return null;
}

function ScrollToTop() {
  const { pathname, hash, key } = useLocation();

  useEffect(() => {
    if (hash) return;
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    document.querySelectorAll<HTMLElement>('[data-route-scroll-container]').forEach((container) => {
      container.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    });
  }, [pathname, hash, key]);

  return null;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Provider>
        <BrowserRouter>
          <RouteMetadata />
          <ScrollToTop />
          <Suspense fallback={<div className="route-loading" role="status">Loading ZEAL portal…</div>}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/events" element={<EventsPage />} />
            <Route path="/events/:slug" element={<EventDetailsPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/payment" element={<PaymentPage />} />
            <Route path="/application-submitted" element={<SubmittedPage />} />
            <Route path="/application-status" element={<StatusPage />} />
            <Route path="/admin/login" element={<AdminLogin />} />
            <Route element={<AdminLayout />}>
              <Route path="/admin" element={<Dashboard />} />
              <Route path="/admin/events" element={<ManageEvents />} />
              <Route path="/admin/registrations" element={<Registrations />} />
              <Route
                path="/admin/payment-reviews"
                element={<PaymentReviews />}
              />
              <Route path="/admin/departments" element={<Departments />} />
              <Route path="/admin/settings" element={<AdminSettings />} />
            </Route>
            <Route path="*" element={<NotFound />} />
          </Routes>
          </Suspense>
        </BrowserRouter>
        <Toaster richColors position="top-right" />
      </Provider>
    </QueryClientProvider>
  );
}
