import { noteWithoutFigures } from './routeSummary';
import { supabase } from '@/integrations/supabase/client';
import type {
  SynthesisRoute,
  ReagentInfo,
  RiskLevel,
  RouteStep,
} from '@/types/chemtrace';
import { isPlaceholder } from './procurement';

export interface RetrosynthesisResponse {
  valid: boolean;
  canonical_smiles?: string;
  descriptors?: { formula?: string; mw?: number; rings?: number };
  engine?: string;
  cached?: boolean;
  routes?: Array<{
    id: string;
    name: string;
    score: number;
    yieldPercent: number;
    complexity?: number;
    decisionReason: string;
    evidence?: string;
    startingMaterials: string[];
    steps: RouteStep[];
  }>;
  error?: string;
}

/** Heuristic: looks like a SMILES (not a plain English word/name). */
export function looksLikeSmiles(q: string): boolean {
  const s = q.trim();
  if (!s) return false;
  // Names are usually all letters / spaces / hyphens. SMILES contains brackets,
  // explicit bonds, ring digits, charges, or mixed-case atom symbols.
  if (/[\[\]()=#@+\-\\/.%]/.test(s)) return true;
  if (/\d/.test(s) && /[A-Za-z]/.test(s)) return true;
  // Mixed case organic subset like "CCO", "CC(C)O" — uppercase + lowercase atoms.
  if (/[A-Z]/.test(s) && /[a-z]/.test(s) && !/\s/.test(s)) return true;
  return false;
}

export async function runRetrosynthesis(
  smiles: string,
): Promise<RetrosynthesisResponse> {
  const { data, error } = await supabase.functions.invoke('retrosynthesis', {
    body: { smiles },
  });
  if (error) {
    return { valid: false, error: error.message ?? 'Engine unreachable' };
  }
  return data as RetrosynthesisResponse;
}

/**
 * Unpriced procurement entry for a chemical named by the engine. Supplier, country, CAS and price
 * are filled in from the supplier catalogue when the table is shown; no supplier is assumed here.
 */
function defaultReagent(name: string, smiles?: string): ReagentInfo {
  return {
    name,
    smiles,
    cas: '—',
    supplier: 'Not in catalogue',
    country: '—',
    price: 'Search suppliers',
    availability: 'No catalogue price',
    leadDays: 5,
    hazard: 'Consult SDS',
    geoRisk: 'low' as RiskLevel,
    status: 'STANDARD',
    exportControlled: false,
  };
}

/** Convert engine output into the SynthesisRoute shape the UI already renders. */
export function adaptEngineRoutes(
  engineRoutes: NonNullable<RetrosynthesisResponse['routes']>,
  engine: string,
  location: string,
  batchMg: number,
  mw: number,
): SynthesisRoute[] {
  const batchG = batchMg / 1000;
  return engineRoutes.map((r, idx) => {
    // Starting materials are structures; reagents, catalysts and solvents are names.
    // Keeping them apart stops a name such as "CO" being read as the structure of methanol.
    const structures = new Set<string>(r.startingMaterials);
    const reagents = new Set<string>();
    r.steps.forEach(s => {
      if (s.conditions?.reagents) {
        s.conditions.reagents.split(/[,;]/).map(x => x.trim()).filter(x => !isPlaceholder(x))
          .forEach(x => reagents.add(x));
      }
      // "none", blank or "-" is not a substance and never enters the reagent list.
      [s.conditions?.catalyst, s.conditions?.solvent].forEach(x => { if (!isPlaceholder(x)) reagents.add(x!.trim()); });
    });
    const reagentList = [...structures, ...reagents];
    const costPerGram = +(mw * 0.08 + 5 + (r.steps.length * 1.5)).toFixed(2);
    const evidence = engine === 'verified-literature' ? 'documented' : (r.evidence ?? 'hypothesis');
    const verified = evidence === 'documented';
    const analogous = evidence === 'analogous';
    const status = r.score >= 0.8 ? 'APPROVED' : r.score >= 0.5 ? 'FLAGGED' : 'REJECTED';
    return {
      id: `R${idx + 1}`,
      name: r.name,
      status,
      score: r.score,
      yieldPercent: r.yieldPercent,
      costPerGram,
      batchEstimate: +(costPerGram * batchG).toFixed(2),
      steps: r.steps.map((s, j) => ({
        ...s,
        number: j + 1,
      })),
      reagents: reagentList,
      reagentProcurement: [...[...structures].map(m => defaultReagent(m, m)), ...[...reagents].map(n => defaultReagent(n))],
      citation: verified
        ? `Verified route from established literature (${r.steps.map(s => s.conditions?.source).filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join('; ')}).`
        : analogous
          ? `Standard reaction template applied by RDKit (${r.steps.map(s => s.conditions?.source).filter(Boolean)[0] ?? 'textbook'}). Conditions are typical, not reported for this exact molecule.`
          : `Proposed by Chemtraceit AI. Verify against literature before scale-up.`,
      supplyRisk: 'low' as RiskLevel,
      regulatoryRisk: 'low' as RiskLevel,
      // Metric figures are printed only from the structured metrics, never from the engine's free-text note.
      decisionReason: noteWithoutFigures(r.decisionReason),
      engine,
      aiGenerated: evidence === 'hypothesis',
      evidence,
      complexity: r.complexity,
      riskNotes: analogous ? [
        { type: 'info', text: `Deterministic template disconnection with atom balance checked. Precursors and conditions follow a standard reaction class; confirm with a literature example before scale-up (${location}).` },
      ] : verified ? [
        { type: 'info', text: `Checked route from textbook/industrial literature. Conditions are typical published values; adapt to your scale (${location}).` },
      ] : [
        {
          type: 'warning',
          text: `Route proposed by Chemtraceit AI for ${location} production. Reaction conditions are predictions, not experimentally verified. Cross-check key steps against primary literature.`,
        },
      ],
    };
  });
}