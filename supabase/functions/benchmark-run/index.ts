// Runs the versioned benchmark set (dataset.ts) through the real pipeline and stores one scored run.
// Scoring rules live in scoring.ts; this file only calls the app's own functions and saves the result.
import { adminClient, corsHeaders, json, rateLimited } from "../_shared/aiRouter.ts";
import { canonical, descriptors } from "../_shared/chem.ts";
import { resolveCompound } from "../_shared/compounds.ts";
import { CASES, DATASET_TITLE, DATASET_VERSION, LIMITATIONS, METHOD, type Case } from "./dataset.ts";
import { gradeAnswer, gradeIdentification, gradeProperty, gradeRoute, summarise, type CaseResult } from "./scoring.ts";

const ENGINE_VERSION = "cie-0.1";
const FN_BASE = `${Deno.env.get("SUPABASE_URL")}/functions/v1`;

async function callFn(name: string, body: unknown, token: string) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 90_000);
  try {
    const r = await fetch(`${FN_BASE}/${name}`, {
      method: "POST", signal: ctrl.signal,
      headers: { "Content-Type": "application/json", apikey: Deno.env.get("SUPABASE_ANON_KEY") ?? "", Authorization: `Bearer ${token}`, "x-forwarded-for": "benchmark" },
      body: JSON.stringify(body),
    });
    const data = await r.json().catch(() => null);
    if (!r.ok) return { error: data?.error ?? `HTTP ${r.status}` };
    return data ?? { error: "empty reply" };
  } catch (e) {
    return { error: e instanceof Error && e.name === "AbortError" ? "timed out after 90 s" : String(e).slice(0, 160) };
  } finally { clearTimeout(timer); }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const admin = adminClient();
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: u } = await admin.auth.getUser(token);
  if (!u?.user) return json({ error: "Admins only." }, 403);
  const { data: isAdmin } = await admin.rpc("has_role", { _user_id: u.user.id, _role: "admin" });
  if (!isAdmin) return json({ error: "Admins only." }, 403);
  if (await rateLimited(admin, req, "benchmark", 2, 600_000)) return json({ error: "The benchmark was run recently. Please wait 10 minutes." }, 429);

  const started = Date.now();
  async function runCase(c: Case): Promise<CaseResult> {
    const t0 = Date.now();
    const base = { id: c.id, category: c.category, task: c.task, input: c.input, expected: c.expected };
    try {
      if (c.category === "identification") return { ...base, ...gradeIdentification(c, await resolveCompound(admin, { name: c.input })), ms: Date.now() - t0 };
      if (c.category === "property") return { ...base, ...gradeProperty(c, await descriptors(c.input)), ms: Date.now() - t0 };
      if (c.category === "route") {
        const r = await callFn("retrosynthesis", { smiles: c.input }, token);
        // deno-lint-ignore no-explicit-any
        const routes = await Promise.all((Array.isArray(r?.routes) ? r.routes : []).map(async (x: any) => ({
          name: x.name as string | undefined,
          startingMaterials: await Promise.all((x.startingMaterials ?? []).map(async (s: string) => (await canonical(String(s)).catch(() => null)) ?? String(s))),
        })));
        return { ...base, ...gradeRoute((await canonical(c.precursor!)) ?? c.precursor!, r, routes), ms: Date.now() - t0 };
      }
      return { ...base, ...gradeAnswer(c, await callFn("orchestrator", { question: c.input }, token)), ms: Date.now() - t0 };
    } catch (e) {
      return { ...base, outcome: "error", detail: `Could not be run: ${String(e).slice(0, 160)}`, ms: Date.now() - t0 };
    }
  }
  const of = (...cats: string[]) => CASES.filter((c) => cats.includes(c.category));
  // Questions go one at a time so the AI services are not flooded; the other groups run alongside.
  const [direct, routes, asked] = await Promise.all([
    Promise.all(of("identification", "property").map(runCase)),
    Promise.all(of("route").map(runCase)),
    (async () => { const out: CaseResult[] = []; for (const c of of("safety", "question", "trap")) out.push(await runCase(c)); return out; })(),
  ]);
  const order = new Map(CASES.map((c, i) => [c.id, i]));
  const results = [...direct, ...routes, ...asked].sort((a, b) => order.get(a.id)! - order.get(b.id)!);

  const summary = {
    schema: 2,
    dataset_version: DATASET_VERSION, dataset_title: DATASET_TITLE, sample_count: results.length,
    engine_version: ENGINE_VERSION, method: METHOD, limitations: LIMITATIONS,
    metrics: summarise(results),
    not_run: results.filter((r) => r.outcome === "error").length,
    notices: [...new Set(results.flatMap((r) => r.notices ?? []))],
    models: [...new Set(results.map((r) => r.model).filter(Boolean))],
    duration_ms: Date.now() - started,
  };
  const { data: saved, error } = await admin.from("benchmark_runs").insert({ engine_version: ENGINE_VERSION, summary, results }).select("id, created_at").single();
  if (error) return json({ error: `The run finished but could not be saved: ${error.message}` }, 500);
  return json({ id: saved.id, created_at: saved.created_at, summary, results });
});
