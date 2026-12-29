import { describe, expect, it, vi } from 'vitest';
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
import { adaptEngineRoutes } from '@/lib/retrosynthesis';
import { computeGreenMetrics } from '@/lib/greenChem';
import type { CatalogProduct } from '@/lib/procurement';
import { checkCommentary, commentaryFacts, factSheet, finishedPart, generationState, joinContinuation, stripMarks } from '@/lib/commentary';

// CHE-46 regression: the AI route commentary may not contradict the route panel.
// The case is the ibuprofen run reviewed on 29 Dec: the stored BHC route and the live catalogue entries.
const p = (material_key: string, aliases: string[], smiles: string | null, cas: string, pack_size: string, price: number | null, supplier: string): CatalogProduct => ({
  id: `${material_key}@${supplier}`, material_key, aliases, smiles, cas, pack_size, price, supplier, currency: 'USD', country: '—', product_name: material_key,
  product_url: `https://supplier.example/${encodeURIComponent(material_key)}`, price_note: '', price_source: 'estimate', updated_at: '2026-09-27T19:00:00Z', price_checked_at: null, auto_status: null,
});
const catalogue = [
  p('isobutylbenzene', [], 'CC(C)Cc1ccccc1', '538-93-2', '500 mL', 68, 'TCI Chemicals'),
  p('acetic anhydride', ['ac2o'], 'CC(=O)OC(C)=O', '108-24-7', '500 mL', 48, 'TCI Chemicals'),
  p('hydrofluoric acid', ['hf'], null, '7664-39-3', '500 mL', 120, 'Sigma-Aldrich (Merck)'),
  p('hydrogen', ['h2'], '[HH]', '1333-74-0', 'Cylinder', null, 'Linde / BOC'),
  p('raney nickel', ['raney ni'], null, '7440-02-0', '100 g', 145, 'Sigma-Aldrich (Merck)'),
  p('carbon monoxide', ['co'], '[C-]#[O+]', '630-08-0', 'Cylinder', null, 'Linde / BOC'),
  p('palladium catalyst', ['pdcl2(pph3)2', 'pdcl2(pph3)2 / hcl'], null, '13965-03-2', '1 g', 95, 'Strem Chemicals'),
  p('hydrochloric acid', ['hcl'], null, '7647-01-0', '500 mL', 58, 'Sigma-Aldrich (Merck)'),
  p('dichloromethane', ['dcm'], 'ClCCl', '75-09-2', '1 L', 40, 'Fisher Scientific'),
];
const bhc = {
  id: 'R1', name: 'BHC (Hoechst) three-step green process', score: 0.95, yieldPercent: 77, complexity: 3,
  decisionReason: 'Industrial route; ~77% atom economy (Presidential Green Chemistry Award 1997).',
  startingMaterials: ['CC(C)Cc1ccccc1', 'CC(=O)OC(C)=O'],
  steps: [
    { number: 1, description: 'Friedel–Crafts acylation of isobutylbenzene', reactionSmiles: 'CC(C)Cc1ccccc1.CC(=O)OC(C)=O>>CC(=O)c1ccc(CC(C)C)cc1.CC(=O)O',
      conditions: { catalyst: 'HF', reagents: 'acetic anhydride', solvent: 'HF', temperature: '80 °C', pressure: '1 atm', source: 'Elango et al., US 4,981,995' } },
    { number: 2, description: 'Hydrogenation of ketone to alcohol', reactionSmiles: 'CC(=O)c1ccc(CC(C)C)cc1.[HH]>>CC(O)c1ccc(CC(C)C)cc1',
      conditions: { catalyst: 'Raney Ni', reagents: 'H2', solvent: 'none', temperature: '70 °C', pressure: '7 atm', source: 'BHC process' } },
    { number: 3, description: 'Pd-catalysed carbonylation', reactionSmiles: 'CC(O)c1ccc(CC(C)C)cc1.[C-]#[O+]>>CC(C)Cc1ccc(C(C)C(=O)O)cc1',
      conditions: { catalyst: 'PdCl2(PPh3)2 / HCl', reagents: 'CO', solvent: 'none', temperature: '130 °C', pressure: '50 atm', source: 'BHC process' } },
  ],
};
const molecule = { name: 'Ibuprofen', smiles: 'CC(C)Cc1ccc(cc1)C(C)C(=O)O', iupac: '', mw: 206.28, xlogp: 3.5, hbd: 1, rings: 1 };
const results = { molecule, location: 'UK', batchSizeMg: 500 };
const route = adaptEngineRoutes([bhc], 'verified-literature', 'UK', 500, 206.28)[0];
const facts = commentaryFacts(results, route, catalogue, 'ready', 'GBP');
const check = (text: string) => checkCommentary(text, facts);
/** What is left of the model's own words once the notes this module adds are taken out. */
const kept = (text: string) => stripMarks(check(text).markdown);

