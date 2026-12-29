import { useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { PageMeta } from '@/components/site/PageMeta';
import { SiteHeader, SiteFooter } from '@/components/site/SiteChrome';
import { Button } from '@/components/ui/button';
import { LIMITS, checkAccessRequest, type AccessRequestErrors } from '@/lib/accessRequest';

const labelCls = 'block font-mono-data uppercase text-[0.6rem] tracking-wider mb-1.5';
const fieldCls = 'w-full px-3 rounded-[3px] font-body text-base border bg-card focus:outline-none focus:ring-1 focus:ring-[hsl(var(--ct-teal))]';
const fieldStyle = { borderColor: 'hsl(var(--ct-border))', color: 'hsl(var(--ct-ink))', minHeight: '44px' };
const muted = { color: 'hsl(var(--ct-muted))' };
const teal = { color: 'hsl(var(--ct-teal))' };
const blank = { name: '', email: '', company: '', purpose: '' };

export default function RequestAccess() {
  const [form, setForm] = useState(blank);
  const [website, setWebsite] = useState('');
  const [errors, setErrors] = useState<AccessRequestErrors>({});
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [sent, setSent] = useState(false);

  const set = (field: keyof typeof blank) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setForm((current) => ({ ...current, [field]: e.target.value }));
    setErrors((current) => ({ ...current, [field]: undefined })); // a corrected field stops showing its old message
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sending) return;
    const { value, errors: found } = checkAccessRequest(form);
    setErrors(found);
    setFailed(false);
    if (!value) return;
    setSending(true);
    const { data, error } = await supabase.functions.invoke('request-access', { body: { ...value, website } });
    setSending(false);
    if (error || !data?.ok) return setFailed(true);
    setSent(true);
  };

  const problem = (field: keyof typeof blank) => errors[field] && (
    <p id={`${field}-error`} className="font-body text-sm mt-1" style={{ color: 'hsl(var(--ct-status-red))' }}>{errors[field]}</p>
  );
  const described = (field: keyof typeof blank) => ({ 'aria-invalid': !!errors[field], 'aria-describedby': errors[field] ? `${field}-error` : undefined });

  return (
    <div className="min-h-screen flex flex-col" style={{ backgroundColor: 'hsl(var(--ct-paper))' }}>
      <PageMeta
        title="Request access | Chemtraceit"
        description="Chemtraceit is invite-only. Tell us who you are and what you want to use it for, and we will review your request for access."
        path="/request-access"
      />
      <SiteHeader />
      <main className="flex-1 w-full max-w-xl mx-auto px-5 py-12 sm:py-16">
        <div className="font-mono-data text-xs uppercase tracking-[0.2em]" style={teal}>Invite-only platform</div>
        <h1 className="font-serif-display text-3xl sm:text-4xl mt-3" style={{ color: 'hsl(var(--ct-ink))' }}>Request access</h1>

        {sent ? (
          <div role="status" className="bg-card border rounded-[3px] p-5 sm:p-6 mt-8" style={{ borderColor: 'hsl(var(--ct-border))' }}>
            <h2 className="font-serif-display text-xl" style={{ color: 'hsl(var(--ct-ink))' }}>Request received</h2>
            <p className="font-body text-sm sm:text-base mt-3" style={{ color: 'hsl(var(--ct-ink))' }}>
              Thank you, {form.name.trim()}. Your request has been saved and Chemtraceit will review it. We will use {form.email.trim()} only to reply about this request.
            </p>
            <p className="font-body text-sm mt-3" style={muted}>You have not been added to any mailing list.</p>
            <Link to="/" className="inline-block mt-5 font-mono-data text-xs underline" style={teal}>← Back to home</Link>
          </div>
        ) : (
          <>
            <p className="font-body text-base mt-4" style={muted}>
              Accounts are issued by Chemtraceit. Tell us who you are and what you want to use it for. Already have an account?{' '}
              <Link to="/auth" className="underline" style={teal}>Client sign in</Link>.
            </p>
            <form onSubmit={submit} noValidate className="bg-card border rounded-[3px] p-5 sm:p-6 mt-8 space-y-4" style={{ borderColor: 'hsl(var(--ct-border))' }}>
              <div>
                <label htmlFor="name" className={labelCls} style={muted}>Name</label>
                <input id="name" value={form.name} onChange={set('name')} autoComplete="name" maxLength={LIMITS.name} className={fieldCls} style={fieldStyle} {...described('name')} />
                {problem('name')}
              </div>
              <div>
                <label htmlFor="email" className={labelCls} style={muted}>Work email</label>
                <input id="email" type="email" value={form.email} onChange={set('email')} autoComplete="email" maxLength={LIMITS.email} className={fieldCls} style={fieldStyle} {...described('email')} />
                {problem('email')}
              </div>
              <div>
                <label htmlFor="company" className={labelCls} style={muted}>Company</label>
                <input id="company" value={form.company} onChange={set('company')} autoComplete="organization" maxLength={LIMITS.company} className={fieldCls} style={fieldStyle} {...described('company')} />
                {problem('company')}
              </div>
              <div>
                <label htmlFor="purpose" className={labelCls} style={muted}>What do you want to use it for?</label>
                <textarea id="purpose" rows={5} value={form.purpose} onChange={set('purpose')} maxLength={LIMITS.purpose} className={`${fieldCls} py-2`} style={fieldStyle} {...described('purpose')} />
                {problem('purpose')}
              </div>
              {/* Left empty by people; filled by automated senders. */}
              <div aria-hidden="true" className="absolute -left-[9999px] w-px h-px overflow-hidden">
                <label htmlFor="website">Website</label>
                <input id="website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
              </div>
              <p className="font-body text-sm" style={muted}>
                We use these details only to review your request for access. We will not send you marketing email or add you to a mailing list. Read our{' '}
                <Link to="/privacy" className="underline" style={teal}>privacy notice</Link>.
              </p>
              {failed && <p role="alert" className="font-body text-sm" style={{ color: 'hsl(var(--ct-status-red))' }}>We could not save your request. Please try again, or email admin@chemtraceit.com.</p>}
              <Button type="submit" disabled={sending} className="w-full min-h-11 text-xs">{sending ? 'Sending…' : 'Send request →'}</Button>
            </form>
          </>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
