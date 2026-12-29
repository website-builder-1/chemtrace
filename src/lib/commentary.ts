// Rules for the AI route commentary (CHE-46). Pure and unit-tested.
// The commentary may only state reagents, conditions, green metrics and prices that the route panel
// shows. `commentaryFacts` collects exactly what the panel displays; `factSheet` is the only route
// data the model is given; `checkCommentary` is applied to everything the model writes before it is
// shown: a sentence that contradicts the panel is removed, and one the panel does not back is marked.
import type { PipelineResults, SynthesisRoute } from '@/types/chemtrace';
import { computeGreenMetrics } from './greenChem';
import { convertCurrency, fmt, formatCurrency, isCurrency, type Currency } from './currency';
import { enrichReagents, identify, isPlaceholder, normName, substanceNames, type CatalogProduct, type CatalogState } from './procurement';
import { formatUses, routeReagents } from './invoice';

export interface StepFact {
  id: string; number: number; description: string;
  solvent?: string; catalyst?: string; reagents?: string; temperature?: string; pressure?: string; time?: string; source?: string;
  materials: string[];
}
export interface MaterialFact {
  id: string; key: string; name: string; names: string[]; steps: number[]; uses: string;
  supplier: string; cas: string; pack?: string; price?: string; amounts: number[]; freshness: string; url?: string;
}
export interface CommentaryFacts {
  molecule: string; route: string; location: string; batchMg: number; currency: Currency; evidence?: string; note: string;
  catalogue: CatalogState;
  metrics: { yieldPercent: number; costPerGram: string; batchEstimate: string; score: number; steps: number;
    atomEconomyPct: number; pmi: number; eFactor: number; rating: string; basis: string; amounts: number[] };
  steps: StepFact[];
  materials: MaterialFact[];
  /** Used to recognise substance names in the model's text. */
  catalog: CatalogProduct[];
}

const clean = (v?: string) => (isPlaceholder(v) ? undefined : v!.trim());

/** Everything the route panel shows about the selected route, and nothing else. */
export function commentaryFacts(results: Pick<PipelineResults, 'molecule' | 'location' | 'batchSizeMg'>, route: SynthesisRoute,
  cat: CatalogProduct[], state: CatalogState, currency: Currency, now = Date.now()): CommentaryFacts {
  const green = computeGreenMetrics(results.molecule, route);
  const rows = enrichReagents(routeReagents(route), cat, state, now);
  const species = new Set(route.steps.flatMap(s => (s.reactionSmiles ?? '').split(/>>|\./)).map(x => x.trim()).filter(Boolean));
  const materials: MaterialFact[] = rows.map((r, i) => {
    const key = identify(r.name, cat, r.smiles).key;
    const listed = cat.filter(p => `m:${normName(p.material_key)}` === key).flatMap(p => [p.material_key, ...(p.aliases ?? [])]);
    const names = [...new Set([r.name, ...(r.listedAs ?? []).filter(x => !species.has(x)), ...listed].map(normName))].filter(Boolean);
    const priced = r.unitPrice != null && r.priceCurrency != null;
    const amounts = priced ? [convertCurrency(r.unitPrice!, r.priceCurrency!, currency), r.unitPrice!] : [];
    return {
      id: `P${i + 1}`, key, name: r.name, names, steps: [...new Set((r.usedIn ?? []).map(u => u.step))], uses: formatUses(r.usedIn),
      supplier: r.supplier, cas: r.cas, pack: r.packSize,
      price: priced ? `${formatCurrency(r.unitPrice!, r.priceCurrency!, currency)} per ${r.packSize} pack` : undefined,
      amounts, freshness: r.availability, url: r.productUrl,
    };
  });
  const steps: StepFact[] = route.steps.map(s => ({
    id: `S${s.number}`, number: s.number, description: s.description,
    solvent: clean(s.conditions?.solvent), catalyst: clean(s.conditions?.catalyst), reagents: clean(s.conditions?.reagents),
    temperature: clean(s.conditions?.temperature), pressure: clean(s.conditions?.pressure), time: clean(s.conditions?.time),
    source: clean(s.conditions?.source),
    materials: materials.filter(m => m.steps.includes(s.number)).map(m => m.name),
  }));
  const cost = fmt(route.costPerGram, currency), batch = fmt(route.batchEstimate, currency);
  return {
    molecule: results.molecule.name, route: route.name, location: results.location, batchMg: results.batchSizeMg, currency,
    evidence: route.evidence, note: route.decisionReason ?? '', catalogue: state,
    metrics: { yieldPercent: route.yieldPercent, costPerGram: cost, batchEstimate: batch, score: route.score, steps: route.steps.length,
      atomEconomyPct: green.atomEconomyPct, pmi: green.pmi, eFactor: green.eFactor, rating: green.rating, basis: green.basis,
      amounts: [convertCurrency(route.costPerGram, 'GBP', currency), convertCurrency(route.batchEstimate, 'GBP', currency)] },
    steps, materials, catalog: cat,
  };
}

