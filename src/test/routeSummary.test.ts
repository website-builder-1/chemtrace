import { describe, expect, it, vi } from 'vitest';
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
import { adaptEngineRoutes } from '@/lib/retrosynthesis';
import { computeGreenMetrics } from '@/lib/greenChem';
import { noteWithoutFigures, routeSummary, summaryMetrics, withCleanNotes } from '@/lib/routeSummary';
import { croBriefText } from '@/lib/exportUtils';
import { checkCommentary, commentaryFacts, factSheet } from '@/lib/commentary';
import type { PipelineResults } from '@/types/chemtrace';

// CHE-47 regression: the route summary must agree with the structured panel.
// 500 mg ibuprofen, UK: the panel shows 77% yield and 22.3% atom economy; the stored route note said "~77% atom economy".
const STORED_NOTE = 'Industrial route; ~77% atom economy (Presidential Green Chemistry Award 1997).';
const bhc = (yieldPercent = 77, decisionReason = STORED_NOTE) => ({
  id: 'R1', name: 'BHC (Hoechst) three-step green process', score: 0.95, yieldPercent, decisionReason,
  startingMaterials: ['CC(C)Cc1ccccc1', 'CC(=O)OC(C)=O'],
  steps: [
    { number: 1, description: 'Friedel–Crafts acylation of isobutylbenzene', reactionSmiles: 'CC(C)Cc1ccccc1.CC(=O)OC(C)=O>>CC(=O)c1ccc(CC(C)C)cc1.CC(=O)O', conditions: { catalyst: 'HF', reagents: 'acetic anhydride', solvent: 'HF' } },
    { number: 2, description: 'Hydrogenation of ketone to alcohol', reactionSmiles: 'CC(=O)c1ccc(CC(C)C)cc1.[HH]>>CC(O)c1ccc(CC(C)C)cc1', conditions: { catalyst: 'Raney Ni', reagents: 'H2', solvent: 'none' } },
    { number: 3, description: 'Pd-catalysed carbonylation', reactionSmiles: 'CC(O)c1ccc(CC(C)C)cc1.[C-]#[O+]>>CC(C)Cc1ccc(C(C)C(=O)O)cc1', conditions: { catalyst: 'PdCl2(PPh3)2 / HCl', reagents: 'CO', solvent: 'none' } },
  ],
});
const molecule = { name: 'Ibuprofen', smiles: 'CC(C)Cc1ccc(cc1)C(C)C(=O)O', iupac: '', mw: 206.28, xlogp: 3.5, hbd: 1, rings: 1 };
const build = (yieldPercent = 77, note = STORED_NOTE) => adaptEngineRoutes([bhc(yieldPercent, note)], 'verified-literature', 'UK', 500, molecule.mw)[0];

/** Every "<label> N%" claim in a text, so it can be compared with the panel figure of the same label. */
function claims(text: string) {
  const out: Record<string, number[]> = { yield: [], 'atom economy': [] };
  for (const m of text.matchAll(/(yield|atom economy)[^\d%;.]{0,12}(\d+(?:\.\d+)?)\s*%/gi)) out[m[1].toLowerCase()].push(Number(m[2]));
  for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s*%\s*(yield|atom economy)/gi)) out[m[2].toLowerCase()].push(Number(m[1]));
  return out;
}

