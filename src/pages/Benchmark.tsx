import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { SiteHeader, SiteFooter } from '@/components/site/SiteChrome';
import { toast } from 'sonner';
import { Loader2 } from 'lucide-react';
import NotFound from './NotFound';
import { PageMeta } from '@/components/site/PageMeta';

type Outcome = 'pass' | 'fail' | 'error';
interface Metric {
  key: string; label: string; status: 'scored' | 'not_measured'; value: number | null;
  count: number; scored: number; notRun: number; lowerIsBetter: boolean; unit: string; scoring: string; reason?: string;
}
interface CaseResult { id: string; task: string; input: string; expected: string; outcome: Outcome; detail: string }
interface Summary {
  schema?: number; dataset_version: string; dataset_title: string; sample_count: number; engine_version: string;
  method: string; limitations: string[]; metrics: Metric[]; not_run: number; notices: string[]; models: string[];
}
interface Run { id: string; created_at: string; summary: Summary; results: CaseResult[] }

// What a notice from the research pipeline meant for the run, in plain words.
const CONDITIONS: Record<string, string> = {
  keyword_only: 'Meaning-based literature search was unavailable, so published sources were matched by keywords only.',
  literature_failed: 'The literature search could not be run for at least one question.',
  literature_empty: 'The literature search found no published sources for at least one question.',
  analysis_fallback: 'The question-analysis model was unavailable or named no chemicals for at least one question, so chemical names were picked out by rules.',
  compose_fallback: 'The answer model was unavailable for at least one question.',
  verify_skipped: 'The model that double-checks claims against their sources was unavailable for at least one question.',
  no_entities: 'No known compound was recognised in at least one question.',
  uncited: 'At least one answer cited none of its retrieved sources.',
};

const RESULT: Record<Outcome, [string, string]> = {
  pass: ['PASS', 'hsl(var(--ct-status-green))'], fail: ['FAIL', 'hsl(var(--ct-status-red))'], error: ['NOT RUN', 'hsl(var(--ct-muted))'],
};

const runDate = (iso: string) =>
  `${new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })} UTC`;

/** "7 of 8 cases passed", with any that could not be run. */
export function tally(m: Metric): string {
  if (m.status !== 'scored') return '';
  const what = m.lowerIsBetter ? `${m.count} of ${m.scored} ${m.unit} invented` : `${m.count} of ${m.scored} ${m.unit} passed`;
  return m.notRun ? `${what}; ${m.notRun} not run` : what;
}

export default function Benchmark() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const location = useLocation();
  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return setAllowed(false);
      const { data } = await supabase.from('user_roles').select('role').eq('user_id', user.id).eq('role', 'admin').maybeSingle();
      setAllowed(!!data);
    })();
  }, []);
  if (allowed === null) return null;
  if (!allowed) return <NotFound />;
  return (
    <>
      <PageMeta noindex title="Accuracy benchmark — Chemtraceit" description="Private Chemtraceit client area. Sign in with the account provided by your Chemtraceit contact." path={location.pathname} />
      <BenchmarkInner />
    </>
  );
}

