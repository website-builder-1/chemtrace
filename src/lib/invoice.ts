// Pure rules for the reagent invoice: which lines it may contain, what the whole-pack purchase costs,
// how that relates to the batch material estimate, and which tax applies where. Unit-tested.
import type { SynthesisRoute, ReagentInfo } from '@/types/chemtrace';
import { convertFromGBP, reagentPriceGBP, type Currency } from './currency';

export interface TaxRule {
  /** Production jurisdiction as shown on the invoice. */
  jurisdiction: string;
  /** Name of the tax in that jurisdiction. */
  name: string;
  /** Rate applied to the purchase subtotal, or null when no single rate can honestly be applied. */
  rate: number | null;
  /** Why the rate is applied, or why none is. */
  basis: string;
}

const TAX_RULES: Record<string, TaxRule> = {
  UK: { jurisdiction: 'United Kingdom', name: 'VAT', rate: 0.2, basis: 'UK standard-rate VAT of 20% on goods delivered in the UK.' },
  Switzerland: { jurisdiction: 'Switzerland', name: 'VAT', rate: 0.081, basis: 'Swiss standard-rate VAT of 8.1% on goods delivered in Switzerland.' },
  Japan: { jurisdiction: 'Japan', name: 'Consumption tax', rate: 0.1, basis: 'Japanese consumption tax at the standard 10% rate.' },
  China: { jurisdiction: 'China', name: 'VAT', rate: 0.13, basis: 'Chinese VAT at the 13% rate for general goods.' },
  USA: { jurisdiction: 'United States', name: 'Sales tax', rate: null, basis: 'The United States has no VAT and no federal sales tax. State or local sales and use tax depends on the delivery state and is not included.' },
  EU: { jurisdiction: 'European Union', name: 'VAT', rate: null, basis: 'The VAT rate depends on the EU member state of delivery (17% to 27%) and is not included.' },
  India: { jurisdiction: 'India', name: 'GST', rate: null, basis: 'The GST rate depends on each chemical\'s HSN classification and is not included.' },
};

/** Tax is applied only where the production jurisdiction has one national rate for these goods. */
export function taxRule(location: string | undefined): TaxRule {
  return (location && TAX_RULES[location]) || {
    jurisdiction: location || 'Not specified', name: 'Tax', rate: null,
    basis: 'No tax rule is held for this production location, so tax is not included.',
  };
}

const isPlaceholder = (name: string) => /^(none|neat|n\/a|-|–|—)?$/i.test(name.trim());

/**
 * The only materials an invoice may list: the selected route's own starting materials, reagents,
 * catalysts and solvents. Anything attached to the route that it does not actually use is dropped.
 */
export function routeReagents(route: SynthesisRoute): ReagentInfo[] {
  // Structures and names are kept apart: the name "CO" (carbon monoxide) is not the structure CO (methanol).
  const listed = new Set(route.reagents.map(x => x.trim()));
  const structures = new Set<string>(), names = new Set<string>();
  route.steps.forEach(s => {
    s.reactionSmiles?.split('>>')[0]?.split('.').forEach(x => structures.add(x.trim()));
    (s.conditions?.reagents ?? '').split(/[,;]/).forEach(x => names.add(x.trim()));
    if (s.conditions?.catalyst) names.add(s.conditions.catalyst.trim());
    if (s.conditions?.solvent) names.add(s.conditions.solvent.trim());
  });
  return route.reagentProcurement.filter(r => {
    const name = r.name.trim();
    if (isPlaceholder(name)) return false;
    if (r.smiles != null) return structures.has(r.smiles.trim()) || (name === r.smiles.trim() && listed.has(name));
    return names.has(name) || listed.has(name);
  });
}

/** Supplier packs bought per material: one pack per 500 mg of product, never less than one. */
export const packsFor = (batchMg: number) => Math.max(1, Math.ceil(batchMg / 500));

/**
 * `route.reagentProcurement` must already hold the catalogue rows for `routeReagents(route)`.
 * Two different amounts are returned and must never be merged: `batch.materialCost` (what the batch
 * consumes, from the route cost model) and `subtotal` (what buying whole supplier packs costs).
 */
export function generateInvoiceData(route: SynthesisRoute, batchMg: number, currency: Currency = 'GBP', location?: string) {
  const qty = packsFor(batchMg);
  const items = route.reagentProcurement.filter(r => !isPlaceholder(r.name)).map(r => {
    const basePrice = reagentPriceGBP(r);
    const unitPrice = basePrice == null ? null : convertFromGBP(basePrice, currency);
    return { reagent: r.name, cas: r.cas, supplier: r.supplier, packSize: r.packSize ?? '—', unitPrice, qty, total: unitPrice == null ? null : +(unitPrice * qty).toFixed(2) };
  });
  const subtotal = +items.reduce((s, i) => s + (i.total ?? 0), 0).toFixed(2);
  const rule = taxRule(location);
  const taxAmount = rule.rate == null ? null : +(subtotal * rule.rate).toFixed(2);
  const pricedCount = items.filter(i => i.total != null).length;
  return {
    items, currency, pricedCount, unpricedCount: items.length - pricedCount, incomplete: pricedCount < items.length,
    batch: { sizeMg: batchMg, materialCost: convertFromGBP(route.batchEstimate, currency), costPerGram: convertFromGBP(route.costPerGram, currency) },
    subtotal,
    tax: { ...rule, amount: taxAmount },
    grandTotal: +(subtotal + (taxAmount ?? 0)).toFixed(2),
    invoiceNumber: `CT-${Date.now().toString(36).toUpperCase()}`,
    date: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
  };
}

export type InvoiceData = ReturnType<typeof generateInvoiceData>;

export const OVERBUY_NOTE = 'Why these differ: suppliers sell fixed pack sizes, so you must buy far more of each material than this batch uses. The purchase total pays for whole packs; the batch material cost counts only what the batch consumes. The unused remainder stays in your stock.';
