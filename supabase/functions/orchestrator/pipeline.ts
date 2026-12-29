// Research answer pipeline: analyse → retrieve → compose → verify, with every dependency injected so the
// rules below are unit-tested (src/test/research.test.ts). No network or database access in this file.
//
// Rules:
//  - Chemical names are still recognised when the analysis model is unavailable (rule-based fallback).
//  - With no retrieved sources the answer says so and no model is asked to write one.
//  - Every fallback (analysis, literature, answer model, claim check) is reported in `notices`.
import { extractJson } from "../_shared/json.ts";
import { candidateEntities, topicTerms } from "../_shared/researchText.ts";

export type Tier = "easy" | "medium" | "hard";
export type Label = "documented" | "supported" | "hypothesis" | "insufficient";
export interface Claim { text: string; label: Label; evidence: string[] }
export interface Source { kind: string; title: string; source: string; excerpt: string; url?: string; year?: number; journal?: string; doi?: string; score?: number; n?: number }
export interface Evidence extends Source { id: string }
export interface Notice { code: string; message: string }
// deno-lint-ignore no-explicit-any
export type Compound = { canonical_smiles: string; name?: string | null } & Record<string, any>;

export interface Deps {
  /** Model-based question analysis. Throws when no model is available; null when its reply is unusable. */
  analyse(question: string): Promise<{ entities: string[]; searchQuery?: string; tier?: Tier } | null>;
  /** Confirms a candidate name or structure against PubChem/RDKit; null when it is not a known compound. */
  resolve(term: string, tier: Tier): Promise<{ compound: Compound; sources: Source[] } | null>;
  /** Literature retrieval; every result must mention one of `entities` when any are given. Throws when the search itself fails. */
  literature(q: { question: string; entities: string[]; terms: string[]; k: number }): Promise<{ sources: Source[]; semantic: boolean }>;
  facts(terms: string[]): Promise<Source[]>;
  /** Answer model. Throws when no model is available. */
  compose(question: string, evidenceBlock: string, tier: Tier): Promise<{ text: string; model: string }>;
  /** Claim-versus-evidence check. Throws when no model is available. */
  verify(items: Array<{ i: number; text: string; evidence: string }>): Promise<Array<{ i: number; supported: boolean }>>;
}

export interface ResearchResult {
  tier: Tier;
  /** answered: written by the model from sources · sources_only: model unavailable, sources listed · no_sources: nothing retrieved. */
  status: "answered" | "sources_only" | "no_sources";
  answer: string; claims: Claim[]; evidence: Evidence[]; compounds: Compound[];
  entities: string[]; notices: Notice[]; trace: string[]; model: string | null;
}

export function heuristicTier(q: string): Tier {
  // "How is X made / manufactured / produced industrially" is a synthesis question, however it is worded.
  if (/(retrosynth|route|synthes|manufactur|produc|prepar|industr|\bma(de|ke|king)\b|mechanism|compare|why|design|optimi[sz]e|contradict|best way)/i.test(q)) return "hard";
  if (/(propert|reaction|condition|yield|solvent|catalyst|toxic|hazard|pka|boiling|melting)/i.test(q)) return "medium";
  return "easy";
}

const RANK: Record<string, number> = { easy: 0, medium: 1, hard: 2 };
const squash = (t: string) => t.toLowerCase().replace(/\s+/g, " ").trim();
const LABELS: Label[] = ["documented", "supported", "hypothesis", "insufficient"];
const cleanId = (x: unknown) => String(x).replace(/[\[\]【】\s]/g, "");

/**
 * Citations are shown as [id]. Models also write 【id】, (R2, D1) or add invisible characters; all are
 * normalised, and citations to ids that were not retrieved are removed.
 */
export function normaliseCitations(answer: string, ids: Set<string>): string {
  return answer
    .replace(/[\u200b-\u200d\u2060\ufeff]/g, "")
    .replace(/【\s*([A-Z]\d+(?:\s*[,;]\s*[A-Z]\d+)*)\s*】/g, "[$1]")
    .replace(/[\[(]\s*([A-Z]\d+(?:\s*[,;]\s*[A-Z]\d+)*)\s*[\])]/g, (m, list: string) => {
      const found = list.split(/[,;]/).map((x) => x.trim());
      // "(R2, D1)" is a citation only if every id is a retrieved source; otherwise it is ordinary text.
      if (m.startsWith("(") && !found.every((id) => ids.has(id))) return m;
      return found.filter((id) => ids.has(id)).map((id) => `[${id}]`).join("");
    });
}

