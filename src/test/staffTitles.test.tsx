import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { HelmetProvider } from 'react-helmet-async';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '@/App';

const { getUser } = vi.hoisted(() => ({ getUser: vi.fn() }));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    auth: {
      getUser: (...args: unknown[]) => getUser(...args),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
    from: vi.fn(),
  },
}));

const NORMAL_TITLE = 'Chemtraceit — Synthesis route planning, sourcing & risk';
const staffRoutes = [
  { path: '/admin', sensitiveName: 'Admin control panel' },
  { path: '/moderator', sensitiveName: 'Moderator review desk' },
  { path: '/benchmark', sensitiveName: 'Accuracy benchmark' },
  { path: '/admin/benchmark', sensitiveName: 'Accuracy benchmark' },
];

beforeEach(() => {
  getUser.mockReset();
  getUser.mockResolvedValue({ data: { user: null } });
});

afterEach(() => {
  cleanup();
  window.history.pushState({}, '', '/');
});

describe('CHE-55: staff route titles before access is checked', () => {
  it.each(staffRoutes)('$path never exposes $sensitiveName to a logged-out visitor', async ({ path, sensitiveName }) => {
    window.history.pushState({}, '', path);
    render(<HelmetProvider><App /></HelmetProvider>);

    await screen.findByRole('heading', { name: /^404$/, hidden: true }); // the first-visit cookie question covers the page
    await waitFor(() => expect(document.title).toBe(NORMAL_TITLE));
    expect(document.title).not.toContain(sensitiveName);
  });
});
