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

/** Blank or placeholder entries ("none", "-", "n/a", "neat"…) are not substances and never become lines. */
export const isPlaceholder = (name: string | null | undefined) =>
  /^(|none|neat|n\/?a|n\.a\.?|nil|null|no solvent|solvent[- ]free|-+|–+|—+)$/.test(normName(name ?? ''));

/**
 * Names and formulas that mean the same substance, used when the supplier catalogue has no entry to
 * say so. Identity only: no prices, suppliers or properties come from here.
 */
const KNOWN: Array<{ key: string; names: string[]; smiles?: string }> = [
  { key: 'hydrogen', names: ['h2', 'hydrogen gas'], smiles: '[HH]' },
  { key: 'carbon monoxide', names: ['co'], smiles: '[C-]#[O+]' },
  { key: 'acetic anhydride', names: ['ac2o'], smiles: 'CC(=O)OC(C)=O' },
  { key: 'oxygen', names: ['o2'], smiles: 'O=O' },
  { key: 'water', names: ['h2o'], smiles: 'O' },
  { key: 'methanol', names: ['meoh'], smiles: 'CO' },
  { key: 'ethanol', names: ['etoh'], smiles: 'CCO' },
  { key: 'hydrochloric acid', names: ['hcl'] },
  { key: 'hydrofluoric acid', names: ['hf'] },
  { key: 'sulfuric acid', names: ['h2so4'] },
  { key: 'phosphoric acid', names: ['h3po4'] },
  { key: 'triethylamine', names: ['et3n', 'tea'] },
  { key: 'dichloromethane', names: ['dcm', 'ch2cl2'] },
  { key: 'tetrahydrofuran', names: ['thf'] },
];

/** Every substance the catalogue or the built-in list can name, for recognising names in free text. Identity only. */
export function substanceNames(cat: CatalogProduct[]): Array<{ key: string; names: string[] }> {
  const by = new Map<string, Set<string>>();
  const put = (key: string, list: string[]) => { const set = by.get(key) ?? new Set<string>(); list.forEach(n => set.add(n)); by.set(key, set); };
  cat.forEach(p => put(`m:${normName(p.material_key)}`, names(p)));
  KNOWN.forEach(k => put(`m:${k.key}`, [k.key, ...k.names]));
  return [...by].map(([key, set]) => ({ key, names: [...set] }));
}

/** Certain matches only: the structure, then the exact name or a listed alias. */
function exactOffers(name: string, cat: CatalogProduct[], smiles?: string): CatalogProduct[] {
  if (smiles) { const s = cat.filter(p => p.smiles === smiles); if (s.length) return s; }
  const n = normName(name);
  const byName = cat.filter(p => names(p).includes(n));
  // A name is never read as a structure: "CO" is carbon monoxide, not the structure of methanol.
  return byName;
}

/** A listed name plus only grade words, e.g. "conc. H2SO4" or "glacial acetic acid". */
function coreName(name: string): string {
  const tokens = normName(name).split(' ');
  const core = tokens.filter(t => !QUALIFIERS.has(t) && !/^\d+(\.\d+)?%?$/.test(t)).join(' ');
  return core === tokens.join(' ') ? '' : core;
}
function qualifiedOffers(name: string, cat: CatalogProduct[]): CatalogProduct[] {
  const core = coreName(name);
  return core ? cat.filter(p => names(p).includes(core)) : [];
}

export function findOffers(name: string, cat: CatalogProduct[], smiles?: string): CatalogProduct[] {
  const exact = exactOffers(name, cat, smiles);
  return exact.length ? exact : qualifiedOffers(name, cat);
}

export interface Material {
  /** Same key = same substance; a run lists it once. */
  key: string;
  /** Canonical name shown on the line. */
  label: string;
  /** How the route wrote it. */
  name: string;
  offers: CatalogProduct[];
}

/** One substance, however the route wrote it: by structure, name, formula or alias. */
export function identify(name: string, cat: CatalogProduct[], smiles?: string): Material {
  const offers = findOffers(name, cat, smiles);
  if (offers.length) return { key: `m:${normName(offers[0].material_key)}`, label: offers[0].material_key, name, offers };
  const n = normName(name), core = coreName(name);
  const known = KNOWN.find(k => (smiles != null && k.smiles === smiles) || [k.key, ...k.names].some(x => x === n || (core !== '' && x === core)));
  if (known) return { key: `m:${known.key}`, label: known.key, name, offers: [] };
  return { key: smiles ? `s:${smiles}` : `n:${n}`, label: name, name, offers: [] };
}

