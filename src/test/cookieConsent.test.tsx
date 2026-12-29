// CHE-53: nothing non-essential is allowed before the visitor accepts, and the choice can be reopened.
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { CookieConsent, CookieSettingsLink } from '@/components/site/CookieConsent';
import { canTrack } from '@/lib/consent';

const saved = () => JSON.parse(localStorage.getItem('cookie_consent_analytics') ?? 'null')?.choice ?? null;
const gtag = vi.fn();
const analyticsSignals = () => gtag.mock.calls.filter((c) => c[0] === 'consent' && c[1] === 'update').map((c) => c[2].analytics_storage);

const show = (path = '/') => render(
  <MemoryRouter initialEntries={[path]}>
    <CookieConsent />
    <CookieSettingsLink />
  </MemoryRouter>,
);

beforeEach(() => {
  localStorage.clear();
  gtag.mockClear();
  Object.assign(window, { gtag, consentAskEverywhere: true });
});

describe('CHE-53: cookie choice', () => {
  it('asks on the first visit and allows no analytics until the visitor answers', async () => {
    show();
    const dialog = await screen.findByRole('dialog', { name: 'Cookies and analytics' });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(saved()).toBeNull();
    expect(await canTrack('analytics')).toBe(false);
    expect(analyticsSignals()).not.toContain('granted');
  });

  it('Reject all keeps analytics off and closes the question', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Reject all' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(saved()).toBe('denied');
    expect(await canTrack('analytics')).toBe(false);
    expect(analyticsSignals()).toEqual(['denied']);
  });

  it('Accept all turns analytics on', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Accept all' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(saved()).toBe('granted');
    expect(await canTrack('analytics')).toBe(true);
    expect(analyticsSignals()).toEqual(['granted']);
  });

  it('the Cookie settings link reopens the choice so an acceptance can be withdrawn', async () => {
    localStorage.setItem('cookie_consent_analytics', JSON.stringify({ choice: 'granted', at: Date.now() }));
    show();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Cookie settings' }));
    await screen.findByRole('dialog', { name: 'Cookie settings' });
    expect(screen.getByText('Always on')).toBeInTheDocument();
    const toggle = screen.getByRole('switch', { name: 'Analytics, provided by Lovable' });
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);
    fireEvent.click(screen.getByRole('button', { name: 'Save choices' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(saved()).toBe('denied');
    expect(await canTrack('analytics')).toBe(false);
  });

  it('the settings switch starts off when nothing was accepted', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Cookie settings' }));
    expect(await screen.findByRole('switch', { name: 'Analytics, provided by Lovable' })).not.toBeChecked();
  });

  it('on the privacy notice the choice does not block reading', async () => {
    show('/privacy');
    await screen.findByRole('region', { name: 'Cookies and analytics' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('the page denies analytics by default for every visitor, before any other script', () => {
    const html = readFileSync(resolve(__dirname, '../../index.html'), 'utf8');
    const first = html.slice(html.indexOf('<script'), html.indexOf('</script>'));
    expect(first).toContain('window.consentAskEverywhere = true;');
    expect(first).toContain('analytics_storage: outsideConsentRegions');
    expect(first).toContain('"denied" : "granted"');
  });
});
