import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import type { ReactionConditions, RouteStep } from '@/types/chemtrace';
import { supplierSearchUrl } from './supplierLinks';
import { formatCurrency, type Currency } from './currency';
import { cheapestFirst, enrichReagents, identify, isPlaceholder, resolveMaterial, type CatalogProduct, type CatalogState } from './procurement';

export { priceLabel, priceStatus } from './procurement';
export type { CatalogProduct } from './procurement';
export interface StepMaterial { name: string; role: string; offers: CatalogProduct[]; fallbackUrl: string; key: string;
  /** Catalogue material keys behind the offers; the supplier ranking is requested for these. */
  materialKeys: string[] }

const SELECT = 'id, material_key, aliases, product_name, smiles, cas, pack_size, price, currency, product_url, price_note, price_source, updated_at, price_checked_at, auto_status, suppliers(name, country)';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const toProduct = (r: any): CatalogProduct => ({ ...r, supplier: r.suppliers?.name ?? '', country: r.suppliers?.country ?? '' });

let current: CatalogProduct[] = [];
let state: CatalogState = 'loading';
let loaded: Promise<void> | null = null;
const listeners = new Set<(c: CatalogProduct[]) => void>();
const emit = () => listeners.forEach(l => l(current));

async function refetch() {
  const { data, error } = await supabase.from('supplier_products').select(SELECT);
  if (error) {
    console.error('Supplier catalogue failed to load:', error.message);
    // Keep the last good copy; with none, say so instead of showing every reagent as unlisted.
    if (state !== 'ready') { state = 'error'; loaded = null; current = []; emit(); }
    return;
  }
  state = 'ready'; current = (data ?? []).map(toProduct); emit();
}

function start() {
  loaded ??= (async () => {
    await refetch();
    if (state !== 'ready') return;
    // Any price change by staff or the price refresh appears immediately.
    supabase.channel('supplier_products_live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'supplier_products' }, () => { refetch(); })
      .subscribe();
  })();
}

/** Procurement rows for a route's reagents, from the catalogue as it is loaded right now. */
export function procurementRows<T extends Parameters<typeof enrichReagents>[0][number]>(list: T[], cat: CatalogProduct[]): T[] {
  return enrichReagents(list, cat, cat.length ? 'ready' : state);
}

/** Whether the catalogue behind `cat` is loaded, still loading or failed to load. */
export const catalogStatus = (cat: CatalogProduct[]): CatalogState => (cat.length ? 'ready' : state);

export function useSupplierCatalog() {
  const [cat, setCat] = useState<CatalogProduct[]>(current);
  useEffect(() => { listeners.add(setCat); start(); setCat(current); return () => { listeners.delete(setCat); }; }, []);
  return cat;
}

export function catalogPrice(o: CatalogProduct, currency: Currency): string {
  return o.price != null ? formatCurrency(o.price, o.currency, currency) : 'Quote on request';
}

const keysOf = (offers: CatalogProduct[]) => [...new Set(offers.map(o => o.material_key))];

/** Reactants of a step (from its reaction SMILES) that are bought in, not made in an earlier step. */
function startingMaterials(step: RouteStep, earlierProducts: Set<string>, cat: CatalogProduct[]): StepMaterial[] {
  const lhs = step.reactionSmiles?.split('>>')[0];
  if (!lhs) return [];
  return lhs.split('.').filter(s => s && !earlierProducts.has(s)).map(smi => {
    const m = identify(smi, cat, smi);
    return { name: m.label, key: m.key, role: 'Starting material', offers: cheapestFirst(m.offers), fallbackUrl: supplierSearchUrl(m.label), materialKeys: keysOf(m.offers) };
  });
}

export function materialsForStep(c: ReactionConditions | undefined, cat: CatalogProduct[], step?: RouteStep, allSteps?: RouteStep[]): StepMaterial[] {
  const out: StepMaterial[] = [];
  if (step) {
    const earlier = new Set<string>();
    for (const s of allSteps ?? []) {
      if (s.number >= step.number) break;
      s.reactionSmiles?.split('>>')[1]?.split('.').forEach(x => earlier.add(x));
    }
    out.push(...startingMaterials(step, earlier, cat));
  }
  if (c) {
    const items: Array<[string, string]> = [];
    const split = (s?: string) => (s ?? '').split(/[,;]/).map(x => x.trim()).filter(Boolean);
    split(c.reagents).forEach(n => items.push([n, 'Reagent']));
    split(c.catalyst).forEach(n => items.push([n, 'Catalyst']));
    if (c.solvent) items.push([c.solvent, 'Solvent']);
    items.forEach(([entry, role]) => resolveMaterial(entry, cat).forEach(m =>
      out.push({ name: m.label, key: m.key, role, offers: cheapestFirst(m.offers), fallbackUrl: supplierSearchUrl(m.label), materialKeys: keysOf(m.offers) })));
  }
  const seen = new Set<string>();
  return out.filter(m => {
    // The same substance is listed once per step, however the route wrote it; placeholders never.
    if (seen.has(m.key) || isPlaceholder(m.name)) return false;
    seen.add(m.key); return true;
  });
}
