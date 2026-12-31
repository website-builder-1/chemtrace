import { Fragment } from 'react';
import { ExternalLink } from 'lucide-react';
import type { Currency } from '@/lib/currency';
import {
  FACTORS, FACTOR_HEADING, FACTOR_NAME, inOrder, leadTimeText, purityText, regionText, unitPriceText, useSupplierRanking, type Factor,
} from '@/lib/supplierRanking';

interface Row { name: string; supplier: string; productUrl?: string; materialKeys?: string[] }

const muted = { color: 'hsl(var(--ct-muted))' };
const ink = { color: 'hsl(var(--ct-ink))' };
const cell: Record<Factor, (r: Parameters<typeof unitPriceText>[0]) => string> = {
  price: unitPriceText, lead_time: leadTimeText, region: regionText, purity: purityText,
};

/** Every catalogue supplier of each reagent, in the order the supplier-ranking function returns. */
export default function SupplierRanking({ rows, currency, preferredRegions, catalog }: { rows: Row[]; currency: Currency; preferredRegions: string[]; catalog: unknown }) {
  const ranking = useSupplierRanking(rows.map(r => ({ ref: r.name, keys: r.materialKeys ?? [] })), currency, preferredRegions, catalog);
  const { factor, preference } = ranking;

  return (
    <div className="mt-5" data-testid="supplier-ranking">
      <div className="flex flex-wrap items-end justify-between gap-2 mb-2">
        <div className="font-mono-data uppercase text-[0.58rem] tracking-wider" style={muted}>SUPPLIER RANKING</div>
        {preference && (
          <label className="font-body text-xs flex items-center gap-2" style={ink}>
            Default ranking
            <select
              className="font-body text-xs px-2 py-1 rounded-[3px] border bg-card focus:outline-none focus:ring-1 focus:ring-[hsl(var(--ct-teal))]"
              style={{ borderColor: 'hsl(var(--ct-border))', color: 'hsl(var(--ct-ink))' }}
              value={preference}
              disabled={ranking.saving}
              onChange={e => ranking.savePreference(e.target.value as Factor)}
            >
              {FACTORS.map(f => <option key={f} value={f}>{FACTOR_NAME[f]}</option>)}
            </select>
          </label>
        )}
      </div>
      <p className="font-body text-xs mb-2" style={ink} data-testid="supplier-ranking-state" aria-live="polite">
        {ranking.status === 'loading' && 'Ranking suppliers…'}
        {ranking.status === 'error' && 'The supplier ranking could not be loaded. Reload to retry.'}
        {ranking.status === 'ready' && `Suppliers for each reagent, best first by ${FACTOR_NAME[factor].toLowerCase()}${factor === preference ? ' (your default)' : ''}. Select a column heading to rank by it.`}
      </p>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr style={{ backgroundColor: 'hsl(var(--ct-sidebar))' }}>
              {['Reagent', 'Rank', 'Supplier'].map(h => (
                <th key={h} scope="col" className="font-mono-data uppercase text-[0.63rem] text-brand-paper font-medium px-2 py-1.5 text-left whitespace-nowrap">{h}</th>
              ))}
              {FACTORS.map(f => (
                <th key={f} scope="col" aria-sort={f === factor ? 'ascending' : 'none'} className="px-2 py-1.5 text-left whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => ranking.sortBy(f)}
                    className="font-mono-data uppercase text-[0.63rem] text-brand-paper font-medium hover:underline focus:outline-none focus-visible:underline"
                    title={`Rank suppliers by ${FACTOR_NAME[f].toLowerCase()}, best first`}
                  >
                    {FACTOR_HEADING[f]}{f === factor ? ' ▾' : ''}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => {
              const bg = i % 2 === 0 ? 'hsl(var(--ct-paper2))' : 'hsl(var(--card))';
              const border = '1px solid hsl(var(--ct-border))';
              const material = ranking.byRef.get(row.name);
              const suppliers = material ? inOrder(material, factor) : [];
              if (!row.materialKeys?.length || (ranking.status === 'ready' && suppliers.length === 0)) {
                // No supplier data: the same wording and link as the procurement table above.
                return (
                  <tr key={row.name} style={{ backgroundColor: bg, borderBottom: border }}>
                    <td className="font-body text-[0.79rem] px-2 py-1.5" style={ink}>{row.name}</td>
                    <td className="font-mono-data text-[0.72rem] px-2 py-1.5" style={muted}>—</td>
                    <td colSpan={5} className="font-body text-[0.79rem] px-2 py-1.5">
                      <a href={row.productUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:underline" style={{ color: 'hsl(var(--ct-teal))' }}
                        title={`Search suppliers for ${row.name}`}>
                        {row.materialKeys?.length ? 'Not in catalogue' : row.supplier} <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    </td>
                  </tr>
                );
              }
              if (!material) {
                return (
                  <tr key={row.name} style={{ backgroundColor: bg, borderBottom: border }}>
                    <td className="font-body text-[0.79rem] px-2 py-1.5" style={ink}>{row.name}</td>
                    <td colSpan={6} className="font-body text-[0.79rem] px-2 py-1.5" style={muted}>{ranking.status === 'error' ? 'Ranking unavailable' : 'Ranking…'}</td>
                  </tr>
                );
              }
              return (
                <Fragment key={row.name}>
                  {suppliers.map((s, n) => (
                    <tr key={s.id} data-material={row.name} data-supplier={s.supplier} style={{ backgroundColor: bg, borderBottom: n === suppliers.length - 1 ? border : undefined }}>
                      {n === 0 && <td rowSpan={suppliers.length} className="font-body text-[0.79rem] px-2 py-1.5 align-top" style={ink}>{row.name}</td>}
                      <td className="font-mono-data text-[0.72rem] px-2 py-1.5" style={ink}>{n + 1}</td>
                      <td className="font-body text-[0.79rem] px-2 py-1.5">
                        <a href={s.product_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 hover:underline" style={{ color: 'hsl(var(--ct-teal))' }}
                          title={`Open ${s.supplier} page for ${s.product_name}`}>
                          {s.supplier} <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      </td>
                      {FACTORS.map(f => {
                        const value = cell[f](s);
                        const pack = f === 'price' && s.pack_size ? (s.pack_price != null ? `${s.pack_currency} ${s.pack_price} / ${s.pack_size}` : `Quote on request (${s.pack_size})`) : undefined;
                        return (
                          <td key={f} data-factor={f} title={pack} className={`${f === 'region' ? 'font-body text-[0.79rem]' : 'font-mono-data text-[0.72rem]'} px-2 py-1.5 whitespace-nowrap`}
                            style={value === 'Unknown' ? muted : { ...ink, fontWeight: f === factor ? 600 : undefined }}>
                            {value}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="font-body italic text-[0.7rem] mt-3" style={muted}>
        The chosen factor alone decides the order; the other three only separate exact ties. A supplier with no value for the chosen factor is listed last and shown as Unknown, never left out.
        Unit price is the listed pack price divided by the pack quantity, in your selected currency: per gram for packs sold by weight and per millilitre for packs sold by volume, which cannot be compared with each other, so per-gram prices come first. Packs with no stated quantity, such as gas cylinders, have no unit price.
        Region puts suppliers in this location's preferred regions{preferredRegions.length ? ` (${preferredRegions.join(', ')})` : ''} first, in that order. Purity ranks stated percentages highest first, then named grades.
      </p>
    </div>
  );
}