const MISSING = 'not in the route data';

/** The route data handed to the model: the same values the panel shows, each with the id it must cite. */
export function factSheet(f: CommentaryFacts): string {
  const m = f.metrics;
  const lines = [
    `Molecule: ${f.molecule}. Production location: ${f.location}. Batch: ${f.batchMg} mg. Currency: ${f.currency}.`,
    `Route: ${f.route}${f.evidence ? ` (evidence: ${f.evidence})` : ''}.`,
    `[M] Metrics: estimated yield ${m.yieldPercent}% (whole route; step yields are ${MISSING}). Cost per gram ${m.costPerGram}. Batch materials estimate ${m.batchEstimate}. Score ${m.score.toFixed(2)}. Steps ${m.steps}. Atom economy ${m.atomEconomyPct}%. PMI ${m.pmi} kg/kg. E-factor ${m.eFactor}. Green chemistry rating ${m.rating}. ${m.basis}.`,
    ...(f.note ? [`[D] Route note: ${f.note}`] : []),
    ...f.steps.map(s => `[${s.id}] Step ${s.number}: ${s.description}. Materials: ${s.materials.join(', ') || MISSING}. Catalyst: ${s.catalyst ?? 'none listed'}. Reagents: ${s.reagents ?? 'none listed'}. Solvent: ${s.solvent ?? 'none listed'}. Temperature: ${s.temperature ?? MISSING}. Pressure: ${s.pressure ?? MISSING}. Time: ${s.time ?? MISSING}.${s.source ? ` Source: ${s.source}.` : ''}`),
    f.catalogue === 'ready' ? 'Materials and supplier catalogue prices:' : 'Materials (the supplier catalogue is not available, so no prices are known):',
    ...f.materials.map(x => `[${x.id}] ${x.name} (${x.uses}): ${x.supplier}${x.cas && x.cas !== '—' ? `, CAS ${x.cas}` : ''}, ${x.price ?? `no catalogue price${x.pack ? ` (${x.pack}, quote on request)` : ''}`}${x.price ? `, ${x.freshness}` : ''}.`),
  ];
  return lines.join('\n');
}

// ---------- reading the model's text ----------

const CITE = /\[\s*((?:S\d+|M|D|P\d+)(?:\s*[,;]\s*(?:S\d+|M|D|P\d+))*)\s*\]/g;
const MARK = /\s*\*⚠[^*]*\*/g;
/** The text without the notes this module adds. */
export const stripMarks = (md: string) => md.replace(MARK, '');

