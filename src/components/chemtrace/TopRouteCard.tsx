import { EvidenceBadge, toEvidenceLevel } from './EvidenceBadge';
import { useEffect, useState } from 'react';
import logoMark from '@/assets/logo.png';
import { ExternalLink, Sparkles, Leaf, Bot } from 'lucide-react';
import type { SynthesisRoute, MoleculeData, ReactionConditions } from '@/types/chemtrace';
import { fmt, type Currency } from '@/lib/currency';
import { computeGreenMetrics, ratingColor } from '@/lib/greenChem';
import { searchLiterature, buildQuery, type Citation } from '@/lib/literature';
import SectionLabel from './SectionLabel';
import { materialsForStep, useSupplierCatalog, priceLabel, catalogPrice, procurementRows } from '@/lib/stepMaterials';
import { routeReagents } from '@/lib/invoice';
import { routeSummary } from '@/lib/routeSummary';
import { FACTOR_NAME, leadTimeText, purityText, regionText, unitPriceText, useSupplierRanking, withRanking } from '@/lib/supplierRanking';

const statusStyle = (s: string) => {
  if (s === 'APPROVED') return { color: 'hsl(var(--ct-status-green))', icon: '✓' };
  if (s === 'FLAGGED') return { color: 'hsl(var(--ct-status-gold))', icon: '△' };
  return { color: 'hsl(var(--ct-status-red))', icon: '✕' };
};

const riskColor = (r: string) => {
  if (r === 'low') return 'hsl(var(--ct-status-green))';
  if (r === 'medium') return 'hsl(var(--ct-status-gold))';
  return 'hsl(var(--ct-status-red))';
};

export interface TopRouteCardProps {
  route: SynthesisRoute;
  molecule: MoleculeData;
  currency: Currency;
  /** Preferred supplier regions for the production location, used when suppliers are ranked by region. */
  preferredRegions?: string[];
}

const NO_REGIONS: string[] = [];