describe('CHE-46: commentary data comes from the route panel', () => {
  it('collects the same reagents, conditions, E-factor and prices the panel shows', () => {
    expect(facts.metrics.eFactor).toBe(30.2);
    expect(facts.metrics.eFactor).toBe(computeGreenMetrics(molecule, route).eFactor);
    expect(facts.steps.map(s => [s.catalyst, s.reagents, s.temperature, s.pressure])).toEqual([
      ['HF', 'acetic anhydride', '80 °C', '1 atm'], ['Raney Ni', 'H2', '70 °C', '7 atm'], ['PdCl2(PPh3)2 / HCl', 'CO', '130 °C', '50 atm'],
    ]);
    expect(facts.steps[0].materials).toEqual(['isobutylbenzene', 'acetic anhydride', 'hydrofluoric acid']);
    // "none" is not a solvent.
    expect(facts.steps[1].solvent).toBeUndefined();
    const raney = facts.materials.find(m => m.name === 'raney nickel')!;
    expect(raney.price).toBe('£114.17 per 100 g pack');
    expect(raney.freshness).toMatch(/^Estimate/);
  });

  it('gives the model those values, with the id it must cite, and says what is missing', () => {
    const sheet = factSheet(facts);
    expect(sheet).toContain('[S1] Step 1: Friedel–Crafts acylation of isobutylbenzene.');
    expect(sheet).toContain('Catalyst: HF. Reagents: acetic anhydride. Solvent: HF. Temperature: 80 °C. Pressure: 1 atm. Time: not in the route data.');
    expect(sheet).toContain('E-factor 30.2.');
    expect(sheet).toMatch(/\[P\d\] raney nickel \(Step 2: catalyst\): Sigma-Aldrich \(Merck\), CAS 7440-02-0, £114\.17 per 100 g pack, Estimate/);
    expect(sheet).toMatch(/\[P\d\] hydrogen \(Step 2: reagent\): Linde \/ BOC, CAS 1333-74-0, no catalogue price/);
    expect(sheet).not.toMatch(/AlCl3|dichloromethane|none\b(?! listed)/i);
  });
});

