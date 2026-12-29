import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { Btn, Card, muted, ink } from '@/components/site/StaffUI';

interface Request { id: string; name: string; email: string; company: string; purpose: string; status: string; created_at: string; handled_at: string | null }

/** Access requests from the public site, newest first. Admins only: the database refuses everyone else. */
export default function RequestsTab() {
  const [rows, setRows] = useState<Request[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = async () => {
    const { data, error } = await supabase.from('access_requests')
      .select('id, name, email, company, purpose, status, created_at, handled_at')
      .order('created_at', { ascending: false }).order('id').limit(200);
    if (error) toast.error(error.message);
    setRows(data ?? []);
  };
  useEffect(() => { load(); }, []);

  const mark = async (r: Request, handled: boolean) => {
    setBusy(r.id);
    const { data: { user } } = await supabase.auth.getUser();
    const { error } = await supabase.from('access_requests')
      .update(handled ? { status: 'handled', handled_at: new Date().toISOString(), handled_by: user?.id ?? null } : { status: 'new', handled_at: null, handled_by: null })
      .eq('id', r.id);
    setBusy(null);
    if (error) toast.error(error.message); else load();
  };

  if (!rows) return <Card><p className="font-body text-sm" style={muted}>Loading requests…</p></Card>;
  const open = rows.filter(r => r.status !== 'handled').length;
  return (
    <Card>
      <p className="font-mono-data text-xs" style={muted}>{rows.length} access {rows.length === 1 ? 'request' : 'requests'} · {open} new</p>
      {rows.length === 0 && <p className="font-body text-sm mt-3" style={muted}>No one has asked for access yet. Requests from the public "Request access" page appear here.</p>}
      <ul className="mt-2 divide-y" style={{ borderColor: 'hsl(var(--ct-border))' }}>
        {rows.map(r => {
          const handled = r.status === 'handled';
          return (
            <li key={r.id} className="py-4 flex flex-col sm:flex-row sm:items-start gap-3 sm:gap-6" data-testid="access-request">
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-body font-semibold" style={ink}>{r.name}</span>
                  <span className="font-mono-data text-[0.65rem] uppercase tracking-wider px-2 py-0.5 rounded-[2px] border"
                    style={{ borderColor: 'hsl(var(--ct-border))', color: handled ? 'hsl(var(--ct-muted))' : 'hsl(var(--ct-status-green))' }}>
                    {handled ? 'Handled' : 'New'}
                  </span>
                </div>
                <div className="font-body text-sm mt-1" style={muted}>
                  <a href={`mailto:${r.email}`} className="underline" style={{ color: 'hsl(var(--ct-teal))' }}>{r.email}</a> · {r.company}
                </div>
                <p className="font-body text-sm mt-2 whitespace-pre-wrap break-words" style={ink}>{r.purpose}</p>
                <div className="font-mono-data text-xs mt-2" style={muted}>
                  Received {new Date(r.created_at).toLocaleString()}{handled && r.handled_at ? ` · handled ${new Date(r.handled_at).toLocaleString()}` : ''}
                </div>
              </div>
              <div className="shrink-0">
                {handled
                  ? <Btn variant="ghost" disabled={busy === r.id} onClick={() => mark(r, false)}>Reopen</Btn>
                  : <Btn disabled={busy === r.id} onClick={() => mark(r, true)}>Mark handled</Btn>}
              </div>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