export const NO_SOURCES_ANSWER =
  "**No sources were retrieved for this question, so it has not been researched and there is no evidence-based answer.**\n\n" +
  "Chemtraceit only answers from sources it actually retrieved (compound records, reaction records and published literature). " +
  "Nothing below was looked up, checked or inferred.";

function sourcesOnlyAnswer(evidence: Evidence[]): string {
  return "**The answer model was unavailable, so no written answer was produced.** These are the sources that were retrieved for your question, unsummarised:\n\n" +
    evidence.map((e) => `- **${e.title}** [${e.id}]: ${e.excerpt.slice(0, 280)}${e.excerpt.length > 280 ? "…" : ""}`).join("\n");
}

export async function answerQuestion(input: { question: string; smiles?: string; tier?: Tier | "auto" }, deps: Deps): Promise<ResearchResult> {
  const { question } = input;
  const trace: string[] = [], notices: Notice[] = [];
  const note = (code: string, message: string) => { if (!notices.some((n) => n.code === code)) notices.push({ code, message }); };

  // 1) Which chemicals is the question about? Model first; rule-based fallback when it fails.
  const fixedTier = input.tier && input.tier !== "auto" ? input.tier : null;
  let tier: Tier = fixedTier ?? heuristicTier(question);
  let candidates: string[] = [];
  let usedFallback = false, modelNamedNone = false;
  try {
    const a = await deps.analyse(question);
    if (!a) throw new Error("unusable reply");
    // Only chemicals the question itself names are looked up; names the model adds from memory are dropped.
    const named = a.entities.map((e) => String(e).trim()).filter(Boolean);
    candidates = named.filter((e) => squash(question).includes(squash(e))).slice(0, 4);
    const added = named.filter((e) => !candidates.includes(e));
    // The model may ask for more depth, never less than the wording of the question calls for.
    if (!fixedTier && a.tier && RANK[a.tier] > RANK[tier]) tier = a.tier;
    trace.push(`analysis: model; named ${candidates.join(", ") || "no chemicals"}${added.length ? `; ignored names not in the question: ${added.join(", ")}` : ""}`);
    if (!candidates.length) {
      // The model named nothing: double-check with the rules rather than give up on the compound records.
      candidates = candidateEntities(question);
      if (candidates.length) { usedFallback = true; modelNamedNone = true; trace.push(`analysis: rule-based check tried ${candidates.join(", ")}`); }
    }
  } catch (e) {
    usedFallback = true;
    candidates = candidateEntities(question);
    trace.push(`analysis: model unavailable (${e instanceof Error ? e.message.slice(0, 80) : "error"}); rule-based fallback tried ${candidates.join(", ") || "nothing"}`);
  }
  if (input.smiles) candidates.unshift(input.smiles);

  // 2) Deterministic tools and databases. A candidate counts only if PubChem/RDKit confirm it.
  const sources: Source[] = [];
  const compounds: Compound[] = [], entities: string[] = [];
  for (const term of candidates) {
    if (compounds.length >= 3) break;
    // "acetic acid" resolved: do not also try "acetic" or "acid".
    if (entities.some((e) => e.toLowerCase().includes(term.toLowerCase()))) continue;
    const r = await deps.resolve(term, tier).catch(() => null);
    if (!r || compounds.some((c) => c.canonical_smiles === r.compound.canonical_smiles)) continue;
    compounds.push(r.compound); entities.push(term); sources.push(...r.sources);
  }
  trace.push(`entities: ${entities.join(", ") || "none"}; tier: ${tier}; ${compounds.length} compound(s) confirmed`);
  if (usedFallback && !(modelNamedNone && !entities.length)) {
    note("analysis_fallback", `${modelNamedNone ? "The question-analysis model named no chemicals" : "The question-analysis model was unavailable or gave an unusable reply"}, so a rule-based fallback picked out the chemical names${entities.length ? ` (${entities.join(", ")})` : ""}. It can miss or misread unusual names.`);
  }
  // Names that were tried but are not known compounds. Published sources must still mention them.
  const unconfirmed = candidates.filter((c) => !entities.some((e) => e.toLowerCase().includes(c.toLowerCase())))
    .filter((c, _i, all) => !all.some((o) => o !== c && o.toLowerCase().includes(c.toLowerCase())));
  if (!entities.length) {
    note("no_entities", unconfirmed.length
      ? `No known compound was found for ${unconfirmed.map((u) => `"${u}"`).join(", ")}, so no compound or reaction records were looked up. Check the spelling or paste the SMILES.`
      : "No chemical name or structure was recognised in the question, so no compound or reaction records were looked up. Name the compound (for example \"paracetamol\") or paste its SMILES.");
  }
  const mustMention = entities.length ? entities : unconfirmed;

  const terms = topicTerms(question, mustMention);
  if (tier !== "easy" || compounds.length === 0) {
    try {
      const lit = await deps.literature({ question, entities: mustMention, terms, k: tier === "hard" ? 8 : 5 });
      sources.push(...lit.sources.map((s) => ({ ...s, kind: "literature" })));
      trace.push(`literature: ${lit.sources.length} source(s)${lit.semantic ? "" : " (keyword matching only)"}`);
      if (!lit.sources.length) note("literature_empty", "The literature search found no published sources for this question.");
      else if (!lit.semantic) note("keyword_only", "Meaning-based literature search was unavailable, so published sources were matched by keywords only and relevant papers may be missing.");
    } catch (e) {
      trace.push(`literature: search failed (${e instanceof Error ? e.message.slice(0, 80) : "error"})`);
      note("literature_failed", "The literature search could not be run, so no published sources were checked.");
    }
  } else trace.push("literature: not searched at this depth");
  sources.push(...await deps.facts([...entities, ...terms]).catch(() => []));

  const prefix: Record<string, string> = { database: "D", reaction: "R", literature: "L", validated: "V" };
  const evidence: Evidence[] = sources.map((s, i) => ({ ...s, id: `${prefix[s.kind] ?? "S"}${i + 1}` }));
  const ids = new Set(evidence.map((e) => e.id));
  const base = { tier, evidence, compounds, entities, notices, trace };

  // 3) Nothing retrieved: say so. No model is asked to write an answer from nothing.
  if (!evidence.length) {
    trace.push("compose: skipped, no sources");
    return { ...base, status: "no_sources", answer: NO_SOURCES_ANSWER, claims: [], model: null };
  }

  // 4) Compose over the evidence only.
  const evidenceBlock = evidence.map((e) => `[${e.id}] (${e.kind}; ${e.source}${e.year ? ", " + e.year : ""}) ${e.title}\n${e.excerpt}`).join("\n\n");
  let composed: { text: string; model: string };
  try { composed = await deps.compose(question, evidenceBlock, tier); }
  catch (e) {
    trace.push(`compose: model unavailable (${e instanceof Error ? e.message.slice(0, 80) : "error"}); sources listed instead`);
    note("compose_fallback", "The answer model was unavailable. No answer was written; the retrieved sources are listed as they are, and no claims were checked.");
    return { ...base, status: "sources_only", answer: sourcesOnlyAnswer(evidence), claims: [], model: null };
  }
  trace.push(`compose: ${composed.model}`);
  // deno-lint-ignore no-explicit-any
  const out: any = extractJson(composed.text) ?? { answer: composed.text, claims: [] };

  // 5) Verification: deterministic citation check, then (hard tier) model check.
  // deno-lint-ignore no-explicit-any
  const claims: Claim[] = (Array.isArray(out.claims) ? out.claims : []).slice(0, 10).map((c: any) => {
    const ev = [...new Set((Array.isArray(c.evidence) ? c.evidence : []).map(cleanId).filter((x: string) => ids.has(x)))] as string[];
    let label: Label = LABELS.includes(c.label) ? c.label : "hypothesis";
    if ((label === "documented" || label === "supported") && ev.length === 0) label = "hypothesis";
    // A source backs a claim only when the claim is drawn from it; "not covered" is backed by nothing.
    return { text: String(c.text ?? ""), label, evidence: label === "insufficient" || label === "hypothesis" ? [] : ev };
  }).filter((c: Claim) => c.text);

  if (tier === "hard" && claims.some((c) => c.label === "documented")) {
    try {
      const toCheck = claims.map((c, i) => ({ i, text: c.text, evidence: c.evidence.map((id) => evidence.find((e) => e.id === id)?.excerpt ?? "").join(" | ").slice(0, 1200) }))
        .filter((c) => c.evidence);
      for (const r of await deps.verify(toCheck)) {
        const c = claims[r.i];
        if (c && c.label === "documented" && r.supported === false) c.label = "supported";
      }
      trace.push("verify: claim-evidence check done");
    } catch {
      trace.push("verify: model check skipped");
      note("verify_skipped", "The model that double-checks claims against their sources was unavailable, so \"documented\" labels rest on the citation check alone.");
    }
  }
  const answer = normaliseCitations(String(out.answer ?? ""), ids);
  if (!claims.some((c) => c.evidence.length) && !/\[[A-Z]\d+\]/.test(answer)) {
    note("uncited", "The answer does not cite any of the retrieved sources, so treat it as unsupported.");
  }
  return { ...base, status: "answered", answer, claims, model: composed.model };
}