const plain = (s: string) => s
  .replace(/[₀-₉]/g, d => String(d.charCodeAt(0) - 0x2080))
  .replace(/[–—−‑]/g, '-').replace(/\\(?:text|mathrm|ce|,)/g, ' ').replace(/[{}_*`\\]/g, '');

const ELEMENTS = new Set(('H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge As Se Br Kr Rb Sr Y Zr Nb Mo Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce W Re Os Ir Pt Au Hg Tl Pb Bi ' +
  'Ph Me Et Ac Bu Pr Ts Bn Tf Ms').split(' '));
const FORMULA = /(?<![A-Za-z0-9])((?:[A-Z][a-z]?\d*|\((?:[A-Z][a-z]?\d*)+\)\d*){2,})(?![A-Za-z0-9(])/g;
/** Abbreviations without a digit, matched with their capitals so ordinary words are never read as substances. */
const SHORT = ['HF', 'CO', 'HCl', 'HBr', 'DCM', 'THF', 'TEA', 'MeOH', 'EtOH', 'NaOH', 'KOH', 'DMF', 'DMSO', 'MeCN', 'EtOAc', 'Pd/C', 'H2', 'O2', 'N2', 'Cl2', 'Br2'];
const COMMON = ['aluminium chloride', 'aluminum chloride', 'aluminium trichloride', 'sodium hydroxide', 'potassium hydroxide', 'toluene', 'acetonitrile',
  'ethyl acetate', 'diethyl ether', 'hexane', 'heptane', 'acetone', 'chloroform', 'benzene', 'pyridine', 'nitric acid', 'sodium borohydride',
  'palladium on carbon', 'thionyl chloride', 'acetyl chloride', 'dimethylformamide', 'dimethyl sulfoxide', 'zeolite'];
const SALT = /\b[a-z]+(?:ium|inum) (?:[a-z]+ )?[a-z]+(?:ide|ate|ite)\b/g;
const HEDGE = /\b(alternativ\w*|instead|replac\w*|substitut\w*|could|might|may|other|option\w*|compar\w*|rather than|unlike|tradition\w*|classic\w*|older|conventional\w*|avoid\w*|whereas|versus|vs|not (?:part|used|in|among))\b/i;
const HAZARD = /\b(mild\w*|benign|harmless|non-?toxic|non-?hazardous|innocuous|gentle|low[- ]toxicity)\b/i;
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const hasName = (text: string, name: string) => new RegExp(`(?<![a-z0-9])${esc(name)}(?![a-z0-9])`).test(text);

interface Mention { text: string; inRoute: boolean; material?: MaterialFact }

function mentions(sentence: string, f: CommentaryFacts): Mention[] {
  const lower = sentence.toLowerCase();
  const found = new Map<string, string>();
  for (const m of sentence.matchAll(FORMULA)) {
    const t = m[1];
    if (!/\d/.test(t) || /^C\d+H\d+/.test(t)) continue;
    if ((t.match(/[A-Z][a-z]?/g) ?? []).every(x => ELEMENTS.has(x))) found.set(t.toLowerCase(), t);
  }
  SHORT.forEach(s => { if (new RegExp(`(?<![A-Za-z0-9])${esc(s)}(?![A-Za-z0-9])`).test(sentence)) found.set(s.toLowerCase(), s); });
  const long = [...substanceNames(f.catalog).flatMap(v => v.names), ...f.materials.flatMap(m => m.names), ...COMMON].filter(n => n.length > 4 && /^[a-z][a-z ,'-]+$/.test(n));
  long.forEach(n => { if (hasName(lower, n)) found.set(n, n); });
  for (const m of lower.matchAll(SALT)) found.set(m[0], m[0]);
  const routeNames = f.materials.flatMap(m => m.names);
  const out: Mention[] = [];
  const seen = new Set<string>();
  for (const [n, text] of found) {
    const key = identify(n, f.catalog).key;
    const material = f.materials.find(m => m.key === key) ?? f.materials.find(m => m.names.some(r => r === n || (n.length >= 3 && r.includes(n)) || (r.length >= 4 && n.includes(r))));
    const id = material?.key ?? key;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ text, inRoute: !!material || routeNames.includes(n), material });
  }
  return out;
}

type Kind = 'temperature' | 'pressure' | 'time';
const NUM = '(?<![\\d.])(-?\\d+(?:\\.\\d+)?)(?:\\s*(?:-|to)\\s*(-?\\d+(?:\\.\\d+)?))?';
const UNITS: Record<Kind, { re: RegExp; base: (v: number, unit: string) => number; tol: (v: number) => number }> = {
  temperature: { re: new RegExp(`${NUM}[\\s,]*\\^?\\s*(°\\s*C|º\\s*C|circ\\s*C|℃|deg(?:rees)?\\.?\\s*C)(?![a-z])`, 'gi'), base: v => v, tol: () => 0.5 },
  pressure: { re: new RegExp(`${NUM}\\s*(bar|atm|psi|mpa|kpa)\\b`, 'gi'), tol: v => Math.abs(v) * 0.05,
    base: (v, u) => v * ({ bar: 0.98692, atm: 1, psi: 0.068046, mpa: 9.8692, kpa: 0.0098692 } as Record<string, number>)[u.toLowerCase()] },
  time: { re: new RegExp(`${NUM}\\s*(h|hr|hrs|hours?|min|mins|minutes?)\\b`, 'gi'), tol: () => 0.01, base: (v, u) => (/^h/i.test(u) ? v * 60 : v) },
};
const ROOM = /\b(room temperature|ambient temperature|rt)\b/i;

function readings(text: string | undefined, kind: Kind): number[] {
  if (!text) return [];
  const t = plain(text), out: number[] = [];
  for (const m of t.matchAll(UNITS[kind].re)) [m[1], m[2]].filter(Boolean).forEach(v => out.push(UNITS[kind].base(Number(v), m[3])));
  if (kind === 'temperature' && ROOM.test(t)) out.push(20, 25);
  return out;
}

const stepLink = (n: number) => `[step ${n}](#route-step-${n})`;
const METRICS_LINK = '[route metrics](#route-metrics)';
const GENERAL = 'AI general knowledge, not in the route data';

interface Verdict { step: number | null; cited: boolean; conflicts: string[]; reasons: string[] }

function stepOf(text: string, cites: string[], f: CommentaryFacts, found: Mention[]): number | null | undefined {
  const valid = (n: number) => f.steps.some(s => s.number === n);
  const explicit = [...new Set([...text.matchAll(/\bstep\s*(\d+)/gi)].map(m => Number(m[1])).filter(valid))];
  if (explicit.length) return explicit.length === 1 ? explicit[0] : null;
  const cited = [...new Set(cites.filter(c => c[0] === 'S').map(c => Number(c.slice(1))))];
  if (cited.length) return cited.length === 1 ? cited[0] : null;
  const lower = text.toLowerCase();
  const stems = f.steps.map(s => new Set((s.description.toLowerCase().match(/[a-z]{6,}/g) ?? []).map(w => w.slice(0, 7))));
  const byWord = f.steps.filter((s, i) => [...stems[i]].some(w => lower.includes(w) && stems.every((o, j) => j === i || !o.has(w))));
  if (byWord.length) return byWord.length === 1 ? byWord[0].number : null;
  const single = [...new Set(found.filter(x => x.material?.steps.length === 1).map(x => x.material!.steps[0]))];
  if (single.length) return single.length === 1 ? single[0] : null;
  return undefined;
}

function judge(raw: string, f: CommentaryFacts, inherited: number | null): Verdict {
  const ids = new Set(['M', ...(f.note ? ['D'] : []), ...f.steps.map(s => s.id), ...f.materials.map(m => m.id)]);
  const cites = [...raw.matchAll(CITE)].flatMap(m => m[1].split(/\s*[,;]\s*/)).filter(c => ids.has(c));
  const text = plain(raw.replace(CITE, ' '));
  const found = mentions(text, f);
  const own = stepOf(text, cites, f, found);
  const step = own === undefined ? inherited : own;
  const conflicts: string[] = [], reasons: string[] = [];
  const at = step != null ? ` for step ${step}` : '';
  const pool = step != null ? f.steps.filter(s => s.number === step) : f.steps;
  const shown = (kind: Kind) => pool.filter(s => s[kind]).map(s => `${s[kind]} (${stepLink(s.number)})`).join(', ');

  (['temperature', 'pressure', 'time'] as Kind[]).forEach(kind => {
    const stated: number[][] = [...text.matchAll(UNITS[kind].re)].map(m => [m[1], m[2]].filter(Boolean).map(v => UNITS[kind].base(Number(v), m[3])));
    if (kind === 'temperature' && ROOM.test(text)) stated.push([20, 25]);
    const sets = pool.map(s => readings(s[kind], kind));
    for (const values of stated) {
      const ok = sets.some(set => set.length > 0 && values.every(v => v >= Math.min(...set) - UNITS[kind].tol(v) && v <= Math.max(...set) + UNITS[kind].tol(v)));
      if (ok) continue;
      if (sets.every(set => set.length === 0)) reasons.push(`the ${kind}${at} is not in the route data`);
      else conflicts.push(`the route panel gives the ${kind}${at} as ${shown(kind)}`);
    }
  });

  const m = f.metrics;
  const metric = (name: string, re: RegExp, value: number) => {
    for (const hit of text.matchAll(re)) {
      const tail = text.slice(hit.index! + hit[0].length, hit.index! + hit[0].length + 70).split(/;|\bE[\s-]?factor\b|\bPMI\b|atom[\s-]econom|yield/i)[0];
      const head = text.slice(Math.max(0, hit.index! - 14), hit.index!).match(/(\d+(?:\.\d+)?)\s*(?:%|kg\/kg)?\s*$/);
      const n = head?.[1] ?? tail.replace(/step\s*\d+/gi, '').match(/(\d+(?:\.\d+)?)/)?.[1];
      if (n == null) continue;
      const noted = new RegExp(`${re.source}[^.;]{0,40}?${esc(n)}|${esc(n)}\\s*%?\\s*${re.source}`, 'i').test(plain(f.note));
      if (Math.abs(Number(n) - value) > 0.051 && !noted) conflicts.push(`the route panel gives the ${name} as ${value}${name === 'atom economy' ? '%' : ''} (${METRICS_LINK})`);
    }
  };
  metric('E-factor', /\bE[\s-]?factor\b/gi, m.eFactor);
  metric('PMI', /\bPMI\b|process mass intensity/gi, m.pmi);
  metric('atom economy', /atom[\s-]econom\w*/gi, m.atomEconomyPct);
  for (const hit of text.matchAll(/yield\w*/gi)) {
    const tail = text.slice(hit.index!, hit.index! + 45).match(/(\d+(?:\.\d+)?)\s*%/);
    const head = text.slice(Math.max(0, hit.index! - 30), hit.index!).match(/(\d+(?:\.\d+)?)\s*%\s*(?:[a-z-]+\s){0,2}$/i);
    const n = head?.[1] ?? tail?.[1];
    if (n == null || Math.abs(Number(n) - m.yieldPercent) <= 0.051) continue;
    if (/\b(overall|whole|route|process|total)\b/i.test(text)) conflicts.push(`the route panel gives the estimated yield as ${m.yieldPercent}% (${METRICS_LINK})`);
    else reasons.push('step yields are not in the route data');
  }

  const allowed = [...m.amounts, ...f.materials.flatMap(x => x.amounts)];
  for (const hit of text.matchAll(/(£|\$|€|\b(?:GBP|USD|EUR))\s?(\d[\d,]*(?:\.\d+)?)/g)) {
    const v = Number(hit[2].replace(/,/g, ''));
    if (allowed.some(a => Math.abs(a - v) < 0.006 || (Number.isInteger(v) && Math.round(a) === v))) continue;
    const priced = found.filter(x => x.material?.price).map(x => x.material!);
    if (priced.length) conflicts.push(...priced.map(x => `the supplier catalogue lists ${x.name} at ${x.price} (${x.url ? `[${x.supplier}](${x.url})` : x.supplier}, ${x.freshness})`));
    else if (/\b(per gram|cost|batch|route)\b|\/\s?g\b/i.test(text) && !found.length) conflicts.push(`the route panel gives the cost as ${m.costPerGram} per gram and ${m.batchEstimate} for the batch materials (${METRICS_LINK})`);
    else reasons.push('this price is not in the supplier catalogue');
  }

  const foreign = found.filter(x => !x.inRoute).map(x => x.text);
  if (foreign.length) {
    const be = foreign.length > 1 ? 'are' : 'is';
    if (step != null && !HEDGE.test(text)) {
      const s = f.steps.find(x => x.number === step)!;
      conflicts.push(`${foreign.join(', ')} ${be} not in this route; the route panel lists ${s.materials.join(', ') || 'no materials'} for ${stepLink(step)}`);
    } else reasons.push(`${foreign.join(', ')} ${be} not among this route's materials`);
  }
  if (HAZARD.test(text) && found.length) {
    reasons.push(`hazard or strength wording is not in the route data; check the safety data for ${found.map(x => `[${x.text}](https://pubchem.ncbi.nlm.nih.gov/#query=${encodeURIComponent(x.material?.name ?? x.text)})`).join(', ')}`);
  }
  return { step: own === undefined ? inherited : own, cited: cites.length > 0, conflicts: [...new Set(conflicts)], reasons: [...new Set(reasons)] };
}

function linkCites(raw: string, f: CommentaryFacts): string {
  return raw.replace(CITE, (_, list: string) => {
    const links = list.split(/\s*[,;]\s*/).map(id => {
      if (id === 'M') return METRICS_LINK;
      if (id === 'D') return f.note ? '[route note](#route-notes)' : '';
      if (id[0] === 'S') return f.steps.some(s => s.id === id) ? stepLink(Number(id.slice(1))) : '';
      const mat = f.materials.find(x => x.id === id);
      return mat ? `[${mat.name}: ${mat.supplier}](${mat.url ?? '#route-procurement'})` : '';
    }).filter(Boolean);
    return links.length ? `(${[...new Set(links)].join(', ')})` : '';
  });
}

const ABBREV = { test: (t: string) => /\b(?:e\.g|i\.e|ca|approx|vs|etc|fig|no|eq|equiv|cf|al|conc|aq|wt|temp)\.$/i.test(t) || /(?:^|\s)[A-Z]\.$/.test(t) };
function sentences(text: string): string[] {
  const out: string[] = [];
  let start = 0;
  for (const m of text.matchAll(/[.!?]["')\]*_]*\s+(?=["“(\[*_]*[A-Z0-9])/g)) {
    const end = m.index! + m[0].length;
    if (ABBREV.test(text.slice(start, m.index! + 1))) continue;
    out.push(text.slice(start, end)); start = end;
  }
  if (start < text.length) out.push(text.slice(start));
  return out;
}

const note = (label: string, parts: string[]) => `*⚠ ${label}: ${parts.join('; ').replace(/\*/g, '')}.*`;
const REMOVED = 'Removed, a statement here contradicted the route panel';
const UNVERIFIED = 'Unverified';

export interface CheckedCommentary { markdown: string; backed: number; unverified: number; removed: number; conflicts: string[] }

/**
 * What may be shown of the model's text. A sentence that contradicts the route panel is replaced by a
 * note giving the panel's value; a sentence the route data does not back is kept and marked unverified.
 */
export function checkCommentary(text: string, f: CommentaryFacts): CheckedCommentary {
  const res: CheckedCommentary = { markdown: '', backed: 0, unverified: 0, removed: 0, conflicts: [] };
  const out: string[] = [];
  let fence = false, math = false, heading: number | null = null, ctx: number | null = null;
  let table: { conflicts: string[]; reasons: string[]; uncited: boolean; body: boolean } | null = null;
  const endTable = () => {
    if (!table) return;
    if (table.conflicts.length) out.push('', note(`${REMOVED} (table row)`, table.conflicts));
    const reasons = [...table.reasons, ...(table.uncited ? ['table rows without a route reference are AI general knowledge, not in the route data'] : [])];
    if (reasons.length) out.push('', note(UNVERIFIED, reasons));
    table = null;
  };
  for (const line of stripMarks(text).split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) { endTable(); fence = !fence; out.push(line); continue; }
    if (/^\s*\$\$\s*$/.test(line)) { endTable(); math = !math; out.push(line); continue; }
    if (fence || math) { out.push(line); continue; }
    if (/^\s*\|/.test(line)) {
      table ??= { conflicts: [], reasons: [], uncited: false, body: false };
      if (/^\s*\|[\s:|-]+\|?\s*$/.test(line)) { table.body = true; out.push(line); continue; }
      const v = judge(line, f, ctx);
      if (v.conflicts.length) { res.removed++; res.conflicts.push(...v.conflicts); table.conflicts.push(...v.conflicts.filter(c => !table!.conflicts.includes(c))); continue; }
      if (v.reasons.length) { res.unverified++; table.reasons.push(...v.reasons.filter(r => !table!.reasons.includes(r))); }
      else if (table.body) { if (v.cited) res.backed++; else { res.unverified++; table.uncited = true; } }
      out.push(linkCites(line, f));
      continue;
    }
    endTable();
    if (!line.trim()) { ctx = heading; out.push(line); continue; }
    const [, prefix, body] = line.match(/^(\s*(?:#{1,6}\s+|>\s*|(?:[-*+]|\d+[.)])\s+)?)([\s\S]*)$/)!;
    const isHeading = /^\s*#/.test(prefix) || /^\*\*[^*]+\*\*:?\s*$/.test(body.trim());
    let built = '', run: string[] = [];
    const flush = () => { if (run.length) { built = `${built.trimEnd()} ${note(UNVERIFIED, run)} `; run = []; } };
    for (const s of sentences(body)) {
      const v = judge(s, f, ctx);
      ctx = v.step;
      if (v.conflicts.length) {
        flush(); res.removed++; res.conflicts.push(...v.conflicts);
        built += `${note(REMOVED, v.conflicts)} `;
        continue;
      }
      const statement = !isHeading && !/[?:]\s*$/.test(s.trim()) && plain(s).trim().split(/\s+/).length >= 5;
      // Saying that the route data has no value for something is not a claim that needs backing.
      const absent = /\bnot (?:\w+ ){0,2}in the route data\b/i.test(s);
      const reasons = v.reasons.length ? v.reasons : (!v.cited && statement && !absent ? [GENERAL] : []);
      if (reasons.length) { res.unverified++; reasons.forEach(r => { if (!run.includes(r)) run.push(r); }); }
      else { flush(); if (v.cited) res.backed++; }
      built += linkCites(s, f);
    }
    flush();
    if (isHeading) heading = ctx;
    out.push(prefix + built.trimEnd());
  }
  endTable();
  res.markdown = out.join('\n');
  res.conflicts = [...new Set(res.conflicts)];
  return res;
}

// ---------- incomplete generation ----------

const endsCleanly = (text: string) => {
  const t = text.trimEnd();
  if (!t) return true;
  const last = t.split('\n').pop()!;
  if (/^\s*(\||```|~~~|\$\$)/.test(last) || /\|\s*$/.test(last)) return true;
  return /[.!?:]$/.test(t.replace(CITE, '').replace(/["')\]*_`\s]+$/, ''));
};

/** Did the answer finish? `finishReason` is what the model reported; `done` is whether the stream closed properly. */
export function generationState(o: { finishReason?: string | null; done: boolean; failed?: boolean; text: string }): 'complete' | 'stopped' {
  if (o.failed) return 'stopped';
  if (o.finishReason) return o.finishReason === 'stop' ? 'complete' : 'stopped';
  return o.done && endsCleanly(o.text) ? 'complete' : 'stopped';
}

/** The text up to its last finished sentence, so an answer that is still arriving or was cut off never shows half a sentence. */
export function finishedPart(text: string): string {
  if (endsCleanly(text)) return text.trimEnd();
  let cut = text.lastIndexOf('\n');
  for (const m of text.matchAll(/[.!?]["')\]*_]*(?=\s)/g)) {
    const end = m.index! + m[0].length;
    if (end > cut && !ABBREV.test(text.slice(Math.max(0, m.index! - 8), m.index! + 1))) cut = end;
  }
  return cut > 0 ? text.slice(0, cut).trimEnd() : '';
}

export const CONTINUE_PROMPT = 'Your previous answer stopped before it was finished. Continue it from exactly where it ended: start with the next sentence, do not repeat or summarise what you already wrote, and follow the same rules.';

/** A stopped answer plus its continuation, joined at the last finished sentence. */
export function joinContinuation(partial: string, more: string): string {
  const head = finishedPart(partial), tail = more.trimStart();
  if (!head) return tail;
  const block = /^\n/.test(more.replace(/^[ \t]+/, '')) || /^(#{1,6}\s|[-*+]\s|\d+[.)]\s|\|)/.test(tail) || /^\s*(#{1,6}\s|[-*+]\s|\d+[.)]\s|\|)/.test(head.split('\n').pop()!);
  return `${head}${block ? '\n' : ' '}${tail}`;
}