describe('CHE-46: the reviewed ibuprofen commentary cannot contradict the panel', () => {
  // The statements found in the 29 Dec review.
  const reviewed = [
    'The Friedel–Crafts acylation uses AlCl₃ in dichloromethane at 0–30 °C.',
    'Step 2 hydrogenates the ketone over Raney nickel at 25 °C and 1 atm.',
    'The carbonylation runs at 100 °C under 10 bar of CO.',
    'The route has an E-factor near 8, which is excellent.',
    'Raney nickel is inexpensive at about £12 per 100 g.',
  ];

  it.each(reviewed)('removes: %s', (sentence) => {
    const r = check(sentence);
    expect(r.removed).toBe(1);
    expect(stripMarks(r.markdown).trim()).toBe('');
    expect(r.markdown).toContain('⚠ Removed, a statement here contradicted the route panel');
  });

  it('replaces each contradiction with the value the panel shows and a link to it', () => {
    expect(check(reviewed[0]).markdown).toContain('the route panel gives the temperature for step 1 as 80 °C ([step 1](#route-step-1))');
    expect(check(reviewed[0]).markdown).toContain('AlCl3, dichloromethane are not in this route; the route panel lists isobutylbenzene, acetic anhydride, hydrofluoric acid for [step 1](#route-step-1)');
    expect(check(reviewed[1]).markdown).toContain('the route panel gives the temperature for step 2 as 70 °C');
    expect(check(reviewed[1]).markdown).toContain('the route panel gives the pressure for step 2 as 7 atm');
    expect(check(reviewed[2]).markdown).toContain('the route panel gives the temperature for step 3 as 130 °C');
    expect(check(reviewed[2]).markdown).toContain('the route panel gives the pressure for step 3 as 50 atm');
    expect(check(reviewed[3]).markdown).toContain('the route panel gives the E-factor as 30.2 ([route metrics](#route-metrics))');
    expect(check(reviewed[4]).markdown).toContain('the supplier catalogue lists raney nickel at £114.17 per 100 g pack ([Sigma-Aldrich (Merck)](https://supplier.example/raney%20nickel), Estimate');
  });

  it('leaves no contradiction in what is shown, whatever the model wrote', () => {
    const answer = `## Why this route\n\n${reviewed.join(' ')}\n\n- Step 1: AlCl3 (1.2 eq), DCM, 0–30 °C.\n- Step 3: 10 bar CO, 100 °C.\n\n| Step | Temperature |\n|---|---|\n| Step 1 | 25 °C |\n| Step 2 | 70 °C [S2] |`;
    const r = check(answer);
    const shown = stripMarks(r.markdown);
    expect(shown).not.toMatch(/AlCl|dichloromethane|DCM|0-30|0–30|25 °C|100 °C|10 bar|near 8|£12/);
    expect(shown).toContain('| Step 2 | 70 °C ([step 2](#route-step-2)) |');
    // Checking the result again finds nothing left to remove.
    expect(checkCommentary(r.markdown, facts).removed).toBe(0);
    expect(r.removed).toBe(8);
  });

  it('marks "HF is a mild Lewis-acid promoter" as unverified with a link to its safety data', () => {
    const r = check('HF acts as a mild Lewis-acid promoter in this step [S1].');
    expect(r.removed).toBe(0);
    expect(r.unverified).toBe(1);
    expect(r.markdown).toContain('*⚠ Unverified: hazard or strength wording is not in the route data; check the safety data for [HF](https://pubchem.ncbi.nlm.nih.gov/#query=hydrofluoric%20acid).*');
  });
});

