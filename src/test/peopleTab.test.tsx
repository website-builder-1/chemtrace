import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';

// CHE-50: the moderator's account form cannot offer or send the Admin role.
const invoke = vi.fn();
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    functions: { invoke: (...a: unknown[]) => invoke(...a) },
    from: () => ({ select: () => ({ order: () => Promise.resolve({ data: [] }) }) }),
  },
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
import PeopleTab from '@/components/site/PeopleTab';

const person = { id: 'u1', email: 'client@example.com', display_name: 'A Client', company: null, disabled: false, roles: ['client'], titles: [], is_main: false,
  last_sign_in_at: null, must_change_password: false, terms_version: null, terms_signed_name: null, terms_signed_at: null };
const created = () => invoke.mock.calls.map(c => (c[1] as { body: Record<string, unknown> }).body).filter(b => b.action === 'create');
const fill = (placeholder: RegExp, value: string) => fireEvent.change(screen.getByPlaceholderText(placeholder), { target: { value } });

beforeEach(() => {
  invoke.mockReset();
  invoke.mockImplementation((_name: string, opts: { body: { action: string } }) => Promise.resolve({ data: opts.body.action === 'search' ? { users: [person] } : { ok: true }, error: null }));
});

describe('CHE-50: account form for a moderator', () => {
  it('offers only the Client role, for new accounts and for existing ones', async () => {
    render(<PeopleTab isAdmin={false} />);
    const createRole = screen.getByLabelText('Role for the new account');
    expect(within(createRole).getAllByRole('option').map(o => o.textContent)).toEqual(['Client']);
    await screen.findByText('client@example.com', { exact: false });
    const rowRole = screen.getByLabelText('Role', { selector: 'select.px-2.py-1' });
    expect(within(rowRole).getAllByRole('option').map(o => o.textContent)).toEqual(['Client', 'No access']);
    expect(screen.queryByRole('option', { name: 'Admin' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  });

  it('sends the Client role even if the form is tampered with to say Admin', async () => {
    render(<PeopleTab isAdmin={false} />);
    fill(/^Email$/, 'new@example.com'); fill(/Temporary password/, 'Temp-pass-12345');
    const select = screen.getByLabelText('Role for the new account') as HTMLSelectElement;
    // What browser tools can do: enable the field and add an Admin choice.
    select.disabled = false;
    const opt = document.createElement('option'); opt.value = 'admin'; opt.textContent = 'Admin'; select.appendChild(opt);
    fireEvent.change(select, { target: { value: 'admin' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(created()).toHaveLength(1));
    expect(created()[0].role).toBe('client');
  });

  it('an admin is offered Client, Moderator and Admin', async () => {
    render(<PeopleTab isAdmin />);
    expect(within(screen.getByLabelText('Role for the new account')).getAllByRole('option').map(o => o.textContent)).toEqual(['Client', 'Moderator', 'Admin']);
    fill(/^Email$/, 'new@example.com'); fill(/Temporary password/, 'Temp-pass-12345');
    fireEvent.change(screen.getByLabelText('Role for the new account'), { target: { value: 'admin' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    await waitFor(() => expect(created()).toHaveLength(1));
    expect(created()[0].role).toBe('admin');
  });
});
