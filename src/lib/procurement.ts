// Pure rules for the Reagent Procurement tables: which catalogue offer a reagent gets,
// and how honestly its price may be labelled. No network access here, so it is unit-tested.
import type { Currency } from './currency';
import { convertCurrency, isCurrency } from './currency';
import { supplierSearchUrl } from './supplierLinks';

export interface CatalogProduct {
  id: string; supplier: string; material_key: string; aliases: string[]; product_name: string; smiles: string | null;
  cas: string | null; pack_size: string; price: number | null; currency: string; product_url: string; price_note: string;
  country: string; price_source: string; updated_at: string; price_checked_at: string | null; auto_status?: string | null;
}
export type CatalogState = 'loading' | 'ready' | 'error';
export type PriceStatus = 'live' | 'supplier' | 'staff' | 'estimate';

/** A supplier price counts as live only for this long after the supplier's page last confirmed it. */
export const LIVE_WINDOW_MS = 36 * 3600_000;
export const PRICE_FOUND = 'price found';

/**
 * live     – read from the supplier's page, and that read succeeded within the live window
 * supplier – read from the supplier's page earlier, but the latest check was blocked or is old
 * staff    – typed in by Chemtraceit staff
 * estimate – never confirmed with the supplier
 * For an automatic price, updated_at is the last time the supplier's page confirmed it.
 */
export function priceStatus(o: Pick<CatalogProduct, 'price_source' | 'updated_at' | 'auto_status'>, now = Date.now()): PriceStatus {
  if (o.price_source === 'manual') return 'staff';
  if (o.price_source !== 'auto') return 'estimate';
  const fresh = now - new Date(o.updated_at).getTime() < LIVE_WINDOW_MS;
  return o.auto_status === PRICE_FOUND && fresh ? 'live' : 'supplier';
}

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export function priceLabel(o: Pick<CatalogProduct, 'price_source' | 'updated_at' | 'auto_status'>, now = Date.now()): string {
  const when = day(o.updated_at);
  switch (priceStatus(o, now)) {
    case 'live': return `Live supplier price · ${when}`;
    case 'supplier': return `Supplier price · last checked ${when}`;
    case 'staff': return `Staff-checked · ${when}`;
    default: return `Estimate · last checked ${when}`;
  }
}

const QUALIFIERS = new Set(['conc', 'concentrated', 'dil', 'dilute', 'aq', 'aqueous', 'glacial', 'anhydrous', 'dry', 'cat', 'catalytic',
  'excess', 'gas', 'liquid', 'solution', 'fuming', 'promoter', 'catalyst', 'eq', 'equiv', 'm', 'n']);

export const normName = (s: string) => s.toLowerCase().replace(/\s\([^)]*\)/g, ' ').split(/\s+/)
  .map(t => t.replace(/[.,:]+$/, '')).filter(Boolean).join(' ');

const names = (p: CatalogProduct) => [p.material_key, ...(p.aliases ?? [])].map(normName);
const isSkip = (name: string) => /^(none|neat|n\/a|—|-)?$/.test(normName(name));

/** Certain matches only: the structure, then the exact name or a listed alias. */
function exactOffers(name: string, cat: CatalogProduct[], smiles?: string): CatalogProduct[] {
  if (smiles) { const s = cat.filter(p => p.smiles === smiles); if (s.length) return s; }
  const n = normName(name);
  const byName = cat.filter(p => names(p).includes(n));
  if (byName.length) return byName;
  // Runs saved before structures were stored separately carry the structure in the name.
  return cat.filter(p => p.smiles != null && p.smiles === name.trim());
}

/** A listed name plus only grade words, e.g. "conc. H2SO4" or "glacial acetic acid". */
function qualifiedOffers(name: string, cat: CatalogProduct[]): CatalogProduct[] {
  const tokens = normName(name).split(' ');
  const core = tokens.filter(t => !QUALIFIERS.has(t) && !/^\d+(\.\d+)?%?$/.test(t)).join(' ');
  if (!core || core === tokens.join(' ')) return [];
  return cat.filter(p => names(p).includes(core));
}

export function findOffers(name: string, cat: CatalogProduct[], smiles?: string): CatalogProduct[] {
  const exact = exactOffers(name, cat, smiles);
  return exact.length ? exact : qualifiedOffers(name, cat);
}

/** One reagent entry can name several materials ("A / B"); each gets its own row. */
export function resolveMaterial(name: string, cat: CatalogProduct[], smiles?: string): Array<{ name: string; offers: CatalogProduct[] }> {
  const whole = exactOffers(name, cat, smiles);
  if (whole.length || smiles) return [{ name, offers: whole }];
  const parts = name.split(/\s+\/\s+|\s+or\s+|\s+\+\s+/i).map(s => s.trim()).filter(Boolean);
  if (parts.length > 1) return parts.map(p => ({ name: p, offers: findOffers(p, cat) }));
  return [{ name, offers: qualifiedOffers(name, cat) }];
}

const gbp = (o: CatalogProduct) => o.price != null && isCurrency(o.currency) ? convertCurrency(o.price, o.currency, 'GBP') : Infinity;
export const cheapestFirst = (offers: CatalogProduct[]) => [...offers].sort((a, b) => gbp(a) - gbp(b)).slice(0, 3);

interface Row {
  name: string; cas: string; supplier: string; country: string; price: string; availability: string;
  productUrl?: string; unitPrice?: number; packSize?: string; priceCurrency?: Currency; smiles?: string;
}

/**
 * Turn a route's reagent list into procurement rows from the supplier catalogue:
 * the cheapest listed offer per material, or an honest "Not in catalogue" row. Nothing is invented.
 */
export function enrichReagents<T extends Row>(list: T[], cat: CatalogProduct[], state: CatalogState, now = Date.now()): T[] {
  const rows = list.filter(r => !isSkip(r.name));
  const blank = { cas: '—', country: '—', unitPrice: undefined, packSize: undefined, priceCurrency: undefined };
  if (state !== 'ready') {
    const loading = state === 'loading';
    return rows.map(r => ({ ...r, ...blank, supplier: loading ? 'Loading catalogue…' : 'Catalogue unavailable', price: '—',
      availability: loading ? 'Loading' : 'Supplier catalogue could not be loaded. Reload to retry.', productUrl: supplierSearchUrl(r.name) }));
  }
  const out: T[] = [], seen = new Set<string>();
  for (const r of rows) {
    for (const part of resolveMaterial(r.name, cat, r.smiles)) {
      if (isSkip(part.name)) continue;
      const o = cheapestFirst(part.offers)[0];
      const key = o ? `p:${o.material_key}` : `n:${normName(part.name)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (!o) {
        out.push({ ...r, ...blank, name: part.name, supplier: 'Not in catalogue', price: 'Search suppliers',
          availability: 'No catalogue price', productUrl: supplierSearchUrl(part.name) });
        continue;
      }
      const byStructure = o.smiles != null && (o.smiles === r.smiles || o.smiles === part.name.trim());
      out.push({ ...r, name: byStructure ? o.material_key : part.name, cas: o.cas ?? '—', supplier: o.supplier, country: o.country || '—',
        price: o.price != null ? `${o.currency} ${o.price} / ${o.pack_size}` : `Quote on request (${o.pack_size})`,
        unitPrice: o.price ?? undefined, packSize: o.pack_size, priceCurrency: isCurrency(o.currency) ? o.currency : undefined,
        availability: priceLabel(o, now), productUrl: o.product_url });
    }
  }
  return out;
}