/** Fires a window event so the AI agent panel can pre-fill a prompt and stream a response. */
function emitExplainStep(stepNumber: number, description: string, routeName: string) {
  const prompt = `Explain step ${stepNumber} of the "${routeName}" route in detail: "${description}". Cover the reaction mechanism, why these reagents/conditions are chosen, expected by-products, and critical safety considerations.`;
  window.dispatchEvent(new CustomEvent('chemtrace:explain', { detail: { prompt } }));
  // Scroll the AI panel into view
  setTimeout(() => {
    const el = document.getElementById('chemtrace-ai-panel');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, 50);
}

function ConditionsBlock({ c }: { c?: ReactionConditions }) {
  if (!c) return null;
  const rows: Array<[string, string | undefined]> = [
    ['Solvent', c.solvent],
    ['Catalyst', c.catalyst],
    ['Reagents', c.reagents],
    ['Temperature', c.temperature],
    ['Pressure', c.pressure],
    ['Time', c.time],
  ];
  const visible = rows.filter(([, v]) => v && v.trim());
  if (visible.length === 0) return null;
  return (
    <div className="mt-1.5 ml-7 p-2 rounded-[3px] border" style={{ backgroundColor: 'hsl(var(--ct-paper2))', borderColor: 'hsl(var(--ct-border))' }}>
      <div className="flex items-center gap-1.5 mb-1.5">
        <img src={logoMark} alt="" className="h-4 w-auto" />
        <span className="font-mono-data uppercase text-[0.55rem] tracking-wider" style={{ color: 'hsl(var(--ct-muted))' }}>PREDICTED CONDITIONS</span>
        {typeof c.confidence === 'number' && (
          <span className="font-mono-data text-[0.55rem] px-1 py-px rounded-[2px]" style={{ color: 'hsl(var(--ct-logo-paper))', backgroundColor: c.confidence >= 0.7 ? 'hsl(var(--ct-status-green))' : c.confidence >= 0.4 ? 'hsl(var(--ct-status-gold))' : 'hsl(var(--ct-status-red))' }}>
            CONF {(c.confidence * 100).toFixed(0)}%
          </span>
        )}
        {typeof c.precedents === 'number' && (
          <span className="font-mono-data text-[0.55rem]" style={{ color: 'hsl(var(--ct-muted))' }}>· {c.precedents} precedents</span>
        )}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-0.5">
        {visible.map(([k, v]) => (
          <div key={k} className="font-body text-[0.72rem] leading-snug">
            <span className="font-mono-data uppercase text-[0.55rem] tracking-wider mr-1" style={{ color: 'hsl(var(--ct-muted))' }}>{k}:</span>
            <span style={{ color: 'hsl(var(--ct-ink))' }}>{v}</span>
          </div>
        ))}
      </div>
      {c.source && (
        <div className="font-mono-data text-[0.55rem] mt-1" style={{ color: 'hsl(var(--ct-muted))' }}>Source: {c.source}</div>
      )}
    </div>
  );
}

export default function TopRouteCard({ route, molecule, currency, preferredRegions = NO_REGIONS }: TopRouteCardProps) {
  const st = statusStyle(route.status);
  const green = computeGreenMetrics(molecule, route);
  const [citations, setCitations] = useState<Citation[]>([]);
  const [citLoading, setCitLoading] = useState(true);
  const catalog = useSupplierCatalog();
  // The same server ranking, and the same chosen factor, as the supplier ranking table further down.
  const ranking = useSupplierRanking(
    route.steps.flatMap(step => materialsForStep(step.conditions, catalog, step, route.steps)).map(m => ({ ref: m.key, keys: m.materialKeys })),
    currency, preferredRegions, catalog);

  useEffect(() => {
    let cancelled = false;
    setCitLoading(true);
    searchLiterature(buildQuery(molecule.name, route.name), 4).then(c => {
      if (!cancelled) {
        setCitations(c);
        setCitLoading(false);
      }
    });
    return () => { cancelled = true; };
  }, [molecule.name, route.name]);

  const stats = [
    { label: 'EST. YIELD', value: `${route.yieldPercent}%` },
    { label: 'COST/GRAM', value: fmt(route.costPerGram, currency) },
    { label: 'BATCH MATERIALS EST.', value: fmt(route.batchEstimate, currency) },
    { label: 'SCORE', value: route.score.toFixed(2) },
    { label: 'STEPS', value: route.steps.length },
  ];

  return (
    <section>
      <SectionLabel label="TOP RECOMMENDED ROUTE" />
      <div className="bg-card rounded-[3px] p-6" style={{ borderLeft: '5px solid hsl(var(--ct-teal))', border: '1.5px solid hsl(var(--ct-teal))', borderLeftWidth: '5px' }}>
        {/* Header */}
        <div className="flex flex-wrap items-center gap-2 mb-4">
          <span className="font-mono-data uppercase text-[0.6rem] tracking-wider text-brand-paper px-2 py-0.5 rounded-[1px]" style={{ backgroundColor: 'hsl(var(--ct-teal))' }}>★ Recommended</span>
          <span className="font-serif-display font-normal text-xl" style={{ color: 'hsl(var(--ct-ink))' }}>{route.name}</span>
          <span className="font-mono-data uppercase text-[0.6rem] tracking-wider" style={{ color: st.color }}>{st.icon} {route.status}</span>
          <EvidenceBadge level={toEvidenceLevel(route.evidence)} />
          {route.aiGenerated && (
            <span className="inline-flex items-center gap-1 font-mono-data uppercase text-[0.55rem] tracking-wider px-1.5 py-0.5 rounded-[2px]" style={{ backgroundColor: 'hsl(var(--ct-paper2))', color: 'hsl(var(--ct-status-gold))' }}>
              <Bot className="w-3 h-3" /> Chemtraceit AI proposal
            </span>
          )}
          {route.engine === 'verified-literature' && (
            <span className="inline-flex items-center gap-1 font-mono-data uppercase text-[0.55rem] tracking-wider px-1.5 py-0.5 rounded-[2px]" style={{ backgroundColor: 'hsl(var(--ct-paper2))', color: 'hsl(var(--ct-status-green))' }}>
              ✓ VERIFIED LITERATURE ROUTE
            </span>
          )}
        </div>

        {/* Stats */}
        <div id="route-metrics" className="flex flex-wrap gap-6 mb-5 scroll-mt-4">
          {stats.map(s => (
            <div key={s.label} className="text-center">
              <div className="font-mono-data text-[26px] font-normal" style={{ color: 'hsl(var(--ct-ink))' }}>{s.value}</div>
              <div className="font-mono-data uppercase text-[0.55rem] tracking-wider mt-0.5" style={{ color: 'hsl(var(--ct-muted))' }}>{s.label}</div>
            </div>
          ))}
        </div>

        {/* Green chemistry metrics */}
        <div className="mb-5 p-3 rounded-[3px]" style={{ backgroundColor: 'hsl(var(--ct-paper2))', borderLeft: '3px solid ' + ratingColor(green.rating) }}>
          <div className="flex items-center gap-2 mb-2">
            <Leaf className="w-3.5 h-3.5" style={{ color: ratingColor(green.rating) }} />
            <span className="font-mono-data uppercase text-[0.6rem] tracking-wider" style={{ color: 'hsl(var(--ct-muted))' }}>
              GREEN CHEMISTRY · <span style={{ color: ratingColor(green.rating) }}>{green.rating.toUpperCase()}</span>
            </span>
          </div>
          <div className="flex flex-wrap gap-4 sm:gap-6">
            <div>
              <div className="font-mono-data text-base font-medium" style={{ color: 'hsl(var(--ct-ink))' }}>{green.atomEconomyPct}%</div>
              <div className="font-mono-data uppercase text-[0.55rem] tracking-wider" style={{ color: 'hsl(var(--ct-muted))' }}>ATOM ECONOMY</div>
            </div>
            <div>
              <div className="font-mono-data text-base font-medium" style={{ color: 'hsl(var(--ct-ink))' }}>{green.pmi}</div>
              <div className="font-mono-data uppercase text-[0.55rem] tracking-wider" style={{ color: 'hsl(var(--ct-muted))' }}>PMI (kg/kg)</div>
            </div>
            <div>
              <div className="font-mono-data text-base font-medium" style={{ color: 'hsl(var(--ct-ink))' }}>{green.eFactor}</div>
              <div className="font-mono-data uppercase text-[0.55rem] tracking-wider" style={{ color: 'hsl(var(--ct-muted))' }}>E-FACTOR</div>
            </div>
          </div>
          <p className="font-body italic text-[0.7rem] mt-2" style={{ color: 'hsl(var(--ct-muted))' }}>{green.basis}</p>
        </div>

        {/* Synthesis pathway */}
        <div className="font-mono-data uppercase text-[0.58rem] tracking-wider mb-2" style={{ color: 'hsl(var(--ct-muted))' }}>SYNTHESIS PATHWAY</div>
        <div className="space-y-3 mb-4">
          {route.steps.map(step => (
            <div key={step.number} id={`route-step-${step.number}`} className="flex items-start gap-2.5 scroll-mt-4">
              <span className="flex-shrink-0 w-5 h-5 rounded-full flex items-center justify-center font-mono-data text-[0.6rem] text-brand-paper" style={{ backgroundColor: 'hsl(var(--ct-teal))' }}>{step.number}</span>
              <div className="flex-1 min-w-0">
                <span className="font-body text-sm leading-relaxed" style={{ color: 'hsl(var(--ct-ink))' }}>
                  {step.description}
                  {step.smiles && <code className="ml-1 font-mono-data text-[0.7rem] px-1 py-0.5 rounded-[2px]" style={{ backgroundColor: 'hsl(var(--ct-paper2))', color: 'hsl(var(--ct-teal))' }}>{step.smiles}</code>}
                </span>
                {typeof step.confidence === 'number' && (
                  <span className="ml-2 font-mono-data text-[0.55rem]" style={{ color: 'hsl(var(--ct-muted))' }}>· step conf {(step.confidence * 100).toFixed(0)}%</span>
                )}
                <button
                  onClick={() => emitExplainStep(step.number, step.description, route.name)}
                  className="ml-1 inline-flex items-center gap-1 font-mono-data text-[0.6rem] uppercase tracking-wider px-1.5 py-0.5 rounded-[2px] transition-colors"
                  style={{ color: 'hsl(var(--ct-teal))', backgroundColor: 'transparent', border: '1px solid hsl(var(--ct-teal))' }}
                  title="Ask the AI to explain this step"
                >
                  <Sparkles className="w-2.5 h-2.5" /> Explain
                </button>
                <ConditionsBlock c={step.conditions} />
                {materialsForStep(step.conditions, catalog, step, route.steps).length > 0 && (
                  <div className="mt-2 rounded-[2px] p-2" style={{ backgroundColor: 'hsl(var(--ct-paper2))' }}>
                    <div className="font-mono-data uppercase text-[0.55rem] tracking-wider mb-1" style={{ color: 'hsl(var(--ct-muted))' }}>Where to buy</div>
                    {ranking.status === 'ready' && (
                      <p className="font-body text-[0.65rem] mb-1" style={{ color: 'hsl(var(--ct-muted))' }}>Suppliers ranked by {FACTOR_NAME[ranking.factor].toLowerCase()}, best first. Change the ranking in the supplier ranking table below.</p>
                    )}
                    <ul className="space-y-2">
                      {materialsForStep(step.conditions, catalog, step, route.steps).map(m => (
                        <li key={m.name} className="text-xs font-body" style={{ color: 'hsl(var(--ct-ink))' }}>
                          <span className="font-medium">{m.name}</span>
                          <span className="ml-2 font-mono-data text-[0.6rem]" style={{ color: 'hsl(var(--ct-muted))' }}>{m.role}</span>
                          {m.offers.length === 0 ? (
                            <a href={m.fallbackUrl} target="_blank" rel="noopener noreferrer" className="ml-2 inline-flex items-center gap-0.5 underline text-[0.65rem]" style={{ color: 'hsl(var(--ct-teal))' }}>
                              Search suppliers <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          ) : (
                            <ul className="mt-0.5 ml-3 space-y-0.5">
                              {withRanking(m.offers, ranking.byRef.get(m.key), ranking.factor).map(({ offer: o, record }) => (
                                <li key={o.id} className="flex flex-wrap items-center gap-x-2">
                                  <a href={o.product_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 underline text-[0.65rem]" style={{ color: 'hsl(var(--ct-teal))' }}>
                                    {o.supplier} <ExternalLink className="w-2.5 h-2.5" />
                                  </a>
                                  <span className="text-[0.65rem]">{o.product_name}</span>
                                  <span className="font-mono-data text-[0.6rem]" style={{ color: 'hsl(var(--ct-muted))' }}>{o.cas && `CAS ${o.cas} · `}{o.pack_size}</span>
                                  <span className="font-mono-data text-[0.65rem]" style={{ color: 'hsl(var(--ct-teal))' }} title={o.price_note}>
                                    {catalogPrice(o, currency)}
                                  </span>
                                  <span className="font-mono-data text-[0.55rem]" style={{ color: 'hsl(var(--ct-muted))' }}>{priceLabel(o)}</span>
                                  {record && (
                                    <span className="font-mono-data text-[0.6rem] basis-full" style={{ color: 'hsl(var(--ct-ink))' }}>
                                      Unit price {unitPriceText(record)} · Lead time {leadTimeText(record)} · Ships from {regionText(record)} · Purity {purityText(record)}
                                    </span>
                                  )}
                                </li>
                              ))}
                            </ul>
                          )}
                        </li>
                      ))}
                    </ul>
                    <p className="mt-1 font-body italic text-[0.6rem]" style={{ color: 'hsl(var(--ct-muted))' }}>Prices update when changed. Currency conversions use indicative reference rates, not live exchange rates. Confirm on the supplier's site before ordering.</p>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Reagents */}
        <div className="font-mono-data uppercase text-[0.58rem] tracking-wider mb-1" style={{ color: 'hsl(var(--ct-muted))' }}>REAGENTS</div>
        <p className="font-body text-sm mb-4" style={{ color: 'hsl(var(--ct-ink))' }}>{procurementRows(routeReagents(route), catalog).map(r => r.name).join(', ')}</p>

        {/* Static curated citation, kept as historical reference */}
        <div className="p-3 rounded-r-[2px] mb-3" style={{ backgroundColor: 'hsl(var(--ct-paper2))', borderLeft: '3px solid hsl(var(--ct-amber))' }}>
          <span className="mr-1">📖</span>
          <span className="font-body italic text-sm leading-relaxed" style={{ color: 'hsl(var(--ct-muted))' }}>{route.citation}</span>
        </div>

        {/* Live literature from CrossRef */}
        <div className="mb-2">
          <div className="font-mono-data uppercase text-[0.6rem] tracking-wider mb-2" style={{ color: 'hsl(var(--ct-muted))' }}>
            LIVE LITERATURE · CrossRef
          </div>
          {citLoading && (
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 border-2 rounded-full animate-ct-spin" style={{ borderColor: 'hsl(var(--ct-teal))', borderTopColor: 'transparent' }} />
              <span className="font-mono-data text-[0.7rem]" style={{ color: 'hsl(var(--ct-muted))' }}>Searching journals…</span>
            </div>
          )}
          {!citLoading && citations.length === 0 && (
            <p className="font-body text-xs italic" style={{ color: 'hsl(var(--ct-muted))' }}>No relevant journal articles found via CrossRef.</p>
          )}
          {!citLoading && citations.length > 0 && (
            <ul className="space-y-1.5">
              {citations.map(c => (
                <li key={c.doi} className="font-body text-xs leading-snug" style={{ color: 'hsl(var(--ct-ink))' }}>
                  <a
                    href={c.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-baseline gap-1 hover:underline"
                    style={{ color: 'hsl(var(--ct-teal))' }}
                  >
                    <ExternalLink className="w-2.5 h-2.5 translate-y-[1px] flex-shrink-0" />
                    <span>
                      <span className="font-medium">{c.title}</span>
                      {c.journal && <span className="italic" style={{ color: 'hsl(var(--ct-muted))' }}> · {c.journal}</span>}
                      {c.year && <span style={{ color: 'hsl(var(--ct-muted))' }}> ({c.year})</span>}
                    </span>
                  </a>
                  <div className="font-body text-[0.7rem] pl-3.5" style={{ color: 'hsl(var(--ct-muted))' }}>{c.authors} · DOI: {c.doi}</div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Risk */}
        <div className="flex flex-wrap gap-4 mt-4 font-mono-data text-xs">
          <span>
            <span style={{ color: riskColor(route.supplyRisk) }}>●</span> Supply: {route.supplyRisk}
          </span>
          <span>
            <span style={{ color: riskColor(route.regulatoryRisk) }}>●</span> Regulatory: {route.regulatoryRisk}
          </span>
        </div>

        <p id="route-notes" className="font-body italic text-xs mt-2 scroll-mt-4" style={{ color: 'hsl(var(--ct-muted))' }}>{routeSummary(route, molecule)}</p>
      </div>

      {/* Risk notes */}
      {route.riskNotes?.map((note, i) => {
        const bg = note.type === 'error' ? 'hsl(var(--ct-blocked-bg))' : note.type === 'warning' ? 'hsl(var(--ct-review-bg))' : 'hsl(var(--ct-paper2))';
        const border = note.type === 'error' ? 'hsl(var(--ct-status-red))' : note.type === 'warning' ? 'hsl(var(--ct-status-gold))' : 'hsl(var(--ct-teal))';
        return (
          <div key={i} className="mt-2 p-3 rounded-[3px] font-body text-sm" style={{ backgroundColor: bg, borderLeft: `3px solid ${border}`, color: 'hsl(var(--ct-ink))' }}>
            {note.text}
          </div>
        );
      })}
    </section>
  );
}