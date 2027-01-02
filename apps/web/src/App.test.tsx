import {
  render,
  screen,
  fireEvent,
  waitFor,
  within,
  act,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { App, service } from './App';
import { mockEvents } from './services/mockPortalService';
import { EventCardsState } from './pages/public/Public';
import { ApiRequestError } from './lib/api';
import type { Event, Registration } from './types/portal';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function settleRoute() {
  await waitFor(() => expect(document.querySelector('.route-loading')).toBeNull(), { timeout: 5000 });
}
describe('application', () => {
  it('sets public page metadata and keeps transactional routes out of indexing', async () => {
    window.history.pushState({}, '', '/');
    render(<App />);
    await settleRoute();
    await waitFor(() => expect(document.title).toBe('Mangalmay ZEAL 25.0 | Annual Festival'));
    expect(document.querySelector('meta[name="description"]')?.getAttribute('content')).toContain('Mangalmay ZEAL 25.0');
    expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('index, follow');
    expect(document.querySelector('link[rel="canonical"]')).toBeNull();

    cleanup();
    window.history.pushState({}, '', '/register');
    render(<App />);
    await settleRoute();
    await waitFor(() => expect(document.querySelector('meta[name="robots"]')?.getAttribute('content')).toBe('noindex, nofollow'));
  });

  it('renders the home route', async () => {
    window.history.pushState({}, '', '/');
    render(<App />);
    await settleRoute();
    expect(screen.getByAltText('ZEAL 25.0 — techno-cultural festival logo')).toBeInTheDocument();
  });
  it('shows the full searchable college list and switches Mangalmay, external, and Others fields', async () => {
    window.history.pushState({}, '', `/register?event=${mockEvents[0].id}`);
    render(<App />);
    await settleRoute();
    const selector = await screen.findByRole('combobox', { name: 'College / Institution' });
    const options = within(selector).getAllByRole('option');
    expect(options[0]).toHaveTextContent('Select your college/institution');
    expect(options[1]).toHaveTextContent('Mangalmay Group of Institutions');
    expect(options.at(-1)).toHaveTextContent('Others');
    expect(options).toHaveLength(56);
    fireEvent.change(selector, { target: { value: 'mangalmay-group-of-institutions' } });
    expect(screen.getByLabelText('College ID Barcode')).toBeInTheDocument();
    fireEvent.change(selector, { target: { value: 'amity-university' } });
    expect(screen.queryByLabelText('College ID Barcode')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Enter your college/institution name')).not.toBeInTheDocument();
    fireEvent.change(selector, { target: { value: 'others' } });
    expect(screen.getByLabelText('Enter your college/institution name')).toBeRequired();
    expect(screen.queryByLabelText('College ID Barcode')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Search colleges')).not.toBeInTheDocument();
    expect(within(selector).getByRole('option', { name: 'Amity University' })).toBeInTheDocument();
    expect(within(selector).getByRole('option', { name: 'Bennett University' })).toBeInTheDocument();
  });
  it('switches mixed participation forms without retaining hidden group details', async () => {
    const fixture: Event = { id: 'participation-ui-test', slug: 'participation-ui-test', name: 'Participation UI Test', festivalName: 'ZEAL', departmentId: 'btech', category: 'general', description: '', rules: [], coordinatorIds: [], fee: 50, pricingMode: 'individual', participationType: 'individual_and_group', published: true, date: '', startTime: '', endTime: '', venue: 'Campus', minTeamSize: 2, maxTeamSize: 3, registrationOpen: true };
    mockEvents.push(fixture);
    try {
      window.history.pushState({}, '', '/register?event=participation-ui-test');
      render(<App />);
      await settleRoute();
      expect(screen.queryByLabelText('Team name')).not.toBeInTheDocument();
      const mode = screen.getByRole('combobox', { name: 'Participation mode' });
      fireEvent.change(mode, { target: { value: 'team' } });
      expect(screen.getByLabelText('Team name')).toBeInTheDocument();
      expect(screen.getByRole('combobox', { name: 'Total participants (including team leader)' })).toHaveValue('2');
      fireEvent.change(screen.getByRole('combobox', { name: 'Total participants (including team leader)' }), { target: { value: '3' } });
      const participantTwo = await screen.findByRole('group', { name: 'Participant 2' });
      const memberName = within(participantTwo).getByLabelText('Full Name');
      fireEvent.change(memberName, { target: { value: 'Stale Member' } });
      fireEvent.change(mode, { target: { value: 'individual' } });
      expect(screen.queryByRole('group', { name: 'Participant 2' })).not.toBeInTheDocument();
      fireEvent.change(mode, { target: { value: 'team' } });
      const resetParticipant = await screen.findByRole('group', { name: 'Participant 2' });
      expect(within(resetParticipant).getByLabelText('Full Name')).toHaveValue('');
    } finally {
      mockEvents.splice(mockEvents.indexOf(fixture), 1);
      cleanup();
    }
  });
  it('updates group sizes when switching events and identifies the first participant as leader', async () => {
    const base: Event = { id: 'group-large', slug: 'group-large', name: 'Large Group Test', festivalName: 'ZEAL', departmentId: 'btech', category: 'general', description: '', rules: [], coordinatorIds: [], fee: 50, pricingMode: 'individual', participationType: 'group', published: true, date: '', startTime: '', endTime: '', venue: 'Campus', minTeamSize: 3, maxTeamSize: 4, registrationOpen: true };
    const small: Event = { ...base, id: 'group-small', slug: 'group-small', name: 'Small Group Test', minTeamSize: 2, maxTeamSize: 2 };
    mockEvents.push(base, small);
    try {
      window.history.pushState({}, '', '/register?event=group-large');
      render(<App />);
      await settleRoute();
      const size = await screen.findByRole('combobox', { name: 'Total participants (including team leader)' });
      expect(size).toHaveValue('3');
      expect(screen.queryByLabelText('Participation mode')).not.toBeInTheDocument();
      fireEvent.change(screen.getAllByLabelText('Full Name')[0], { target: { value: 'Leader Name' } });
      expect(screen.getByText(/Leader Name/)).toBeInTheDocument();
      expect(screen.getByRole('group', { name: 'Participant 3' })).toBeInTheDocument();
      fireEvent.change(screen.getByRole('combobox', { name: 'Selected Event' }), { target: { value: 'group-small' } });
      await waitFor(() => expect(screen.getByRole('combobox', { name: 'Total participants (including team leader)' })).toHaveValue('2'));
      expect(screen.queryByRole('group', { name: 'Participant 3' })).not.toBeInTheDocument();
    } finally {
      mockEvents.splice(mockEvents.indexOf(base), 1);
      mockEvents.splice(mockEvents.indexOf(small), 1);
    }
  });
  it('carries a mixed group price from registration into the payment summary', async () => {
    const fixture: Event = { id: 'payment-group-test', slug: 'payment-group-test', name: 'Payment Group Test', festivalName: 'ZEAL', departmentId: 'btech', category: 'general', description: '', rules: [], coordinatorIds: [], fee: 50, pricingMode: 'individual', participationType: 'group', published: true, date: '', startTime: '', endTime: '', venue: 'Campus', minTeamSize: 2, maxTeamSize: 4, registrationOpen: true };
    mockEvents.push(fixture);
    try {
      window.history.pushState({}, '', '/register?event=payment-group-test');
      render(<App />);
      await settleRoute();
      fireEvent.change(screen.getAllByLabelText('Full Name')[0], { target: { value: 'Team Leader' } });
      fireEvent.change(screen.getAllByLabelText('Email Address')[0], { target: { value: 'leader@example.test' } });
      fireEvent.change(screen.getAllByLabelText('Mobile Number')[0], { target: { value: '9999999999' } });
      fireEvent.change(screen.getAllByRole('combobox', { name: 'College / Institution' })[0], { target: { value: 'mangalmay-group-of-institutions' } });
      fireEvent.change(screen.getByLabelText('Team name'), { target: { value: 'Test Team' } });
      fireEvent.change(screen.getByRole('textbox', { name: 'College ID Barcode' }), { target: { value: 'MGI-TEST-1001' } });
      fireEvent.click(screen.getByRole('button', { name: 'Verify barcode' }));
      expect(await screen.findByText('Barcode verified')).toBeInTheDocument();
      const member = screen.getByRole('group', { name: 'Participant 2' });
      expect(within(member).getAllByRole('combobox', { name: 'College / Institution' })).toHaveLength(1);
      expect(within(member).queryByLabelText('Search colleges')).not.toBeInTheDocument();
      fireEvent.change(within(member).getByLabelText('Full Name'), { target: { value: 'Team Member' } });
      fireEvent.change(within(member).getByLabelText('Email Address'), { target: { value: 'member@example.test' } });
      fireEvent.change(within(member).getByLabelText('Mobile Number'), { target: { value: '9999999998' } });
      fireEvent.change(within(member).getByLabelText('College / Institution'), { target: { value: 'mangalmay-group-of-institutions' } });
      fireEvent.change(within(member).getByLabelText('College ID Barcode'), { target: { value: 'MGI-TEST-1002' } });
      fireEvent.click(within(member).getByRole('button', { name: 'Verify barcode' }));
      expect(await within(member).findByText('Barcode verified')).toBeInTheDocument();
      expect(screen.getByText('Payable amount').nextElementSibling).toHaveTextContent('\u20b950');
      fireEvent.change(within(member).getByLabelText('College / Institution'), { target: { value: 'others' } });
      fireEvent.change(within(member).getByLabelText('Enter your college/institution name'), { target: { value: 'Amity University' } });
      expect(within(member).queryByLabelText('College ID Barcode')).not.toBeInTheDocument();
      expect(screen.getByText('Payable amount').nextElementSibling).toHaveTextContent('\u20b975');
      expect(within(member).queryByLabelText('Course')).not.toBeInTheDocument();
      expect(within(member).queryByLabelText('Branch')).not.toBeInTheDocument();
      expect(within(member).queryByLabelText('Year')).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /Continue to Payment/ }));
      expect(await screen.findByText('PAYMENT SUMMARY')).toBeInTheDocument();
      const summary = screen.getByText('PAYMENT SUMMARY').closest('aside')!;
      expect(within(summary).getByText('\u20b975')).toBeInTheDocument();
      expect(within(summary).getByText('Verified Mangalmay participants')).toBeInTheDocument();
    } finally {
      mockEvents.splice(mockEvents.indexOf(fixture), 1);
    }
  });
  it('keeps fixed-team pricing when an additional member verifies a barcode', async () => {
    const fixture: Event = { id: 'fixed-team-test', slug: 'fixed-team-test', name: 'Fixed Team Test', festivalName: 'ZEAL', departmentId: 'btech', category: 'general', description: '', rules: [], coordinatorIds: [], fee: 50, pricingMode: 'team', participationType: 'group', published: true, date: '', startTime: '', endTime: '', venue: 'Campus', minTeamSize: 2, maxTeamSize: 3, registrationOpen: true };
    mockEvents.push(fixture);
    try {
      window.history.pushState({}, '', '/register?event=fixed-team-test');
      render(<App />);
      await settleRoute();
      const member = await screen.findByRole('group', { name: 'Participant 2' });
      fireEvent.change(within(member).getByLabelText('College / Institution'), { target: { value: 'mangalmay-group-of-institutions' } });
      expect(within(member).getByText('For fixed team fees, only the team leader can receive a discount.')).toBeInTheDocument();
      fireEvent.change(within(member).getByLabelText('College ID Barcode'), { target: { value: 'MGI-TEST-1002' } });
      fireEvent.click(within(member).getByRole('button', { name: 'Verify barcode' }));
      expect(await within(member).findByText('Barcode verified')).toBeInTheDocument();
      expect(screen.getByText('Payable amount').nextElementSibling).toHaveTextContent('\u20b950');
    } finally {
      mockEvents.splice(mockEvents.indexOf(fixture), 1);
    }
  });
  it('opens the student coordinator drawer without navigation or general contact details', async () => {
    window.history.pushState({}, '', '/');
    render(<App />);
    await settleRoute();
    const before = window.location.pathname;
    fireEvent.click(screen.getByRole('button', { name: 'Contact' }));
    expect(window.location.pathname).toBe(before);
    expect(screen.getByRole('dialog', { name: 'Student Coordinators' })).toBeInTheDocument();
    expect(document.body.style.overflow).toBe('hidden');
    expect(screen.getByRole('heading', { name: 'Student Coordinators', level: 2 })).toBeInTheDocument();
    expect(screen.queryByText('FESTIVAL CONTACT')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Contact us' })).not.toBeInTheDocument();
    expect(screen.queryByText('Mr. Abhishek Sharma')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'contact@example.test' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '+919999999999' })).not.toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(document.body.style.overflow).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Contact' }));
    fireEvent.mouseDown(screen.getByRole('dialog').parentElement!);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it('searches coordinator details and only links verified Indian mobile numbers', async () => {
    vi.spyOn(service, 'listStudentCoordinators').mockResolvedValue([
      { departmentName: 'B.Tech', eventName: 'Coding', uniqueName: 'CODE STORM', coordinatorName: 'Arpit Dubey', phoneNumber: '+916005519773', contactStatus: 'verified' },
      { departmentName: 'BCA', eventName: 'Quiz Competition', uniqueName: 'TechnoQuiz', coordinatorName: 'Krishna-Yadav', phoneNumber: null, contactStatus: 'pending_verification' },
    ]);
    window.history.pushState({}, '', '/');
    render(<App />);
    await settleRoute();
    fireEvent.click(screen.getByRole('button', { name: 'Contact' }));
    const callLink = await screen.findByRole('link', { name: 'Call Arpit Dubey at +916005519773' });
    expect(callLink).toHaveAttribute('href', 'tel:+916005519773');
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search event or coordinator' }), { target: { value: 'technoquiz' } });
    expect(await screen.findByText('Krishna-Yadav')).toBeInTheDocument();
    expect(screen.getByText('Contact number pending verification')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Call Krishna-Yadav/ })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search event or coordinator' }), { target: { value: 'no such coordinator' } });
    expect(screen.getByText('No student coordinators match your search.')).toBeInTheDocument();
  });
  it('shows a recoverable message when the coordinator API fails', async () => {
    vi.spyOn(service, 'listStudentCoordinators').mockRejectedValue(new Error('network unavailable'));
    window.history.pushState({}, '', '/');
    render(<App />);
    await settleRoute();
    fireEvent.click(screen.getByRole('button', { name: 'Contact' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Student coordinator contacts are temporarily unavailable');
  });
  it('hides admin entry points on public desktop and mobile navigation while preserving direct login', async () => {
    window.history.pushState({}, '', '/');
    render(<App />);
    await settleRoute();
    expect(screen.queryByRole('link', { name: /admin login/i })).not.toBeInTheDocument();
    expect(document.querySelector('footer a[href="/admin/login"]')).toBeNull();
    fireEvent.click(document.querySelector<HTMLButtonElement>('.mobile-menu')!);
    const publicNavigation = screen.getByRole('navigation', { name: 'Main navigation' });
    expect(publicNavigation).toHaveClass('open');
    expect(publicNavigation.querySelector('a[href^="/admin"]')).toBeNull();
    cleanup();
    window.history.pushState({}, '', '/admin/login');
    render(<App />);
    await settleRoute();
    expect(await screen.findByRole('textbox', { name: 'Email' })).toBeInTheDocument();
  });
  it('opens Application Status from navigation and supports direct entry and back navigation', async () => {
    window.history.pushState({}, '', '/');
    const view = render(<App />);
    await settleRoute();
    const statusLink = screen.getByRole('navigation', { name: 'Main navigation' }).querySelector('a[href="/application-status"]');
    expect(statusLink).toHaveTextContent('Application Status');
    fireEvent.click(statusLink!);
    await screen.findByRole('textbox', { name: 'Registration reference' });
    expect(window.location.pathname).toBe('/application-status');
    expect(screen.getByRole('textbox', { name: 'Registration reference' })).toBeInTheDocument();
    view.unmount();
    render(<App />);
    await settleRoute();
    expect(screen.getByRole('textbox', { name: 'Registration reference' })).toBeInTheDocument();
    window.history.pushState({}, '', '/');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(await screen.findByRole('heading', { name: 'Festival highlights' })).toBeInTheDocument();
  });
  it('renders configured festival dates in the announcement', async () => {
    window.history.pushState({}, '', '/');
    const { container } = render(<App />);
    await settleRoute();
    expect(container.querySelector('.announcement')?.textContent).toContain('18–19 February 2027');
  });
  it('filters featured events by name or festival name, category, and department together', async () => {
    window.history.pushState({}, '', '/');
    const { container } = render(<App />);
    await settleRoute();

    const search = screen.getByRole('textbox', { name: 'Search featured events' });
    const category = screen.getByRole('combobox', { name: 'Featured event category' });
    expect(search).toHaveAttribute('placeholder', 'Search events...');
    expect(within(category).getAllByRole('option').map((option) => option.textContent)).toEqual([
      'All Categories', 'Technical', 'Cultural', 'Management',
    ]);
    expect(container.querySelector('.event-grid .event-card h3')).toHaveTextContent('Turbo AI Challenge');

    fireEvent.change(search, { target: { value: 'robo race' } });
    expect(screen.getByRole('heading', { name: 'Robo Race' })).toBeInTheDocument();
    expect(container.querySelectorAll('.event-grid .event-card')).toHaveLength(1);
    fireEvent.change(search, { target: { value: 'sPeEdBoT' } });
    expect(screen.getByRole('heading', { name: 'Robo Race' })).toBeInTheDocument();
    expect(container.querySelectorAll('.event-grid .event-card')).toHaveLength(1);

    fireEvent.change(category, { target: { value: 'technical' } });
    fireEvent.click(screen.getByRole('button', { name: 'B.Tech' }));
    expect(container.querySelectorAll('.event-grid .event-card')).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Robo Race' })).toBeInTheDocument();

    fireEvent.change(search, { target: { value: 'nothing matches this' } });
    expect(screen.getByRole('status')).toHaveTextContent('No featured events match your filters.');
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(search).toHaveValue('');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
  it('maps Management to general events while retaining featured order when filters are inactive', async () => {
    window.history.pushState({}, '', '/');
    const { container } = render(<App />);
    await settleRoute();
    const category = screen.getByRole('combobox', { name: 'Featured event category' });

    expect([...container.querySelectorAll('.event-grid .event-card h3')].slice(0, 2).map((heading) => heading.textContent)).toEqual([
      'Turbo AI Challenge', 'INNO Quest',
    ]);
    fireEvent.change(category, { target: { value: 'management' } });
    expect(screen.getByRole('heading', { name: 'INNO Quest' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Turbo AI Challenge' })).not.toBeInTheDocument();
  });
  it('shows event skeletons during a delayed load, then shows cards, empty results, and retryable failures', async () => {
    const retry = vi.fn();
    const view = render(<MemoryRouter><EventCardsState events={[]} loading error={null} onRetry={retry} empty={<p>No events found</p>} /></MemoryRouter>);
    expect(screen.getByRole('status', { name: 'Loading events' })).toBeInTheDocument();
    expect(view.container.querySelectorAll('.event-card-skeleton')).toHaveLength(8);
    expect(view.container.querySelector('.event-skeleton-grid button')).toBeNull();
    expect(screen.queryByText('No events found')).not.toBeInTheDocument();

    view.rerender(<MemoryRouter><EventCardsState events={[mockEvents[0]]} loading={false} error={null} onRetry={retry} empty={<p>No events found</p>} /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Turbo AI Challenge' })).toBeInTheDocument();
    expect(view.container.querySelectorAll('.event-card-skeleton')).toHaveLength(0);

    view.rerender(<MemoryRouter><EventCardsState events={[]} loading={false} error={null} onRetry={retry} empty={<p>No events found</p>} /></MemoryRouter>);
    expect(screen.getByText('No events found')).toBeInTheDocument();
    view.rerender(<MemoryRouter><EventCardsState events={[]} loading={false} error="The catalogue request failed." onRetry={retry} empty={<p>No events found</p>} /></MemoryRouter>);
    expect(screen.getByRole('alert')).toHaveTextContent('The catalogue request failed.');
    expect(screen.queryByText('No events found')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry loading events' }));
    expect(retry).toHaveBeenCalledOnce();
  });
  it('locks payment submission synchronously and navigates once with the authoritative reference', async () => {
    const fixture: Event = { ...mockEvents[0], id: 'submit-lock-test', slug: 'submit-lock-test', name: 'Submit Lock Test', festivalName: 'ZEAL', fee: 0, participationType: 'individual' };
    mockEvents.push(fixture);
    let resolveSubmission!: (registration: Registration) => void;
    const pending = new Promise<Registration>((resolve) => { resolveSubmission = resolve; });
    const submit = vi.spyOn(service, 'submitRegistration').mockReturnValue(pending);
    try {
      window.history.pushState({}, '', '/register?event=submit-lock-test');
      render(<App />);
      await settleRoute();
      fireEvent.change(screen.getByLabelText('Full Name'), { target: { value: 'Sample Applicant' } });
      fireEvent.change(screen.getByLabelText('Email Address'), { target: { value: 'sample@example.test' } });
      fireEvent.change(screen.getByLabelText('Mobile Number'), { target: { value: '9999999999' } });
      fireEvent.change(screen.getByRole('combobox', { name: 'College / Institution' }), { target: { value: 'amity-university' } });
      fireEvent.click(screen.getByRole('button', { name: /Continue to Payment/ }));
      await screen.findByText('PAYMENT SUMMARY');
      const submitButton = screen.getByRole('button', { name: 'Submit Application' });
      const paymentForm = submitButton.closest('form')!;
      fireEvent.submit(paymentForm);
      fireEvent.submit(paymentForm);

      await waitFor(() => expect(submit).toHaveBeenCalledOnce());
      expect(screen.getByRole('button', { name: /Submitting Application/ })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
      expect(screen.getByLabelText('UTR / Transaction Reference Number')).toBeDisabled();
      expect([...paymentForm.querySelectorAll<HTMLInputElement>('input[type="file"]')].every((input) => input.disabled)).toBe(true);
      expect(screen.getByRole('status')).toHaveTextContent('Do not refresh or close this page');

      await act(async () => resolveSubmission({
        reference: 'Z25-AUTHORITATIVE-123', eventId: fixture.id, eventName: fixture.name,
        student: { fullName: 'Sample Applicant', email: 'sample@example.test', phone: '9999999999', collegeId: 'amity-university' },
        idVerified: false, originalFeePaise: 0, discountPaise: 0, payablePaise: 0,
        pricingMode: 'individual', status: 'pending', submittedAt: '2027-01-02T00:00:00.000Z',
      }));
      expect(await screen.findByRole('heading', { name: 'Application Submitted' })).toBeInTheDocument();
      expect(screen.getByText('Z25-AUTHORITATIVE-123')).toBeInTheDocument();
    } finally {
      mockEvents.splice(mockEvents.indexOf(fixture), 1);
      submit.mockRestore();
    }
  });
  it('preserves payment details after deterministic failure and safely retries an uncommitted uncertain request with the same key', async () => {
    const fixture: Event = { ...mockEvents[0], id: 'submit-recovery-test', slug: 'submit-recovery-test', name: 'Submit Recovery Test', festivalName: 'ZEAL', fee: 0, participationType: 'individual' };
    mockEvents.push(fixture);
    const submit = vi.spyOn(service, 'submitRegistration');
    try {
      window.history.pushState({}, '', '/register?event=submit-recovery-test');
      render(<App />);
      await settleRoute();
      fireEvent.change(screen.getByLabelText('Full Name'), { target: { value: 'Sample Applicant' } });
      fireEvent.change(screen.getByLabelText('Email Address'), { target: { value: 'sample@example.test' } });
      fireEvent.change(screen.getByLabelText('Mobile Number'), { target: { value: '9999999999' } });
      fireEvent.change(screen.getByRole('combobox', { name: 'College / Institution' }), { target: { value: 'amity-university' } });
      fireEvent.click(screen.getByRole('button', { name: /Continue to Payment/ }));
      await screen.findByText('PAYMENT SUMMARY');
      const utr = screen.getByLabelText('UTR / Transaction Reference Number');
      fireEvent.change(utr, { target: { value: 'SAFE-RETRY-UTR' } });

      submit.mockRejectedValueOnce(new ApiRequestError('College could not be found.', 'http', 400));
      fireEvent.click(screen.getByRole('button', { name: 'Submit Application' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('College could not be found.');
      expect(utr).toHaveValue('SAFE-RETRY-UTR');
      expect(screen.getByRole('button', { name: 'Submit Application' })).toBeEnabled();

      const status = vi.spyOn(service, 'getRegistrationAttemptStatus').mockResolvedValue({ status: 'not_found' });
      submit.mockRejectedValueOnce(new ApiRequestError('Network failed.', 'network'));
      fireEvent.click(screen.getByRole('button', { name: 'Submit Application' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('You can safely retry');
      expect(screen.getByRole('button', { name: 'Submit Application' })).toBeEnabled();
      expect(submit).toHaveBeenCalledTimes(2);
      const uncertainKey = submit.mock.calls[1]?.[3]?.idempotencyKey;
      expect(uncertainKey).toMatch(/^[a-f0-9]{32}$/);
      status.mockRestore();
      submit.mockRejectedValueOnce(new ApiRequestError('Retry details were rejected.', 'http', 400));
      fireEvent.click(screen.getByRole('button', { name: 'Submit Application' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('Retry details were rejected.');
      expect(submit.mock.calls[2]?.[3]?.idempotencyKey).toBe(uncertainKey);
      submit.mockResolvedValueOnce({
        reference: 'Z25-RETRIED-456', eventId: fixture.id, eventName: fixture.name,
        student: { fullName: 'Sample Applicant', email: 'sample@example.test', phone: '9999999999', collegeId: 'amity-university' },
        idVerified: false, originalFeePaise: 0, discountPaise: 0, payablePaise: 0,
        pricingMode: 'individual', status: 'pending', submittedAt: '2027-01-02T00:00:00.000Z',
      });
      fireEvent.click(screen.getByRole('button', { name: 'Submit Application' }));
      await screen.findByRole('heading', { name: 'Application Submitted' });
      expect(submit.mock.calls[3]?.[3]?.idempotencyKey).toBe(uncertainKey);
      expect(screen.getByText('Z25-RETRIED-456')).toBeInTheDocument();
    } finally {
      mockEvents.splice(mockEvents.indexOf(fixture), 1);
      submit.mockRestore();
    }
  });
  it('retains the attempt key when a reloaded payment page initially finds no committed registration', async () => {
    const storageKey = 'zeal.registration-attempt.v1';
    const key = 'a'.repeat(32);
    window.sessionStorage.setItem(storageKey, key);
    const status = vi.spyOn(service, 'getRegistrationAttemptStatus')
      .mockResolvedValueOnce({ status: 'not_found' })
      .mockResolvedValueOnce({ status: 'completed', reference: 'Z25-RECOVERED-790' });
    try {
      window.history.pushState({}, '', '/payment');
      render(<App />);
      expect(await screen.findByText(/previous request may still be in progress/i)).toBeInTheDocument();
      expect(window.sessionStorage.getItem(storageKey)).toBe(key);
      fireEvent.click(screen.getByRole('button', { name: 'Check Submission Status' }));
      expect(await screen.findByText('Z25-RECOVERED-790')).toBeInTheDocument();
      expect(status.mock.calls).toEqual([[key], [key]]);
      expect(window.sessionStorage.getItem(storageKey)).toBeNull();
    } finally {
      status.mockRestore();
      window.sessionStorage.removeItem(storageKey);
    }
  });
  it('shows a recovered authoritative reference after a page reload', async () => {
    window.history.pushState({}, '', '/application-submitted?reference=Z25-RECOVERED-789');
    render(<App />);
    await settleRoute();
    expect(await screen.findByRole('heading', { name: 'Application Submitted' })).toBeInTheDocument();
    expect(screen.getByText('Z25-RECOVERED-789')).toBeInTheDocument();
  });
  it('filters the catalogue by search without a department filter', async () => {
    window.history.pushState({}, '', '/events');
    const { container } = render(<App />);
    await settleRoute();
    expect(screen.queryByRole('combobox', { name: 'Department' })).not.toBeInTheDocument();
    expect(container.querySelectorAll('.event-card-title .badge')).toHaveLength(0);
    expect(screen.getByRole('combobox', { name: 'Registration status' })).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search events' }), {
      target: { value: 'Robo' },
    });
    expect(screen.getByText('1 results')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Robo Race' }),
    ).toBeInTheDocument();
  }, 15000);
  it('keeps catalogue cards and an empty state when search has two or no matches', async () => {
    window.history.pushState({}, '', '/events');
    const { container } = render(<App />);
    await settleRoute();
    const search = screen.getByRole('textbox', { name: 'Search events' });
    fireEvent.change(search, { target: { value: 'Dance Competition' } });
    expect(screen.getByText('2 results')).toBeInTheDocument();
    expect(container.querySelectorAll('.event-grid .event-card')).toHaveLength(2);
    fireEvent.change(search, { target: { value: 'No matching ZEAL event' } });
    expect(screen.getByText('0 results')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'No events found' })).toBeInTheDocument();
  });
  it('keeps the same card grid for all results and a single search match', async () => {
    window.history.pushState({}, '', '/events');
    const { container } = render(<App />);
    await settleRoute();
    const grid = container.querySelector('.event-grid')!;
    expect(grid.querySelectorAll('.event-card').length).toBeGreaterThan(4);
    fireEvent.change(screen.getByRole('textbox', { name: 'Search events' }), { target: { value: 'Robo Race' } });
    expect(screen.getByText('1 results')).toBeInTheDocument();
    expect(grid.querySelectorAll('.event-card')).toHaveLength(1);
  });
  it('places the submitted check icon in its centered frame', async () => {
    window.history.pushState({}, '', '/application-submitted');
    const { container } = render(<App />);
    await settleRoute();
    expect(container.querySelector('.success-icon-frame > .success-icon')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Application Submitted' })).toBeInTheDocument();
  });
  it('uses matching card actions and carries selected artwork into payment', async () => {
    window.history.pushState({}, '', '/events');
    render(<App />);
    await settleRoute();
    const robo = screen
      .getByRole('heading', { name: 'Robo Race' })
      .closest('article')!;
    expect(
      within(robo).getByRole('link', { name: 'View Details' }),
    ).toHaveAttribute('href', '/events/robo-race');
    expect(within(robo).queryByText('B.Tech')).not.toBeInTheDocument();
    expect(
      within(robo).getByRole('link', { name: 'Register' }),
    ).toHaveAttribute('href', '/register?event=robo-race');
    expect(screen.queryByText('Event Information')).not.toBeInTheDocument();
    fireEvent.click(within(robo).getByRole('link', { name: 'Register' }));
    await settleRoute();
    expect(window.location.search).toBe('?event=robo-race');
    expect(
      screen.getByRole('img', { name: 'Robo Race artwork' }),
    ).toHaveAttribute('src', '/assets/robo-race.webp');
    fireEvent.change(screen.getByRole('combobox', { name: 'Selected Event' }), {
      target: { value: 'dance-competition' },
    });
    expect(window.location.search).toBe('?event=dance-competition');
    expect(
      screen.getByRole('img', { name: 'Dance Competition artwork' }),
    ).toHaveAttribute('src', '/assets/dance.webp');
    expect(screen.getByText(/B\.A\.B\.Ed/)).toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Full Name' }), {
      target: { value: 'Sample Student' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Email Address' }), {
      target: { value: 'sample@example.test' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Mobile Number' }), {
      target: { value: '9999999999' },
    });
    fireEvent.change(
      screen.getByRole('combobox', { name: 'College / Institution' }),
      { target: { value: 'others' } },
    );
    fireEvent.change(screen.getByLabelText('Enter your college/institution name'), { target: { value: 'Amity University' } });
    fireEvent.click(
      screen.getByRole('button', { name: /Continue to Payment/ }),
    );
    await waitFor(() =>
      expect(screen.getByText('PAYMENT SUMMARY')).toBeInTheDocument(),
    );
    expect(screen.getByText(/Submitting a UTR or receipt does not verify payment/)).toBeInTheDocument();
    expect(screen.getByText('Maximum allowed size: 5 MiB')).toBeInTheDocument();
    expect(screen.getByText(/JPG, JPEG, PNG, or WebP image/)).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: 'Dance Competition artwork' }),
    ).toHaveAttribute('src', '/assets/dance.webp');
  });
  it('shows View Details beside Register on featured cards', async () => {
    window.history.pushState({}, '', '/');
    render(<App />);
    await settleRoute();
    const card = screen
      .getByRole('heading', { name: 'Robo Race' })
      .closest('article')!;
    expect(
      within(card).getByRole('link', { name: 'View Details' }),
    ).toHaveAttribute('href', '/events/robo-race');
    expect(
      within(card).getByRole('link', { name: 'Register' }),
    ).toHaveAttribute('href', '/register?event=robo-race');
    expect(screen.getAllByText('Live Performances')).toHaveLength(1);
  });
  it('omits duplicate festival labels while keeping distinct event metadata', async () => {
    window.history.pushState({}, '', '/events');
    render(<App />);
    await settleRoute();
    const pubg = screen.getByRole('heading', { name: 'PUBG' }).closest('article')!;
    expect(within(pubg).getAllByText('PUBG')).toHaveLength(1);
    const robo = screen.getByRole('heading', { name: 'Robo Race' }).closest('article')!;
    expect(within(robo).getByText('SpeedBot Rally')).toBeInTheDocument();
  });
  it('resolves artwork from a direct registration URL', async () => {
    window.history.pushState({}, '', '/register?event=coding');
    render(<App />);
    await settleRoute();
    expect(
      screen.getByRole('combobox', { name: 'Selected Event' }),
    ).toHaveValue('coding');
    expect(screen.getByRole('img', { name: 'Coding artwork' })).toHaveAttribute(
      'src',
      '/assets/coding.webp',
    );
  });
  it('verifies an individual barcode and clears eligibility when the barcode changes', async () => {
    window.history.pushState({}, '', '/register?event=turbo-ai-challenge');
    render(<App />);
    await settleRoute();
    expect(screen.queryByRole('checkbox', { name: /Mangalmay/ })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Full Name'), { target: { value: 'Sample Student' } });
    fireEvent.change(screen.getByLabelText('Email Address'), { target: { value: 'sample@example.test' } });
    fireEvent.change(screen.getByLabelText('Mobile Number'), { target: { value: '9999999999' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'College / Institution' }), { target: { value: 'mangalmay-group-of-institutions' } });
    expect(screen.getByText('Get 50% off your registration fee with a valid college ID.')).toBeInTheDocument();
    expect(screen.getByText('Payable amount').nextElementSibling).toHaveTextContent('\u20b9200');
    fireEvent.click(screen.getByRole('button', { name: /Continue to Payment/ }));
    expect(await screen.findByText('Verify your college barcode')).toBeInTheDocument();
    expect(screen.queryByText('PAYMENT SUMMARY')).not.toBeInTheDocument();
    const id = screen.getByRole('textbox', { name: 'College ID Barcode' });
    fireEvent.change(id, { target: { value: 'INVALID' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify barcode' }));
    expect(await screen.findByText('Barcode not found. Check and try again.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Continue to Payment/ }));
    expect(screen.queryByText('PAYMENT SUMMARY')).not.toBeInTheDocument();
    fireEvent.change(id, { target: { value: 'MGI-TEST-1001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify barcode' }));
    expect(await screen.findByText('Barcode verified')).toBeInTheDocument();
    expect(screen.getByText('Payable amount').nextElementSibling).toHaveTextContent('\u20b9100');
    fireEvent.change(id, { target: { value: 'CHANGED' } });
    expect(screen.queryByText('Barcode verified')).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: 'College / Institution' }), { target: { value: 'others' } });
    expect(screen.getByLabelText('Enter your college/institution name')).toBeInTheDocument();
    expect(screen.queryByLabelText('College ID Barcode')).not.toBeInTheDocument();
    expect(screen.getByText('Payable amount').nextElementSibling).toHaveTextContent('\u20b9200');
    fireEvent.change(screen.getByRole('combobox', { name: 'College / Institution' }), { target: { value: 'mangalmay-group-of-institutions' } });
    expect(screen.getByLabelText('College ID Barcode')).toHaveValue('');
  });
  it('hides excluded event discount controls and clears verification when switching events', async () => {
    const regular = mockEvents.find(item => item.id === 'turbo-ai-challenge')!;
    const excluded = mockEvents.find(item => item.id === 'poster')!;
    const original = structuredClone(excluded);
    Object.assign(excluded, { fee: 50, participationType: 'individual' as const });
    try {
      window.history.pushState({}, '', '/register?event=turbo-ai-challenge');
      render(<App />);
      await settleRoute();
      fireEvent.change(screen.getByLabelText('Full Name'), { target: { value: 'Switch Student' } });
      fireEvent.change(screen.getByLabelText('Email Address'), { target: { value: 'switch@example.test' } });
      fireEvent.change(screen.getByLabelText('Mobile Number'), { target: { value: '9999999999' } });
      fireEvent.change(screen.getByRole('combobox', { name: 'College / Institution' }), { target: { value: 'mangalmay-group-of-institutions' } });
      fireEvent.change(screen.getByLabelText('College ID Barcode'), { target: { value: 'MGI-TEST-1001' } });
      fireEvent.click(screen.getByRole('button', { name: 'Verify barcode' }));
      expect(await screen.findByText('Barcode verified')).toBeInTheDocument();

      fireEvent.change(screen.getByRole('combobox', { name: 'Selected Event' }), { target: { value: 'poster' } });
      await waitFor(() => expect(screen.getByRole('combobox', { name: 'Selected Event' })).toHaveValue('poster'));
      await waitFor(() => expect(screen.getByText('Payable amount').nextElementSibling).toHaveTextContent('₹50'));
      expect(await screen.findByText('This event has a fixed registration fee of ₹50 for all participants. College discounts are not applicable.')).toBeInTheDocument();
      expect(screen.queryByLabelText('College ID Barcode')).not.toBeInTheDocument();
      expect(screen.queryByText('Get 50% off your registration fee with a valid college ID.')).not.toBeInTheDocument();
      expect(screen.getByText('Payable amount').nextElementSibling).toHaveTextContent('₹50');

      fireEvent.change(screen.getByRole('combobox', { name: 'Selected Event' }), { target: { value: regular.id } });
      expect(await screen.findByLabelText('College ID Barcode')).toHaveValue('');
      expect(screen.getByText('Get 50% off your registration fee with a valid college ID.')).toBeInTheDocument();
      expect(screen.getByText('Payable amount').nextElementSibling).toHaveTextContent('₹200');
    } finally {
      cleanup();
      Object.assign(excluded, original);
    }
  });
  it('shows admin event edits without department card labels or a catalogue department filter', async () => {
    window.history.pushState({}, '', '/admin/login');
    render(<App />);
    await settleRoute();
    fireEvent.change(screen.getByRole('textbox', { name: 'Email' }), {
      target: { value: 'admin@example.test' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'demopass' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Login' }));
    fireEvent.click(await screen.findByRole('link', { name: 'Manage Events' }));
    const row = (await screen.findByText('INNO Quest')).closest('tr')!;
    fireEvent.click(within(row).getByRole('button', { name: 'Edit' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit event' });
    const registrationOpen = within(dialog).getByRole('checkbox', { name: 'Registration Open' });
    const published = within(dialog).getByRole('checkbox', { name: 'Published' });
    const originallyOpen = (registrationOpen as HTMLInputElement).checked;
    const originallyPublished = (published as HTMLInputElement).checked;
    fireEvent.click(registrationOpen);
    expect(registrationOpen).toHaveProperty('checked', !originallyOpen);
    fireEvent.click(registrationOpen);
    fireEvent.click(published);
    expect(published).toHaveProperty('checked', !originallyPublished);
    fireEvent.click(published);
    published.focus();
    expect(document.activeElement).toBe(published);
    fireEvent.change(within(dialog).getByRole('combobox', { name: 'Department' }), { target: { value: 'bca' } });
    fireEvent.change(
      within(dialog).getByRole('textbox', { name: 'Description' }),
      { target: { value: 'Updated event description' } },
    );
    fireEvent.change(
      within(dialog).getByRole('textbox', { name: 'Rules and Guidelines' }),
      { target: { value: 'Updated event rule' } },
    );
    fireEvent.change(
      within(dialog).getByRole('spinbutton', { name: /Fee per student/ }),
      { target: { value: '300' } },
    );
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Price label shown/ }), { target: { value: '₹300 per student' } });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Venue' }), {
      target: { value: 'Hall A' },
    });
    fireEvent.change(within(dialog).getByLabelText('Start Time'), {
      target: { value: '10:00' },
    });
    fireEvent.change(
      within(dialog).getByRole('textbox', { name: 'Coordinator 1' }),
      { target: { value: 'Demo Coordinator' } },
    );
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Save Changes' }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Edit event' }),
      ).not.toBeInTheDocument(),
    );
    window.history.pushState({}, '', '/events/inno-quest');
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect(
      await screen.findByText('Updated event description'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Updated event rule/)).toBeInTheDocument();
    expect(screen.getByText('Demo Coordinator')).toBeInTheDocument();
    expect(screen.queryByText('Hall A')).not.toBeInTheDocument();
    expect(screen.getByText('₹300 per student')).toBeInTheDocument();
    expect(screen.queryByText('10:00')).not.toBeInTheDocument();
    window.history.pushState({}, '', '/events');
    window.dispatchEvent(new PopStateEvent('popstate'));
    const updated = await waitFor(() => {
      const card = screen.getByRole('heading', { name: 'INNO Quest' }).closest('article');
      expect(card).not.toBeNull();
      return card!;
    });
    expect(within(updated).queryByText('BCA')).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Department' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'INNO Quest' })).toBeInTheDocument();
  }, 15000);
  it('previews, cancels and confirms banner changes in the event editor without saving early', async () => {
    const originalCreate = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    const originalRevoke = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:banner-preview') });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const saveEvent = vi.spyOn(service, 'saveEvent');
    try {
      window.history.pushState({}, '', '/admin/login');
      render(<App />);
      await settleRoute();
      fireEvent.change(screen.getByRole('textbox', { name: 'Email' }), { target: { value: 'admin@example.test' } });
      fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'demopass' } });
      fireEvent.click(screen.getByRole('button', { name: 'Login' }));
      fireEvent.click(await screen.findByRole('link', { name: 'Manage Events' }));
      const row = (await screen.findByText('INNO Quest')).closest('tr')!;
      fireEvent.click(within(row).getByRole('button', { name: 'Edit' }));
      const dialog = screen.getByRole('dialog', { name: 'Edit event' });
      const fileInput = within(dialog).getByLabelText('Choose event banner') as HTMLInputElement;
      const replacement = new File(['image fixture'], 'new-banner.png', { type: 'image/png' });
      fireEvent.change(fileInput, { target: { files: [replacement] } });
      expect(await within(dialog).findByAltText('INNO Quest banner preview')).toHaveAttribute('src', 'blob:banner-preview');
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel replacement' }));
      expect(await within(dialog).findByAltText('INNO Quest banner preview')).toHaveAttribute('src', '/assets/inno-quest.webp');
      fireEvent.change(fileInput, { target: { files: [replacement] } });
      fireEvent.click(within(dialog).getByRole('button', { name: 'Remove banner' }));
      expect(confirm).toHaveBeenCalled();
      expect(within(dialog).getByText('Banner will be removed when you save.')).toBeInTheDocument();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Keep current banner' }));
      expect(await within(dialog).findByAltText('INNO Quest banner preview')).toBeInTheDocument();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
      expect(saveEvent).not.toHaveBeenCalled();
    } finally {
      if (originalCreate) Object.defineProperty(URL, 'createObjectURL', originalCreate);
      else delete (URL as Partial<typeof URL>).createObjectURL;
      if (originalRevoke) Object.defineProperty(URL, 'revokeObjectURL', originalRevoke);
      else delete (URL as Partial<typeof URL>).revokeObjectURL;
    }
  }, 15000);
  it('keeps the department event selection in the URL', async () => {
    window.history.pushState({}, '', '/admin/login');
    render(<App />);
    await settleRoute();
    fireEvent.change(screen.getByRole('textbox', { name: 'Email' }), { target: { value: 'admin@example.test' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'demopass' } });
    fireEvent.click(screen.getByRole('button', { name: 'Login' }));
    fireEvent.click(await screen.findByRole('link', { name: 'Departments' }));
    await screen.findAllByText('BCA');
    const row = screen.getAllByText('BCA').find((node) => node.closest('tr'))!.closest('tr')!;
    fireEvent.click(within(row).getByRole('button', { name: 'View Events' }));
    expect(window.location.search).toBe('?department=bca');
    expect(screen.getByRole('combobox', { name: 'Selected department' })).toHaveValue('bca');
    expect(screen.getByText(/BCA · \d+ events/)).toBeInTheDocument();
  });
});
