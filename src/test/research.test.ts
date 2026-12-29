import { describe, expect, it, vi } from 'vitest';
import { answerQuestion, heuristicTier, normaliseCitations, NO_SOURCES_ANSWER, type Deps, type Source } from '../../supabase/functions/orchestrator/pipeline';
import { candidateEntities, rankChunks, topicTerms } from '../../supabase/functions/_shared/researchText';
import { claimsBySource, backingLabel } from '@/lib/research';

// CHE-45 regression: research answers must find the chemicals, show what backs each claim,
// and say plainly when nothing was retrieved or a model was unavailable.
const PARACETAMOL = 'How is paracetamol made, and under what conditions?';
const IBUPROFEN = 'How is ibuprofen manufactured industrially?';

const KNOWN: Record<string, string> = {
  paracetamol: 'CC(=O)Nc1ccc(O)cc1', ibuprofen: 'CC(C)Cc1ccc(C(C)C(=O)O)cc1', 'acetic acid': 'CC(=O)O', 'sodium borohydride': '[BH4-].[Na+]',
};
const record = (term: string): Source => ({ kind: 'database', title: `${term} — compound record`, source: 'PubChem PUG REST + RDKit', excerpt: `Name: ${term}` });
const reaction: Source = { kind: 'reaction', title: 'BHC (Hoechst) three-step green process', source: 'US 4,981,995', excerpt: 'Pd-catalysed carbonylation. Conditions: catalyst PdCl2(PPh3)2 / HCl, T 130 °C, P 50 atm.' };
const paper: Source = { kind: 'literature', title: 'Paracetamol Synthesis for Active Learning', source: 'europepmc', year: 2021, excerpt: 'Acetylation of 4-aminophenol with acetic anhydride.' };
const composedReply = (ids: string[]) => JSON.stringify({
  answer: `Made by a documented route 【${ids[0]}】 [Z9].`,
  claims: [
    { text: 'It is made by the documented route.', label: 'documented', evidence: [`[${ids[0]}]`, 'Z9'] },
    { text: 'The yield is 95%.', label: 'documented', evidence: ['Z9'] },
  ],
});

/** Working services by default; each test breaks the one it is about. */
function deps(over: Partial<Deps> = {}): Deps & { calls: Record<string, number> } {
  const calls: Record<string, number> = { analyse: 0, compose: 0, literature: 0, verify: 0 };
  const base: Deps = {
    analyse: async q => { calls.analyse++; return { entities: Object.keys(KNOWN).filter(k => q.toLowerCase().includes(k)) }; },
    resolve: async term => KNOWN[term.toLowerCase()]
      ? { compound: { canonical_smiles: KNOWN[term.toLowerCase()], name: term }, sources: term.toLowerCase() === 'ibuprofen' ? [record(term), reaction] : [record(term)] }
      : null,
    literature: async q => { calls.literature++; return { sources: q.entities.includes('paracetamol') ? [paper] : [], semantic: true }; },
    facts: async () => [],
    compose: async (_q, block) => { calls.compose++; return { text: composedReply([...block.matchAll(/\[([A-Z]\d+)\]/g)].map(m => m[1]).reverse()), model: 'groq/test-model' }; },
    verify: async items => { calls.verify++; return items.map(x => ({ i: x.i, supported: true })); },
  };
  return Object.assign(base, over, { calls });
}
const codes = (r: { notices: { code: string }[] }) => r.notices.map(n => n.code);

