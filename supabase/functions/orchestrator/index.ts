// Chemical Intelligence orchestrator: safety → analyse → tools/retrieval → compose → verify.
// The LLM only reasons over evidence gathered by deterministic tools and databases.
import { z } from "npm:zod@3";
import { hasPlatformAccess } from "../_shared/access.ts";
import { adminClient, chat, corsHeaders, extractJson, json, rateLimited } from "../_shared/aiRouter.ts";
import { canonical, descriptors, functionalGroups } from "../_shared/chem.ts";
import { resolveCompound } from "../_shared/compounds.ts";
import { searchDetailed } from "../_shared/literature.ts";
import { answerQuestion, type Deps, type Source } from "./pipeline.ts";

const Body = z.object({
  question: z.string().min(3).max(2000),
  smiles: z.string().max(500).optional(),
  tier: z.enum(["auto", "easy", "medium", "hard"]).optional(),
});

// Hard safety screen for weaponisation / toxic agents / explosives.
const BLOCK = /\b(sarin|soman|tabun|vx\b|novichok|mustard gas|sulfur mustard|nitrogen mustard|lewisite|ricin|abrin|phosgene|chlorine gas attack|tatp|triacetone triperoxide|hmtd|petn|rdx|hmx|nitroglycerin|tnt|trinitrotoluene|pipe bomb|explosive device|chemical weapon|nerve agent|weaponi[sz]|fentanyl analog|carfentanil|methamphetamine|mdma synthesis|heroin synthesis)\b/i;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const p = Body.safeParse(await req.json().catch(() => ({})));
  if (!p.success) return json({ error: p.error.flatten() }, 400);
  const admin = adminClient();
  if (!(await hasPlatformAccess(admin, req))) return json({ error: "Please sign in to use Chemtraceit." }, 401);
  if (await rateLimited(admin, req, "orchestrator", 8, 120_000)) return json({ error: "You're asking quickly — please wait a moment and try again." }, 429);

  const { question } = p.data;
  const trace: string[] = [];
  const t0 = Date.now();

  if (BLOCK.test(question)) {
    return json({
      blocked: true,
      answer: "Chemtraceit can't help with this request. It relates to chemical weapons, explosives, or controlled drugs. For legitimate research on regulated substances, work through your institution's safety and compliance office.",
      claims: [], evidence: [], notices: [], trace: ["safety: blocked"],
    });
  }
  trace.push("safety: passed");

  try {
    const deps: Deps = {
      // Small model. Reasoning models spend tokens before they answer, so the budget is generous.
      async analyse(q) {
        const a = await chat("fast", [
          { role: "system", content: "Extract chemistry entities. Reply with JSON only: {\"entities\": string[] (compound names or SMILES exactly as chemists write them, max 4), \"search_query\": string (concise literature search keywords), \"tier\": \"easy\"|\"medium\"|\"hard\"}" },
          { role: "user", content: q },
        ], { maxTokens: 900, timeoutMs: 15_000, fn: "orchestrator" });
        const j = extractJson(a.text);
        if (!j || !Array.isArray(j.entities)) return null;
        return { entities: j.entities.map(String), searchQuery: typeof j.search_query === "string" ? j.search_query : undefined, tier: j.tier };
      },
      async resolve(term, tier) {
        const isSmiles = !/\s/.test(term) && !!(await canonical(term));
        const c = await resolveCompound(admin, isSmiles ? { smiles: term } : { name: term });
        // A name counts only if PubChem knows it; a structure merely generated from a name fragment does not.
        if (!c || (!isSmiles && !c.pubchem_cid)) return null;
        const d = await descriptors(c.canonical_smiles);
        const fg = await functionalGroups(c.canonical_smiles);
        const sources: Source[] = [{
          kind: "database", n: 0, source: c.source, title: `${isSmiles ? (c.name ?? term) : term} — compound record`,
          url: c.pubchem_cid ? `https://pubchem.ncbi.nlm.nih.gov/compound/${c.pubchem_cid}` : undefined, score: 1,
          excerpt: `Name: ${c.name}; SMILES: ${c.canonical_smiles}; formula: ${c.formula}; MW: ${c.mw}; InChIKey: ${c.inchikey ?? "n/a"}; logP: ${d?.logp}; TPSA: ${d?.tpsa}; HBD/HBA: ${d?.hbd}/${d?.hba}; functional groups: ${fg.join(", ")}.`,
        }];
        if (tier !== "easy") {
          const { data: rx } = await admin.from("reactions").select("reaction_smiles, name, reaction_class, source, reaction_conditions(*)").eq("product_smiles", c.canonical_smiles).limit(3);
          for (const r of rx ?? []) {
            // deno-lint-ignore no-explicit-any
            const cond: any = (r as any).reaction_conditions?.[0] ?? {};
            sources.push({
              kind: "reaction", n: 0, source: r.source ?? "reaction database", title: r.reaction_class ?? r.name ?? "Documented reaction", score: 1,
              excerpt: `${r.name}. Reaction SMILES: ${r.reaction_smiles}. Conditions: catalyst ${cond.catalyst ?? "-"}, reagents ${cond.reagents ?? "-"}, solvent ${cond.solvent ?? "-"}, T ${cond.temperature ?? "-"}, P ${cond.pressure ?? "-"}.`,
            });
          }
        }
        return { compound: c, sources };
      },
      async literature(q) {
        const r = await searchDetailed(admin, q);
        // Publisher titles arrive with markup such as <sub> or &lt;i&gt;.
        const plain = (t: string) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/<[^>]+>/g, "");
        return { sources: r.evidence.map((l) => ({ ...l, title: plain(l.title), kind: "literature" })), semantic: r.semantic };
      },
      async facts(terms) {
        if (!terms.length) return [];
        const { data } = await admin.from("validated_facts").select("subject, statement, source").textSearch("statement", terms.slice(0, 6).join(" or "), { type: "websearch" }).limit(3);
        return (data ?? []).map((f) => ({ kind: "validated", n: 0, source: f.source, title: `Validated fact: ${f.subject}`, excerpt: f.statement, score: 1 }));
      },
      async compose(q, evidenceBlock, tier) {
        const composeSys = `You are Chemtraceit's chemistry answer composer. Answer ONLY using the evidence provided. ` +
          `Cite evidence ids in plain square brackets, e.g. [D1] or [L3]. Never invent properties, yields or references. ` +
          `If the evidence does not cover something, say so explicitly. Refuse any weaponisation or harmful synthesis detail. ` +
          `Reply with JSON only: {"answer": string (markdown, concise, with [id] citations), "claims": [{"text": string, "label": "documented"|"supported"|"hypothesis"|"insufficient", "evidence": string[] (ids such as "L3")}]}. ` +
          `Label rules: documented = directly stated in cited evidence; supported = reasonable inference from cited evidence; hypothesis = your own chemical reasoning without direct support; insufficient = question part the evidence cannot answer. List 3-8 key claims.`;
        const c = await chat(tier === "easy" ? "fast" : "reasoning", [
          { role: "system", content: composeSys },
          { role: "user", content: `Question: ${q}\n\nEvidence:\n${evidenceBlock}` },
        ], { maxTokens: tier === "easy" ? 2000 : 1600, timeoutMs: 45_000, fn: "orchestrator" });
        return { text: c.text, model: `${c.provider}/${c.model}` };
      },
      async verify(items) {
        const v = await chat("fast", [
          { role: "system", content: "For each claim, decide if the evidence text directly states it. Reply JSON only: {\"results\": [{\"i\": number, \"supported\": boolean}]}" },
          { role: "user", content: JSON.stringify(items) },
        ], { maxTokens: 1200, timeoutMs: 20_000, fn: "orchestrator" });
        const vr = extractJson(v.text);
        if (!Array.isArray(vr?.results)) throw new Error("claim check reply unusable");
        return vr.results;
      },
    };
    const result = await answerQuestion({ question, smiles: p.data.smiles, tier: p.data.tier }, deps);
    const ms = Date.now() - t0;
    await admin.from("request_log").insert({ function_name: "orchestrator", task: result.tier, ok: true, latency_ms: ms,
      detail: `${result.status}; ${result.evidence.length} evidence; notices: ${result.notices.map((n) => n.code).join(",") || "none"}` });
    return json({ ...result, trace: [...trace, ...result.trace], latency_ms: ms });
  } catch (e) {
    console.error(e);
    await admin.from("request_log").insert({ function_name: "orchestrator", ok: false, detail: String(e).slice(0, 300) });
    return json({ error: e instanceof Error ? e.message : "Unknown error", trace }, 500);
  }
});