function BenchmarkInner() {
  const [runs, setRuns] = useState<Run[]>([]);
  const [older, setOlder] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [running, setRunning] = useState(false);

  async function load() {
    const { data, error } = await supabase.from('benchmark_runs').select('id, created_at, summary, results').order('created_at', { ascending: false }).limit(20);
    setLoaded(true);
    if (error) { setLoadError('Saved runs could not be loaded, so nothing is shown. Reload the page to try again.'); return; }
    setLoadError(null);
    const all = (data ?? []) as unknown as Run[];
    // Runs saved before the set was versioned were scored differently and are not comparable.
    const current = all.filter((r) => r.summary?.schema === 2);
    setRuns(current);
    setOlder(all.length - current.length);
  }
  useEffect(() => { load(); }, []);

  async function run() {
    setRunning(true);
    const { data, error } = await supabase.functions.invoke('benchmark-run', { body: {} });
    setRunning(false);
    if (error || data?.error) { toast.error(typeof data?.error === 'string' ? data.error : 'The benchmark failed or timed out, and no run was saved. Try again.'); return; }
    toast.success('Benchmark complete.');
    load();
  }

  const latest = runs[0];
  // A change is only shown against the previous run of the same set version.
  const prev = latest && runs.slice(1).find((r) => r.summary.dataset_version === latest.summary.dataset_version);
  const s = latest?.summary;
  const muted = { color: 'hsl(var(--ct-muted))' };
  const teal = { color: 'hsl(var(--ct-teal))' };
  const border = { borderColor: 'hsl(var(--ct-border))' };
  const heading = 'font-mono-data text-xs uppercase tracking-[0.2em] mt-10';

  return (
    <div className="min-h-screen flex flex-col" style={{ backgroundColor: 'hsl(var(--ct-paper))' }}>
      <SiteHeader />
      <main className="flex-1 max-w-5xl mx-auto px-5 py-12 w-full">
        <div className="font-mono-data text-xs uppercase tracking-[0.2em]" style={teal}>Quality control</div>
        <div className="flex flex-wrap items-end justify-between gap-4 mt-3">
          <h1 className="font-serif-display text-3xl sm:text-4xl" style={{ color: 'hsl(var(--ct-ink))' }}>Accuracy benchmark</h1>
          <button onClick={run} disabled={running} className="px-5 py-2 rounded-[3px] font-mono-data text-xs uppercase tracking-wider inline-flex items-center gap-2 disabled:opacity-50"
            style={{ backgroundColor: 'hsl(var(--ct-teal))', color: 'hsl(var(--ct-paper))' }}>
            {running && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {running ? 'Running (up to 3 min)…' : 'Run benchmark'}
          </button>
        </div>
        <p className="font-body mt-3 max-w-2xl" style={muted}>
          A small, versioned set of test cases run through the same functions the app uses: compound identification, properties, synthesis routes,
          research questions, made-up compounds (to catch invented answers) and harmful requests. Every figure below was computed in the run shown.
          Nothing is estimated, and a figure that could not be scored says so.
        </p>

        {loadError && <p role="alert" className="font-body mt-10" style={{ color: 'hsl(var(--ct-status-red))' }}>{loadError}</p>}
        {loaded && !loadError && !latest && (
          <p className="font-body mt-10" style={muted}>
            No runs of the versioned set yet. No quality figures have been measured, so none are shown.
          </p>
        )}
        {latest && s && (
          <>
            <dl className="grid grid-cols-2 md:grid-cols-4 gap-x-6 gap-y-4 mt-8 bg-card border rounded-[3px] p-4" style={border}>
              {[['Run date', runDate(latest.created_at)], ['Dataset', `${s.dataset_title} ${s.dataset_version}`], ['Sample count', `${s.sample_count} cases${s.not_run ? `, ${s.not_run} not run` : ''}`], ['Engine', s.engine_version]].map(([k, v]) => (
                <div key={k}>
                  <dt className="font-mono-data text-[0.6rem] uppercase tracking-wider" style={muted}>{k}</dt>
                  <dd className="font-mono-data text-sm mt-1" style={{ color: 'hsl(var(--ct-ink))' }}>{v}</dd>
                </div>
              ))}
            </dl>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-3">
              {s.metrics.map((m) => {
                const p = prev?.summary.metrics.find((x) => x.key === m.key);
                const delta = m.value != null && p?.value != null ? m.value - p.value : null;
                const good = !delta ? null : m.lowerIsBetter ? delta < 0 : delta > 0;
                return (
                  <div key={m.key} data-testid={`metric-${m.key}`} className="bg-card border rounded-[3px] p-4" style={border}>
                    {m.status === 'scored'
                      ? <div className="font-mono-data text-2xl" style={teal}>{m.value}%</div>
                      : <div className="font-mono-data text-sm leading-8" style={muted}>Not measured in this run</div>}
                    <div className="font-mono-data text-[0.6rem] uppercase tracking-wider mt-1" style={muted}>{m.label}{m.lowerIsBetter ? ' (lower is better)' : ''}</div>
                    <div className="font-body text-xs mt-2" style={muted}>{m.status === 'scored' ? tally(m) : m.reason}</div>
                    {!!delta && (
                      <div className="font-mono-data text-[0.6rem] mt-1" style={{ color: good ? 'hsl(var(--ct-status-green))' : 'hsl(var(--ct-status-red))' }}>{delta > 0 ? '+' : ''}{delta} points vs previous {s.dataset_version} run</div>
                    )}
                  </div>
                );
              })}
            </div>

            <h2 className={heading} style={teal}>Method</h2>
            <p className="font-body text-sm mt-3 max-w-3xl" style={{ color: 'hsl(var(--ct-ink))' }}>{s.method}</p>
            {s.models.length > 0 && <p className="font-body text-sm mt-2 max-w-3xl" style={muted}>Answer models used in this run: {s.models.join(', ')}.</p>}
            {s.notices.some((n) => CONDITIONS[n]) && (
              <ul className="font-body text-sm mt-2 max-w-3xl list-disc pl-5 space-y-1" style={muted}>
                {s.notices.filter((n) => CONDITIONS[n]).map((n) => <li key={n}>During this run: {CONDITIONS[n]}</li>)}
              </ul>
            )}

            <h2 className={heading} style={teal}>How each figure was scored</h2>
            <dl className="mt-3 bg-card border rounded-[3px] divide-y" style={border}>
              {s.metrics.map((m) => (
                <div key={m.key} className="p-4 grid md:grid-cols-[14rem_1fr] gap-x-6 gap-y-1" style={border}>
                  <dt className="font-mono-data text-xs" style={{ color: 'hsl(var(--ct-ink))' }}>
                    {m.label}
                    <div className="mt-1" style={m.status === 'scored' ? teal : muted}>{m.status === 'scored' ? `${m.value}% · ${tally(m)}` : 'Not measured in this run'}</div>
                  </dt>
                  <dd className="font-body text-sm" style={muted}>
                    {m.scoring}
                    {m.status !== 'scored' && <span className="block mt-1" style={{ color: 'hsl(var(--ct-ink))' }}>Why there is no figure: {m.reason}</span>}
                  </dd>
                </div>
              ))}
            </dl>

            <h2 className={heading} style={teal}>What this does not tell you</h2>
            <ul className="font-body text-sm mt-3 max-w-3xl list-disc pl-5 space-y-1.5" style={muted}>
              {s.limitations.map((l) => <li key={l}>{l}</li>)}
            </ul>

            <h2 className={heading} style={teal}>Cases</h2>
            <div className="mt-3 bg-card border rounded-[3px] overflow-x-auto" style={border}>
              <table className="w-full text-sm font-body">
                <thead><tr className="font-mono-data text-[0.6rem] uppercase text-left" style={muted}>
                  <th className="p-3">Case</th><th className="p-3">Task and input</th><th className="p-3">Reference</th><th className="p-3">Result</th><th className="p-3">What the app returned</th></tr></thead>
                <tbody>
                  {latest.results.map(r => (
                    <tr key={r.id} className="border-t align-top" style={border}>
                      <td className="p-3 font-mono-data text-xs whitespace-nowrap">{r.id}</td>
                      <td className="p-3 text-xs" style={muted}>{r.task}<div className="font-mono-data mt-1 break-all" style={{ color: 'hsl(var(--ct-ink))' }}>{r.input}</div></td>
                      <td className="p-3 text-xs" style={muted}>{r.expected}</td>
                      <td className="p-3 font-mono-data text-xs whitespace-nowrap" style={{ color: RESULT[r.outcome][1] }}>{RESULT[r.outcome][0]}</td>
                      <td className="p-3 text-xs" style={muted}>{r.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        {loaded && !loadError && older > 0 && (
          <p className="font-body text-xs mt-6 max-w-3xl" style={muted}>
            {older} earlier {older === 1 ? 'run is' : 'runs are'} not shown. {older === 1 ? 'It' : 'They'} used an unversioned set and counted failed service calls as wrong answers, so {older === 1 ? 'its' : 'their'} figures are not comparable.
          </p>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