/**
 * A route entry can name several substances ("A / B", "A + B", "A or B"); each becomes its own material.
 * Only an entry that is itself a catalogue product name stays whole.
 */
export function resolveMaterial(name: string, cat: CatalogProduct[], smiles?: string): Material[] {
  if (smiles) return [identify(name, cat, smiles)];
  if (isPlaceholder(name)) return [];
  const whole = normName(name);
  if (cat.some(p => normName(p.material_key) === whole)) return [identify(name, cat)];
  const parts = name.split(/\s+\/\s+|\s+or\s+|\s+\+\s+/i).map(s => s.trim());
  if (parts.length < 2) return [identify(name, cat)];
  return parts.filter(s => !isPlaceholder(s)).map(p => identify(p, cat));
}

const gbp = (o: CatalogProduct) => o.price != null && isCurrency(o.currency) ? convertCurrency(o.price, o.currency, 'GBP') : Infinity;
/** Every offer, cheapest pack first. None is dropped: the supplier ranking decides the order shown to the chemist. */
export const cheapestFirst = (offers: CatalogProduct[]) => [...offers].sort((a, b) => gbp(a) - gbp(b));

export interface MaterialUse { step: number; role: string }

interface Row {
  name: string; cas: string; supplier: string; country: string; price: string; availability: string;
  productUrl?: string; unitPrice?: number; packSize?: string; priceCurrency?: Currency; smiles?: string;
  /** Route steps that use this substance, and as what. */
  usedIn?: MaterialUse[];
  /** Every way the route wrote this substance (merged into this one line). */
  listedAs?: string[];
  /** Supplier catalogue pack the price comes from. */
  productId?: string;
  /** Catalogue material keys this line matched; the supplier ranking is requested for these. */
  materialKeys?: string[];
}

const mergeUses = (a: MaterialUse[] = [], b: MaterialUse[] = []) => {
  const out = [...a];
  b.forEach(u => { if (!out.some(x => x.step === u.step && x.role === u.role)) out.push(u); });
  return out.sort((x, y) => x.step - y.step);
};

/**
 * Turn a route's reagent list into procurement rows from the supplier catalogue: one row per substance
 * (names, formulas, aliases and structures of the same substance merge), with the cheapest listed offer
 * or an honest "Not in catalogue" row. Placeholders never become rows. Nothing is invented.
 */
export function enrichReagents<T extends Row>(list: T[], cat: CatalogProduct[], state: CatalogState, now = Date.now()): T[] {
  const ready = state === 'ready';
  const blank = { cas: '—', country: '—', unitPrice: undefined, packSize: undefined, priceCurrency: undefined, productId: undefined, materialKeys: undefined };
  const out: T[] = [], byKey = new Map<string, T>();
  for (const r of list) {
    if (isPlaceholder(r.name)) continue;
    for (const m of resolveMaterial(r.name, ready ? cat : [], r.smiles)) {
      const seen = byKey.get(m.key);
      if (seen) {
        // Same substance already listed: count it once, keep the trace of where it came from.
        seen.usedIn = mergeUses(seen.usedIn, r.usedIn);
        if (!seen.listedAs!.includes(m.name)) seen.listedAs!.push(m.name);
        continue;
      }
      const base = { ...r, name: m.label, listedAs: [m.name], usedIn: mergeUses([], r.usedIn) };
      const o = cheapestFirst(m.offers)[0];
      let row: T;
      if (!ready) {
        const loading = state === 'loading';
        row = { ...base, ...blank, supplier: loading ? 'Loading catalogue…' : 'Catalogue unavailable', price: '—',
          availability: loading ? 'Loading' : 'Supplier catalogue could not be loaded. Reload to retry.', productUrl: supplierSearchUrl(m.name) };
      } else if (!o) {
        row = { ...base, ...blank, supplier: 'Not in catalogue', price: 'Search suppliers',
          availability: 'No catalogue price', productUrl: supplierSearchUrl(m.label) };
      } else {
        row = { ...base, cas: o.cas ?? '—', supplier: o.supplier, country: o.country || '—',
          price: o.price != null ? `${o.currency} ${o.price} / ${o.pack_size}` : `Quote on request (${o.pack_size})`,
          unitPrice: o.price ?? undefined, packSize: o.pack_size, priceCurrency: isCurrency(o.currency) ? o.currency : undefined,
          availability: priceLabel(o, now), productUrl: o.product_url, productId: o.id,
          materialKeys: [...new Set(m.offers.map(x => x.material_key))] };
      }
      byKey.set(m.key, row); out.push(row);
    }
  }
  return out;
}