describe('CHE-47: 500 mg ibuprofen, route summary against the structured panel', () => {
  const route = build();
  const panel = computeGreenMetrics(molecule, route);
  const summary = routeSummary(route, molecule);

  it('panel figures for the case: 77% yield, 22.3% atom economy', () => {
    expect(route.yieldPercent).toBe(77);
    expect(panel.atomEconomyPct).toBe(22.3);
    expect(summaryMetrics(route, molecule)).toEqual({ yieldPercent: 77, atomEconomyPct: 22.3, pmi: panel.pmi, eFactor: panel.eFactor });
  });

  it('the summary labels 77% as yield and 22.3% as atom economy, and nothing else', () => {
    expect(summary).toBe('Industrial route (Presidential Green Chemistry Award 1997). Estimated yield 77%; estimated atom economy 22.3%.');
    expect(claims(summary)).toEqual({ yield: [route.yieldPercent], 'atom economy': [panel.atomEconomyPct] });
    expect(summary).not.toMatch(/77\s*%\s*atom economy|atom economy[^;.]*77/i);
  });

  it('the route note no longer carries a figure of its own', () => {
    expect(route.decisionReason).toBe('Industrial route (Presidential Green Chemistry Award 1997).');
    expect(route.decisionReason).not.toMatch(/\d\s*%/);
  });

  it('atom economy does not follow the yield when the yield changes', () => {
    const other = build(64);
    expect(claims(routeSummary(other, molecule)).yield).toEqual([64]);
    // The estimate does not depend on yield, so it must not move with it.
    expect(claims(routeSummary(other, molecule))['atom economy']).toEqual([panel.atomEconomyPct]);
    expect(routeSummary(other, molecule)).not.toContain('77');
  });

  it('whatever figure a note attaches to a metric, the summary prints the panel figure', () => {
    for (const note of ['Atom economy of about 77%; robust.', 'High yield (95%) and 40% atom economy.', 'E-factor: 8, PMI 9 kg/kg.', '77 % overall yield, atom-economy ~ 77 %']) {
      const r = build(77, note);
      expect(r.decisionReason).not.toMatch(/\d/);
      expect(claims(routeSummary(r, molecule))).toEqual({ yield: [77], 'atom economy': [22.3] });
    }
    expect(noteWithoutFigures('Atom economy of about 77%; robust.')).toBe('robust.');
    expect(noteWithoutFigures('Standard, high-yielding esterification.')).toBe('Standard, high-yielding esterification.');
    expect(noteWithoutFigures('Documented in Org. Synth. 1941, 21.')).toBe('Documented in Org. Synth. 1941, 21.');
  });

  it('the CRO brief gives both figures under their own labels', () => {
    const results = { molecule, location: 'UK', batchSizeMg: 500, routes: [route], recommendedRouteId: route.id, agentExplanation: '', regulatory: { location: 'UK', body: '', regulations: [], preferredRegions: [], jurisdictionNotes: '' } } as PipelineResults;
    const brief = croBriefText(results, 'GBP')!;
    expect(brief).toContain('ESTIMATED YIELD: 77%\nESTIMATED ATOM ECONOMY: 22.3%');
    expect(brief).toContain(`DECISION: ${summary}`);
    expect(brief).not.toMatch(/77\s*%\s*atom economy/i);
  });

  it('a run saved before this fix shows the corrected note when it is reopened', () => {
    const saved = { molecule, location: 'UK', batchSizeMg: 500, routes: [{ ...route, decisionReason: STORED_NOTE }], recommendedRouteId: route.id } as PipelineResults;
    const shown = withCleanNotes(saved);
    expect(shown.routes[0].decisionReason).toBe('Industrial route (Presidential Green Chemistry Award 1997).');
    expect(routeSummary(shown.routes[0], molecule)).toBe(summary);
    // The saved record is left as it was.
    expect(saved.routes[0].decisionReason).toBe(STORED_NOTE);
  });

  it('the AI commentary gets the same summary and may not call 77% the atom economy', () => {
    const facts = commentaryFacts({ molecule, location: 'UK', batchSizeMg: 500 }, route, [], 'ready', 'GBP');
    expect(factSheet(facts)).toContain(`[D] Route note: ${summary}`);
    expect(checkCommentary('The route has about 77% atom economy [D].', facts).removed).toBe(1);
    expect(checkCommentary('The estimated yield is 77% and the atom economy is 22.3% [M].', facts).removed).toBe(0);
  });
});
