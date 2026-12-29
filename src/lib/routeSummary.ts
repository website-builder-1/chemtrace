// The route summary line (CHE-47). Pure and unit-tested.
// A route's free-text note may describe the route, but it never supplies a metric figure: yield, atom
// economy, PMI and E-factor are printed only from the structured metrics the panel shows, each with its
// own label, so one metric can never be reported under another's name.
import type { MoleculeData, PipelineResults, SynthesisRoute } from '@/types/chemtrace';
import { computeGreenMetrics } from './greenChem';

const TERM = '(?:atom[\\s-]econom(?:y|ies)|yields?|E[\\s-]?factor|PMI|process mass intensity)';
const APPROX = '(?:(?:about|around|approximately|approx\\.?|ca\\.?|roughly|nearly|up to|over|under|>|<|~|≈)\\s*)?';
const NUMBER = '\\d+(?:\\.\\d+)?(?:\\s*[-–]\\s*\\d+(?:\\.\\d+)?)?\\s*(?:%|kg\\/kg)?';
const QUALIFIER = '(?:(?:high|good|excellent|low|modest|overall|isolated|estimated|est\\.|reported|typical)\\s+)*';
// "~77% atom economy", "85 % overall yield"
const FIGURE_FIRST = new RegExp(`${APPROX}${NUMBER}\\s*${QUALIFIER}${TERM}`, 'gi');
// "atom economy of about 77%", "yield (85%)", "E-factor: 8"
const TERM_FIRST = new RegExp(`${QUALIFIER}${TERM}\\s*(?:of|is|was|at|near|:|=|\\()?\\s*${APPROX}${NUMBER}\\)?`, 'gi');

/** The note with every metric figure taken out; the rest of the wording is kept. */
export function noteWithoutFigures(note: string | null | undefined): string {
  return (note ?? '')
    .replace(FIGURE_FIRST, '').replace(TERM_FIRST, '')
    .replace(/\(\s*\)/g, '')
    .replace(/[;,:]\s*(?=[;,.)(]|$)/g, '')
    .replace(/\s+([.,;)])/g, '$1').replace(/\(\s+/g, '(')
    .replace(/(\S)\(/g, '$1 (').replace(/\s{2,}/g, ' ')
    .replace(/^[\s;,.:]+/, '').trim();
}

/** The metrics the route panel shows. Yield and atom economy are different figures and stay separate. */
export function summaryMetrics(route: SynthesisRoute, molecule: Pick<MoleculeData, 'mw'>) {
  const green = computeGreenMetrics(molecule as MoleculeData, route);
  return { yieldPercent: route.yieldPercent, atomEconomyPct: green.atomEconomyPct, pmi: green.pmi, eFactor: green.eFactor };
}

/** The route summary: the note's wording, then the yield and the atom economy from the panel, each labelled. */
export function routeSummary(route: SynthesisRoute, molecule: Pick<MoleculeData, 'mw'>): string {
  const m = summaryMetrics(route, molecule);
  const note = noteWithoutFigures(route.decisionReason);
  const lead = note ? `${/[.!?]$/.test(note) ? note : `${note}.`} ` : '';
  return `${lead}Estimated yield ${m.yieldPercent}%; estimated atom economy ${m.atomEconomyPct}%.`;
}

/** A saved run reopened on screen: its route notes follow the same rule; the saved record itself is not changed. */
export function withCleanNotes(results: PipelineResults): PipelineResults {
  return { ...results, routes: results.routes.map(r => ({ ...r, decisionReason: noteWithoutFigures(r.decisionReason) })) };
}
