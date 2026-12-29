// CHE-56: the public call to action leads to a request-access form that stores the request.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import RequestAccess from '@/pages/RequestAccess';
import Landing from '@/pages/Landing';
import Auth from '@/pages/Auth';
import { checkAccessRequest, LIMITS } from '@/lib/accessRequest';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    auth: {
      getUser: async () => ({ data: { user: null } }),
      getSession: async () => ({ data: { session: null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
    functions: { invoke: (...args: unknown[]) => invoke(...args) },
    from: vi.fn(),
  },
}));

const show = (page: JSX.Element) => render(<HelmetProvider><MemoryRouter>{page}</MemoryRouter></HelmetProvider>);
const fill = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const good = { name: 'Dr Ada Hart', email: 'ada.hart@example.com', company: 'Hart Process Chemistry', purpose: 'Comparing routes for a client project.' };

beforeEach(() => { invoke.mockReset(); invoke.mockResolvedValue({ data: { ok: true }, error: null }); });
afterEach(cleanup);

describe('CHE-56: request access', () => {
  it('the main call to action leads to the request form, not the sign-in screen', () => {
    show(<Landing />);
    expect(screen.getByRole('link', { name: /Try Chemtraceit/ })).toHaveAttribute('href', '/request-access');
    const footer = screen.getByRole('contentinfo');
    expect(within(footer).getByRole('link', { name: 'Client sign in' })).toHaveAttribute('href', '/auth');
    expect(within(footer).getByRole('link', { name: 'Request access' })).toHaveAttribute('href', '/request-access');
  });

  it('the sign-in screen points people without an account to the request form', () => {
    show(<Auth />);
    expect(screen.getByRole('link', { name: 'Request access' })).toHaveAttribute('href', '/request-access');
  });

  it('says what the details are used for and links the privacy notice', () => {
    show(<RequestAccess />);
    const note = screen.getByText(/only to review your request for access/);
    expect(note).toHaveTextContent('We will not send you marketing email or add you to a mailing list.');
    expect(within(note).getByRole('link', { name: 'privacy notice' })).toHaveAttribute('href', '/privacy');
  });

  it('sends nothing until name, work email, company and purpose are valid', async () => {
    show(<RequestAccess />);
    fill('Work email', 'not-an-email');
    fireEvent.click(screen.getByRole('button', { name: /Send request/ }));
    expect(await screen.findByText('Enter your name.')).toBeInTheDocument();
    expect(screen.getByText('Enter a valid email address.')).toBeInTheDocument();
    expect(screen.getByText('Enter your company.')).toBeInTheDocument();
    expect(screen.getByText('Tell us what you want to use Chemtraceit for.')).toBeInTheDocument();
    expect(invoke).not.toHaveBeenCalled();
  });

  it('stores a valid request and confirms it', async () => {
    show(<RequestAccess />);
    fill('Name', `  ${good.name} `); fill('Work email', good.email); fill('Company', good.company); fill('What do you want to use it for?', good.purpose);
    fireEvent.click(screen.getByRole('button', { name: /Send request/ }));
    expect(await screen.findByRole('heading', { name: 'Request received' })).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith('request-access', { body: { ...good, website: '' } });
    expect(screen.getByRole('status')).toHaveTextContent('You have not been added to any mailing list.');
  });

  it('does not claim success when the request could not be saved', async () => {
    invoke.mockResolvedValue({ data: null, error: new Error('down') });
    show(<RequestAccess />);
    fill('Name', good.name); fill('Work email', good.email); fill('Company', good.company); fill('What do you want to use it for?', good.purpose);
    fireEvent.click(screen.getByRole('button', { name: /Send request/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('We could not save your request.');
    expect(screen.queryByRole('heading', { name: 'Request received' })).toBeNull();
  });

  it('refuses over-long answers', () => {
    expect(checkAccessRequest({ ...good, purpose: 'x'.repeat(LIMITS.purpose + 1) }).errors.purpose).toBeTruthy();
    expect(checkAccessRequest(good).value).toEqual(good);
  });
});