describe('CHE-46: backed, unverified and removed statements', () => {
  it('keeps a statement that matches the panel and links it to the panel', () => {
    const r = check('Step 1 is a Friedel–Crafts acylation with acetic anhydride in HF at 80 °C and 1 atm [S1]. The hydrogenation uses H₂ over Raney Ni at 70 °C and 7 atm [S2]. The carbonylation uses CO with PdCl2(PPh3)2 and HCl at 130 °C and 50 atm [S3]. The E-factor is 30.2 and the PMI is 31.2 kg/kg [M]. Raney nickel is listed at £114.17 per 100 g pack, an estimate [P5].');
    expect([r.backed, r.unverified, r.removed]).toEqual([5, 0, 0]);
    expect(r.markdown).not.toContain('⚠');
    expect(r.markdown).toContain('at 80 °C and 1 atm ([step 1](#route-step-1)).');
    expect(r.markdown).toContain('([route metrics](#route-metrics))');
    expect(r.markdown).toContain('([raney nickel: Sigma-Aldrich (Merck)](https://supplier.example/raney%20nickel))');
  });

  it('accepts the same pressure in another unit and the catalogue price in its original currency', () => {
    expect(check('Step 3 runs at about 50.7 bar [S3].').removed).toBe(0);
    expect(check('Raney nickel is listed at $145 per 100 g [P5].').removed).toBe(0);
  });

  it('marks a statement the route data does not back, instead of asserting it', () => {
    const r = check('The acylium ion attacks the ring para to the isobutyl group. Acetic anhydride is the acylating agent [S1].');
    expect([r.backed, r.unverified, r.removed]).toEqual([1, 1, 0]);
    expect(r.markdown).toBe('The acylium ion attacks the ring para to the isobutyl group. *⚠ Unverified: AI general knowledge, not in the route data.* Acetic anhydride is the acylating agent ([step 1](#route-step-1)).');
  });

  it('keeps a named alternative but says it is not part of this route', () => {
    const r = check('An alternative catalyst for step 1 could be AlCl3, which is not part of this route.');
    expect(r.removed).toBe(0);
    expect(r.markdown).toContain("*⚠ Unverified: AlCl3 is not among this route's materials.*");
  });

  it('marks values the panel has no figure for: a reaction time, a step yield, an unlisted price', () => {
    expect(check('Step 2 takes about 4 h [S2].').markdown).toContain('the time for step 2 is not in the route data');
    expect(check('Step 1 gives a 95% yield [S1].').markdown).toContain('step yields are not in the route data');
    expect(check('Hydrogen costs about £30 per cylinder [P4].').markdown).toContain('this price is not in the supplier catalogue');
    expect(check('The overall yield of the route is 90%.').removed).toBe(1);
  });

  it('reads a reference written with spaces, and does not mark "not in the route data" as a claim', () => {
    const r = check('The overall E\u2011factor for the process is 30.2 [ M ]. Step 2 (hydrogenation) is run at 70 °C and 7 atm [\u2009S2\u2009]. The reaction time for step 2 is not provided in the route data.');
    expect([r.backed, r.unverified, r.removed]).toEqual([2, 0, 0]);
    expect(r.markdown).not.toContain('⚠');
  });

  it('ignores a reference the route data does not have', () => {
    const r = check('The oxidation is run at reflux in the usual way [S9].');
    expect(r.backed).toBe(0);
    expect(r.markdown).not.toContain('S9');
    expect(r.markdown).toContain('Unverified');
  });

  it('says prices are unknown when the supplier catalogue is unavailable', () => {
    const offline = commentaryFacts(results, route, [], 'error', 'GBP');
    expect(factSheet(offline)).toContain('the supplier catalogue is not available, so no prices are known');
    expect(offline.materials.every(m => m.price === undefined)).toBe(true);
    expect(checkCommentary('Raney nickel costs £114.17 per 100 g.', offline).markdown).toContain('this price is not in the supplier catalogue');
  });
});

describe('CHE-46: incomplete generation', () => {
  it('reports an answer that ran out of length, lost its connection or ended mid-sentence as stopped', () => {
    expect(generationState({ finishReason: 'length', done: true, text: 'The catalyst is' })).toBe('stopped');
    expect(generationState({ finishReason: null, done: false, text: 'The catalyst is HF.' })).toBe('stopped');
    expect(generationState({ failed: true, done: false, text: 'The catalyst is HF.' })).toBe('stopped');
    expect(generationState({ finishReason: null, done: true, text: 'The catalyst is' })).toBe('stopped');
    expect(generationState({ finishReason: 'stop', done: true, text: '- Wear PPE' })).toBe('complete');
    expect(generationState({ finishReason: null, done: true, text: 'The catalyst is HF [S1].' })).toBe('complete');
  });

  it('never shows half a sentence', () => {
    expect(finishedPart('Step 1 uses HF at 80 °C [S1]. The hydrogenation then redu')).toBe('Step 1 uses HF at 80 °C [S1].');
    expect(finishedPart('Step 1 uses HF, e.g. as solv')).toBe('');
    expect(finishedPart('Step 1 uses HF at 80 °C [S1].')).toBe('Step 1 uses HF at 80 °C [S1].');
  });

  it('continues from the last finished sentence without repeating it', () => {
    expect(joinContinuation('Step 1 uses HF at 80 °C [S1]. The hydrogenation then redu', 'The hydrogenation uses H2 at 70 °C [S2].'))
      .toBe('Step 1 uses HF at 80 °C [S1]. The hydrogenation uses H2 at 70 °C [S2].');
    expect(joinContinuation('- Step 1 uses HF [S1].\n- Step 2 us', '- Step 2 uses H2 [S2].')).toBe('- Step 1 uses HF [S1].\n- Step 2 uses H2 [S2].');
  });
});