describe('CHE-45: chemical entity extraction', () => {
  it('finds the chemical in the paracetamol and industrial-ibuprofen questions without any model', () => {
    expect(candidateEntities(PARACETAMOL)).toEqual(['paracetamol']);
    expect(candidateEntities(IBUPROFEN)).toEqual(['ibuprofen']);
  });
  it('finds multi-word names and pasted structures, and ignores ordinary words', () => {
    expect(candidateEntities('What is the boiling point of acetic acid?')[0]).toBe('acetic acid');
    expect(candidateEntities('What is the boiling point of acetic acid?')).not.toContain('acid');
    expect(candidateEntities('Is sodium borohydride safe to use in water?')[0]).toBe('sodium borohydride');
    expect(candidateEntities('What are the properties of CC(=O)Oc1ccccc1C(=O)O?')).toEqual(['CC(=O)Oc1ccccc1C(=O)O']);
    expect(candidateEntities('How should a reaction be made safe at industrial scale?')).toEqual([]);
  });
  it('treats "made" and "manufactured industrially" as synthesis questions, so reactions and literature are searched', () => {
    expect(heuristicTier(PARACETAMOL)).toBe('hard');
    expect(heuristicTier(IBUPROFEN)).toBe('hard');
  });

  it('entity extraction failure: with the analysis model down, paracetamol is still recognised, sources are retrieved, and the user is told', async () => {
    const d = deps({ analyse: async () => { throw new Error('groq returned empty text'); } });
    const r = await answerQuestion({ question: PARACETAMOL }, d);
    expect(r.entities).toEqual(['paracetamol']);
    expect(r.evidence.map(e => [e.id, e.kind])).toEqual([['D1', 'database'], ['L2', 'literature']]);
    expect(r.status).toBe('answered');
    expect(codes(r)).toContain('analysis_fallback');
    expect(r.notices.find(n => n.code === 'analysis_fallback')!.message).toMatch(/rule-based fallback.*paracetamol/);
    expect(r.trace.join(' | ')).toMatch(/model unavailable.*rule-based fallback/);
  });
  it('entity extraction failure: an unusable model reply (not JSON) is treated the same way, for the ibuprofen question', async () => {
    const r = await answerQuestion({ question: IBUPROFEN }, deps({ analyse: async () => null }));
    expect(r.entities).toEqual(['ibuprofen']);
    expect(r.evidence.map(e => e.kind)).toEqual(['database', 'reaction']);
    expect(codes(r)).toContain('analysis_fallback');
  });
  it('double-checks with the rules when the model names no chemicals at all', async () => {
    const r = await answerQuestion({ question: PARACETAMOL }, deps({ analyse: async () => ({ entities: [] }) }));
    expect(r.entities).toEqual(['paracetamol']);
    expect(codes(r)).toContain('analysis_fallback');
  });
  it('says nothing about a fallback when the model worked', async () => {
    const r = await answerQuestion({ question: PARACETAMOL }, deps());
    expect(r.entities).toEqual(['paracetamol']);
    expect(r.notices).toEqual([]);
  });
});

describe('CHE-45: only what the question names is looked up', () => {
  it('ignores chemicals the model adds from memory, and never lowers the depth the question calls for', async () => {
    const d = deps({ analyse: async () => ({ entities: ['ibuprofen', 'isobutylphenylpropionic acid', 'paracetamol'], tier: 'easy' }) });
    const r = await answerQuestion({ question: IBUPROFEN }, d);
    expect(r.entities).toEqual(['ibuprofen']);
    expect(r.tier).toBe('hard');
    expect(r.trace.join(' | ')).toMatch(/ignored names not in the question: isobutylphenylpropionic acid, paracetamol/);
  });
  it('an unknown compound name must still appear in any published source that is used', async () => {
    const literature = vi.fn<Deps['literature']>(async () => ({ sources: [], semantic: true }));
    const r = await answerQuestion({ question: 'How is zorbanium tetrafluoroquinolate made?' }, deps({ analyse: async () => { throw new Error('down'); }, literature }));
    expect(literature.mock.calls[0][0].entities).toEqual(['zorbanium tetrafluoroquinolate']);
    expect(r.status).toBe('no_sources');
    expect(r.notices.find(n => n.code === 'no_entities')!.message).toMatch(/No known compound was found for "zorbanium tetrafluoroquinolate"/);
  });
  it('a claim that says something is not covered is backed by no source', async () => {
    const r = await answerQuestion({ question: IBUPROFEN }, deps({ compose: async () => ({ text: JSON.stringify({ answer: 'Structure known [D1].', claims: [
      { text: 'Ibuprofen is a propanoic acid.', label: 'documented', evidence: ['D1'] },
      { text: 'The industrial route is not described.', label: 'insufficient', evidence: ['D1'] }] }), model: 'm' }) }));
    expect(r.claims.map(c => c.evidence)).toEqual([['D1'], []]);
    expect(claimsBySource(r.claims, r.evidence)).toEqual({ D1: [1], R2: [] });
  });
});

