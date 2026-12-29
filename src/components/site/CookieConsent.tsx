import { useEffect, useRef, useState, type CSSProperties } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Link, useLocation } from 'react-router-dom';
import { Switch } from '@/components/ui/switch';
import { needsAnswer, onConsentChange, readChoice, saveChoices, type Purpose } from '@/lib/consent';

// Every non-essential purpose the site uses. The banner asks about each one.
const PURPOSES: Purpose[] = ['analytics'];
const OPEN_EVENT = 'open-cookie-settings';
const POLICY_PATH = '/privacy';

/** Reopens the cookie choice from anywhere on the site. */
export function openCookieSettings() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

export function CookieSettingsLink({ className = '', style }: { className?: string; style?: CSSProperties }) {
  return (
    <button type="button" onClick={openCookieSettings} className={className} style={style}>
      Cookie settings
    </button>
  );
}

const button = 'px-4 py-2 rounded-[3px] font-mono-data text-xs whitespace-nowrap flex-1 sm:flex-none sm:min-w-[9rem]';
const filled: CSSProperties = { backgroundColor: 'hsl(var(--ct-teal))', color: 'hsl(var(--ct-paper))' };
const privacySignal = () => 'globalPrivacyControl' in navigator && navigator.globalPrivacyControl === true;

export function CookieConsent() {
  const [view, setView] = useState<'banner' | 'settings' | null>(null);
  const [analytics, setAnalytics] = useState(false);
  const { pathname } = useLocation();
  const panel = useRef<HTMLDivElement>(null);
  const onPolicy = pathname === POLICY_PATH;

  useEffect(() => {
    let live = true;
    const ask = () => needsAnswer(PURPOSES).then((needed) => {
      if (!live) return;
      setView((current) => (needed ? current ?? 'banner' : current === 'banner' ? null : current));
    });
    const openSettings = () => {
      setAnalytics(readChoice('analytics') === 'granted');
      setView('settings');
    };
    ask();
    const stop = onConsentChange(ask);
    window.addEventListener(OPEN_EVENT, openSettings);
    return () => { live = false; stop(); window.removeEventListener(OPEN_EVENT, openSettings); };
  }, []);

  // On the privacy page the choice is a panel at the bottom; keep it from covering the end of the page.
  useEffect(() => {
    const el = panel.current;
    if (!view || !onPolicy || !el) return;
    const pad = () => { document.body.style.paddingBottom = `${el.offsetHeight}px`; };
    pad();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(pad);
    observer?.observe(el);
    return () => { observer?.disconnect(); document.body.style.paddingBottom = ''; };
  }, [view, onPolicy]);

  if (!view) return null;

  const answer = (choice: 'granted' | 'denied') => {
    saveChoices({ analytics: choice });
    setView(null);
  };
  const signal = privacySignal();

  const text = view === 'banner' ? (
    <>
      <p>We count visits without identifying you. If you accept, we also measure clicks. This helps us improve the site.</p>
      <p className="mt-2">
        Necessary cookies are always on. Read our{' '}
        <Link to={POLICY_PATH} className="underline" style={{ color: 'hsl(var(--ct-teal))' }}>privacy notice</Link>.
      </p>
    </>
  ) : (
    <>
      <div className="flex items-start justify-between gap-4 py-3 border-t" style={{ borderColor: 'hsl(var(--ct-border))' }}>
        <div>
          <div className="font-semibold">Necessary</div>
          <p className="mt-1">Keeps the site running, keeps you signed in and remembers this choice. We count visits without identifying you.</p>
        </div>
        <span className="font-mono-data text-xs shrink-0 mt-1" style={{ color: 'hsl(var(--ct-muted))' }}>Always on</span>
      </div>
      <div className="flex items-start justify-between gap-4 py-3 border-t border-b" style={{ borderColor: 'hsl(var(--ct-border))' }}>
        <div>
          <label htmlFor="consent-analytics" className="font-semibold">Analytics, provided by Lovable</label>
          <p className="mt-1">Measures clicks on buttons and links. This helps us improve the site.</p>
          {signal && <p className="mt-1" style={{ color: 'hsl(var(--ct-muted))' }}>Your browser's privacy signal applies, so this stays off.</p>}
        </div>
        <Switch id="consent-analytics" className="shrink-0 mt-1" checked={!signal && analytics} disabled={signal} onCheckedChange={setAnalytics} />
      </div>
      <p className="mt-3">
        Details are in our{' '}
        <Link to={POLICY_PATH} className="underline" style={{ color: 'hsl(var(--ct-teal))' }}>privacy notice</Link>.
      </p>
    </>
  );

  const actions = view === 'banner' ? (
    <div className="mt-5 flex flex-wrap items-center gap-3">
      <button type="button" className={button} style={filled} onClick={() => answer('denied')}>Reject all</button>
      <button type="button" className={button} style={filled} onClick={() => answer('granted')}>Accept all</button>
      <button
        type="button"
        className="font-mono-data text-xs underline w-full sm:w-auto text-left sm:ml-auto"
        style={{ color: 'hsl(var(--ct-muted))' }}
        onClick={() => { setAnalytics(readChoice('analytics') === 'granted'); setView('settings'); }}
      >
        Cookie settings
      </button>
    </div>
  ) : (
    <div className="mt-5 flex">
      <button type="button" className={button} style={filled} onClick={() => answer(analytics && !signal ? 'granted' : 'denied')}>Save choices</button>
    </div>
  );

  const title = view === 'banner' ? 'Cookies and analytics' : 'Cookie settings';
  const titleClass = 'font-serif-display text-xl font-normal';
  const bodyClass = 'mt-3 font-body text-sm leading-relaxed';
  const ink: CSSProperties = { color: 'hsl(var(--ct-ink))' };

  if (onPolicy) {
    return (
      <div
        ref={panel}
        role="region"
        aria-label={title}
        data-testid="cookie-choice"
        className="fixed bottom-0 inset-x-0 z-50 border-t shadow-lg"
        style={{ backgroundColor: 'hsl(var(--ct-paper))', borderColor: 'hsl(var(--ct-border))', ...ink }}
      >
        <div className="max-w-3xl mx-auto px-5 py-5">
          <h2 className={titleClass}>{title}</h2>
          <div className={bodyClass}>{text}</div>
          {actions}
        </div>
      </div>
    );
  }

  return (
    <Dialog.Root open modal>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50" style={{ backgroundColor: 'hsl(var(--ct-sidebar) / 0.6)' }} />
        <Dialog.Content
          aria-modal="true"
          data-testid="cookie-choice"
          onEscapeKeyDown={(event) => event.preventDefault()}
          onPointerDownOutside={(event) => event.preventDefault()}
          onInteractOutside={(event) => event.preventDefault()}
          className="fixed z-50 left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[calc(100%-2rem)] max-w-lg max-h-[calc(100vh-2rem)] overflow-y-auto border rounded-[3px] p-6 shadow-lg focus:outline-none"
          style={{ backgroundColor: 'hsl(var(--ct-paper))', borderColor: 'hsl(var(--ct-border))', ...ink }}
        >
          <Dialog.Title className={titleClass}>{title}</Dialog.Title>
          <Dialog.Description asChild><div className={bodyClass}>{text}</div></Dialog.Description>
          {actions}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
