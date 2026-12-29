// What the research page says about an answer's sources. Pure, tested in src/test/research.test.ts.
export interface ResearchEvidence { id: string; kind: string; title: string; source: string; year?: number; url?: string; excerpt: string }
export interface ResearchClaim { text: string; label: string; evidence: string[] }
export interface ResearchNotice { code: string; message: string }

/** For each source, the numbers (1-based) of the claims it backs. An empty list means no claim cites it. */
export function claimsBySource(claims: ResearchClaim[], evidence: ResearchEvidence[]): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  evidence.forEach(e => { out[e.id] = []; });
  claims.forEach((c, i) => c.evidence.forEach(id => { if (out[id] && !out[id].includes(i + 1)) out[id].push(i + 1); }));
  return out;
}

export function backingLabel(claimNumbers: number[]): string {
  if (!claimNumbers.length) return 'Retrieved, but not cited by any claim';
  return `Backs claim${claimNumbers.length > 1 ? 's' : ''} ${claimNumbers.join(', ')}`;
}