describe('CHE-45: empty retrieval', () => {
  it('says plainly that nothing was retrieved, asks no model to write an answer, and makes no claims', async () => {
    const d = deps();
    const r = await answerQuestion({ question: 'How is zorbanium tetrafluoroquinolate made?' }, d);
    expect(r.status).toBe('no_sources');
    expect(r.evidence).toEqual([]);
    expect(r.claims).toEqual([]);
    expect(r.model).toBeNull();
    expect(d.calls.compose).toBe(0);
    expect(r.answer).toBe(NO_SOURCES_ANSWER);
    expect(r.answer).toMatch(/No sources were retrieved/);
    expect(r.answer).toMatch(/has not been researched/);
    expect(r.answer).not.toMatch(/insufficient evidence|the evidence does not/i);
    expect(codes(r)).toEqual(expect.arrayContaining(['no_entities', 'literature_empty']));
  });
  it('reports a literature search that failed, instead of showing it as "no results"', async () => {
    const r = await answerQuestion({ question: 'How is zorbanium tetrafluoroquinolate made?' }, deps({ literature: async () => { throw new Error('database timeout'); } }));
    expect(r.status).toBe('no_sources');
    expect(codes(r)).toContain('literature_failed');
    expect(codes(r)).not.toContain('literature_empty');
  });
  it('says when published sources were matched by keywords only', async () => {
    const r = await answerQuestion({ question: PARACETAMOL }, deps({ literature: async () => ({ sources: [paper], semantic: false }) }));
    expect(codes(r)).toEqual(['keyword_only']);
  });
  it('a full-sentence question still matches text by its topic words, and unrelated text is dropped', () => {
    expect(topicTerms(IBUPROFEN, ['ibuprofen'])).toEqual(['synthesis', 'manufacture', 'production', 'preparation', 'industrial', 'process']);
    const rows = [
      { content: 'Ibuprofen plasma levels in children with fever.' },
      { content: 'Solvent recovery in bulk chemical plants.' },
      { content: 'The BHC industrial process for ibuprofen synthesis uses carbonylation.' },
    ];
    expect(rankChunks(rows, ['ibuprofen'], topicTerms(IBUPROFEN, ['ibuprofen'])).map(r => r.content.slice(0, 7))).toEqual(['The BHC', 'Ibuprof']);
    expect(rankChunks(rows, [], ['industrial', 'process', 'synthesis']).map(r => r.content.slice(0, 7))).toEqual(['The BHC']);
  });
});

describe('CHE-45: model fallback', () => {
  it('answer model unavailable: lists the retrieved sources, writes no answer or claims, and says so', async () => {
    const r = await answerQuestion({ question: IBUPROFEN }, deps({ compose: async () => { throw new Error('All providers failed'); } }));
    expect(r.status).toBe('sources_only');
    expect(r.model).toBeNull();
    expect(r.claims).toEqual([]);
    expect(r.evidence.map(e => e.id)).toEqual(['D1', 'R2']);
    expect(r.answer).toMatch(/answer model was unavailable/);
    expect(r.answer).toContain('[R2]');
    expect(r.answer).toContain('Pd-catalysed carbonylation');
    expect(codes(r)).toContain('compose_fallback');
  });
  it('claim-check model unavailable: keeps the answer and says the double-check was skipped', async () => {
    const r = await answerQuestion({ question: IBUPROFEN }, deps({ verify: async () => { throw new Error('down'); } }));
    expect(r.status).toBe('answered');
    expect(codes(r)).toContain('verify_skipped');
  });
});

describe('CHE-45: sources and the claims they back', () => {
  it('keeps only citations to retrieved sources and downgrades claims left without one', async () => {
    const r = await answerQuestion({ question: IBUPROFEN }, deps());
    expect(r.answer).toBe('Made by a documented route [R2] .');
    expect(r.claims).toEqual([
      { text: 'It is made by the documented route.', label: 'documented', evidence: ['R2'] },
      { text: 'The yield is 95%.', label: 'hypothesis', evidence: [] },
    ]);
    expect(normaliseCitations('See 【L3】 and [X1].', new Set(['L3']))).toBe('See [L3] and .');
    expect(normaliseCitations('Made in water (R2, D1) at 80 °C [\u200bR2] (X1) (Fig. 2).', new Set(['R2', 'D1']))).toBe('Made in water [R2][D1] at 80 °C [R2] (X1) (Fig. 2).');
  });
  it('shows, for every source, which claims it backs', async () => {
    const r = await answerQuestion({ question: IBUPROFEN }, deps());
    const backs = claimsBySource(r.claims, r.evidence);
    expect(backs).toEqual({ D1: [], R2: [1] });
    expect(backingLabel(backs.R2)).toBe('Backs claim 1');
    expect(backingLabel([1, 3])).toBe('Backs claims 1, 3');
    expect(backingLabel(backs.D1)).toBe('Retrieved, but not cited by any claim');
  });
  it('warns when an answer cites none of its sources', async () => {
    const r = await answerQuestion({ question: IBUPROFEN }, deps({ compose: async () => ({ text: JSON.stringify({ answer: 'It is made in a factory.', claims: [{ text: 'Made in a factory.', label: 'documented', evidence: [] }] }), model: 'm' }) }));
    expect(codes(r)).toContain('uncited');
    expect(r.claims[0].label).toBe('hypothesis');
  });
});
