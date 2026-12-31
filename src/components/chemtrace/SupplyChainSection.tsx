import type { PipelineResults } from '@/types/chemtrace';
import SectionLabel from './SectionLabel';
import { ExternalLink } from 'lucide-react';
import { useSupplierCatalog, procurementRows } from '@/lib/stepMaterials';
import { routeReagents } from '@/lib/invoice';
import { formatReagentPrice, type Currency } from '@/lib/currency';
import SupplierRanking from './SupplierRanking';

const statusChip = (s: string) => {
  const map: Record<string, { bg: string; text: string; icon: string }> = {
    PREFERRED: { bg: 'hsl(var(--ct-green-bg))', text: 'hsl(var(--ct-status-green))', icon: '✓' },
    STANDARD: { bg: 'hsl(var(--ct-paper2))', text: 'hsl(var(--ct-ink))', icon: '–' },
    RESTRICTED: { bg: 'hsl(var(--ct-review-bg))', text: 'hsl(var(--ct-status-gold))', icon: '△' },
    BLOCKED: { bg: 'hsl(var(--ct-blocked-bg))', text: 'hsl(var(--ct-status-red))', icon: '✕' },
  };
  return map[s] || map.STANDARD;
};

const riskDot = (r: string) => {
  if (r === 'low') return 'hsl(var(--ct-status-green))';
  if (r === 'medium') return 'hsl(var(--ct-status-gold))';
  return 'hsl(var(--ct-status-red))';
};

export default function SupplyChainSection({ results, currency }: { results: PipelineResults; currency: Currency }) {
  const { regulatory, location } = results;
  const rec = results.routes.find(r => r.id === results.recommendedRouteId);
  const catalog = useSupplierCatalog();
  if (!rec) return null;
  const reagents = procurementRows(routeReagents(rec), catalog);

  return (
    <section>
      <SectionLabel label="SUPPLY CHAIN & PROCUREMENT INTELLIGENCE" />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-5">
        {/* Regulatory */}
        <div>
          <h3 className="font-body font-semibold text-sm mb-2" style={{ color: 'hsl(var(--ct-ink))' }}>
            Regulatory framework — {location}
          </h3>
          {regulatory.regulations.map(r => (
            <div key={r} className="font-body text-[0.82rem] leading-relaxed" style={{ color: 'hsl(var(--ct-ink))' }}>— {r}</div>
          ))}
        </div>

        {/* Preferred regions */}
        <div>
          <h3 className="font-body font-semibold text-sm mb-2" style={{ color: 'hsl(var(--ct-ink))' }}>
            Preferred supplier regions
          </h3>
          <div className="flex flex-wrap gap-1.5 mb-2">
            {regulatory.preferredRegions.map(r => (
              <span key={r} className="font-mono-data uppercase text-[0.6rem] px-2 py-0.5 rounded-[1px]" style={{ backgroundColor: 'hsl(var(--ct-green-bg))', color: 'hsl(var(--ct-status-green))', border: '1px solid hsl(var(--ct-green-border))' }}>{r}</span>
            ))}
          </div>
          <p className="font-body text-xs" style={{ color: 'hsl(var(--ct-muted))' }}>{regulatory.jurisdictionNotes}</p>
        </div>
      </div>

      {/* Procurement table */}
      <div className="font-mono-data uppercase text-[0.58rem] tracking-wider mb-2" style={{ color: 'hsl(var(--ct-muted))' }}>REAGENT PROCUREMENT TABLE</div>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr style={{ backgroundColor: 'hsl(var(--ct-sidebar))' }}>
              {['Reagent', 'CAS', 'Supplier', 'Country', 'Price', 'Price checked', 'Lead (days)', 'Hazard', 'Geo Risk', `Status (${location})`, 'Export Ctrl'].map(h => (
                <th key={h} className="font-mono-data uppercase text-[0.63rem] text-brand-paper font-medium px-2 py-1.5 text-left whitespace-nowrap">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {reagents.map((r, i) => {
              const chip = statusChip(r.status);
              return (
                <tr
                  key={r.name + i}
                  className="transition-colors duration-150"
                  style={{
                    backgroundColor: i % 2 === 0 ? 'hsl(var(--ct-paper2))' : 'hsl(var(--card))',
                    borderBottom: '1px solid hsl(var(--ct-border))',
                  }}
                  onMouseEnter={e => (e.currentTarget.style.backgroundColor = 'hsl(var(--ct-paper2))')}
                  onMouseLeave={e => (e.currentTarget.style.backgroundColor = i % 2 === 0 ? 'hsl(var(--ct-paper2))' : 'hsl(var(--card))')}
                >
                  <td className="font-body text-[0.79rem] px-2 py-1.5" style={{ color: 'hsl(var(--ct-ink))' }}>{r.name}</td>
                  <td className="font-mono-data text-[0.72rem] px-2 py-1.5" style={{ color: 'hsl(var(--ct-ink))' }}>{r.cas}</td>
                  <td className="font-body text-[0.79rem] px-2 py-1.5">
                    <a
                      href={r.productUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 hover:underline"
                      style={{ color: 'hsl(var(--ct-teal))' }}
                      title={r.supplier === 'Not in catalogue' ? `Search suppliers for ${r.name}` : `Open ${r.supplier} page for ${r.name}`}
                    >
                      {r.supplier} <ExternalLink className="w-2.5 h-2.5" />
                    </a>
                  </td>
                  <td className="font-body text-[0.79rem] px-2 py-1.5">{r.country}</td>
                  <td className="font-mono-data text-[0.72rem] px-2 py-1.5">
                    <a
                      href={r.productUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hover:underline"
                      style={{ color: 'hsl(var(--ct-ink))' }}
                      title="Confirm the current price on the supplier's site"
                    >
                      {formatReagentPrice(r, currency)}
                    </a>
                  </td>
                  <td className="font-body text-[0.79rem] px-2 py-1.5">{r.availability}</td>
                  <td className="font-mono-data text-[0.72rem] px-2 py-1.5 text-center">{r.leadDays}</td>
                  <td className="font-body text-[0.72rem] px-2 py-1.5">{r.hazard}</td>
                  <td className="font-mono-data text-[0.72rem] px-2 py-1.5">
                    <span style={{ color: riskDot(r.geoRisk) }}>●</span> {r.geoRisk.charAt(0).toUpperCase() + r.geoRisk.slice(1)}
                  </td>
                  <td className="px-2 py-1.5">
                    <span className="font-mono-data text-[0.58rem] px-1.5 py-0.5 rounded-[1px]" style={{ backgroundColor: chip.bg, color: chip.text }}>{chip.icon} {r.status.charAt(0) + r.status.slice(1).toLowerCase()}</span>
                  </td>
                  <td className="font-mono-data text-[0.72rem] px-2 py-1.5" style={{ color: r.exportControlled ? 'hsl(var(--ct-status-gold))' : 'hsl(var(--ct-muted))' }}>
                    {r.exportControlled ? '⚠ Yes' : '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="font-body italic text-[0.7rem] mt-3" style={{ color: 'hsl(var(--ct-muted))' }}>
        Supplier, country and price show the cheapest listed offer for each reagent in the Chemtraceit supplier catalogue. Each price says whether it is an estimate, staff-checked or read from the supplier, with the date it was last checked. Reagents without a catalogue entry say so and link to a supplier search. Confirm pricing, pack size, lead time and shipping restrictions on the supplier's page before ordering.
      </p>

      <SupplierRanking rows={reagents} currency={currency} preferredRegions={regulatory.preferredRegions} catalog={catalog} />
    </section>
  );
}
