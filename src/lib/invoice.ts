// Pure rules for the reagent invoice: which lines it may contain, what the whole-pack purchase costs,
// how that relates to the batch material estimate, and which tax applies where. Unit-tested.
import type { SynthesisRoute, ReagentInfo } from '@/types/chemtrace';
import { convertFromGBP, reagentPriceGBP, type Currency } from './currency';
import { isPlaceholder, type MaterialUse } from './procurement';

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


/**
 * The only materials an invoice may list: the selected route's own starting materials, reagents,
 * catalysts and solvents. Anything attached to the route that it does not actually use is dropped,
 * and each entry carries the route steps that use it.
 */
export function routeReagents(route: SynthesisRoute): ReagentInfo[] {
  // Structures and names are kept apart: the name "CO" (carbon monoxide) is not the structure CO (methanol).
  const listed = new Set(route.reagents.map(x => x.trim()));
  const structures = new Map<string, MaterialUse[]>(), names = new Map<string, MaterialUse[]>();
  const add = (map: Map<string, MaterialUse[]>, key: string | undefined, step: number, role: string) => {
    const k = (key ?? '').trim();
    if (isPlaceholder(k)) return;
    const uses = map.get(k) ?? [];
    if (!uses.some(u => u.step === step && u.role === role)) uses.push({ step, role });
    map.set(k, uses);
  };
  const made = new Set<string>();
  route.steps.forEach(s => {
    const [lhs, rhs] = (s.reactionSmiles ?? '').split('>>');
    lhs?.split('.').forEach(x => { if (!made.has(x.trim())) add(structures, x, s.number, 'starting material'); });
    rhs?.split('.').forEach(x => made.add(x.trim()));
    (s.conditions?.reagents ?? '').split(/[,;]/).forEach(x => add(names, x, s.number, 'reagent'));
    add(names, s.conditions?.catalyst, s.number, 'catalyst');
    add(names, s.conditions?.solvent, s.number, 'solvent');
  });
  const out: ReagentInfo[] = [];
  for (const r of route.reagentProcurement) {
    const name = r.name.trim();
    if (isPlaceholder(name)) continue;
    if (r.smiles != null) {
      const smi = r.smiles.trim();
      if (structures.has(smi) || (name === smi && listed.has(name))) out.push({ ...r, usedIn: structures.get(smi) ?? [] });
    } else if (names.has(name) || listed.has(name)) out.push({ ...r, usedIn: names.get(name) ?? [] });
  }
  return out;
}

/** "Step 1: starting material, reagent · Step 3: catalyst" */
export function formatUses(uses: MaterialUse[] | undefined): string {
  if (!uses?.length) return 'Route material';
  const steps = [...new Set(uses.map(u => u.step))].sort((a, b) => a - b);
  return steps.map(n => `Step ${n}: ${uses.filter(u => u.step === n).map(u => u.role).join(', ')}`).join(' · ');
}

/** Supplier packs bought per material: one pack per 500 mg of product, never less than one. */
export const packsFor = (batchMg: number) => Math.max(1, Math.ceil(batchMg / 500));

/**
 * `route.reagentProcurement` must already hold the catalogue rows for `routeReagents(route)`.
 * Two different amounts are returned and must never be merged: `batch.materialCost` (what the batch
 * consumes, from the route cost model) and `subtotal` (what buying whole supplier packs costs).
 * Every line keeps its trace: the route steps that use it and the supplier pack it is priced from.
 */
export function generateInvoiceData(route: SynthesisRoute, batchMg: number, currency: Currency = 'GBP', location?: string) {
  const qty = packsFor(batchMg);
  const items = route.reagentProcurement.filter(r => !isPlaceholder(r.name)).map(r => {
    const basePrice = reagentPriceGBP(r);
    const unitPrice = basePrice == null ? null : convertFromGBP(basePrice, currency);
    return {
      reagent: r.name, cas: r.cas, supplier: r.supplier, packSize: r.packSize ?? '—', unitPrice, qty,
      total: unitPrice == null ? null : +(unitPrice * qty).toFixed(2),
      usedIn: r.usedIn ?? [], listedAs: r.listedAs ?? [r.name],
      productId: r.productId ?? null, productUrl: r.productUrl ?? null, priceBasis: r.availability,
    };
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
  };
}

export type InvoiceData = ReturnType<typeof generateInvoiceData>;
export type InvoiceLine = InvoiceData['items'][number];
export type InvoiceTotals = Pick<InvoiceData, 'batch' | 'subtotal' | 'tax' | 'grandTotal' | 'pricedCount' | 'unpricedCount'>;

// ── Saved invoices ─────────────────────────────────────────────────────────────────────────────
// An invoice is saved the first time it is opened. Reopening the same request (same molecule, route,
// batch, production location and currency) returns the saved record with its number, lines and totals.

/** What gets saved. The invoice number and save time are issued by the database. */
export interface InvoiceDraft {
  request_key: string; content_hash: string;
  molecule_name: string; route_name: string; location: string; batch_size_mg: number; currency: string;
  lines: InvoiceLine[]; totals: InvoiceTotals;
}
export interface InvoiceRecord extends InvoiceDraft { id: string; invoice_number: string; created_at: string }

export interface InvoiceRepo {
  findExact(requestKey: string, contentHash: string): Promise<InvoiceRecord | null>;
  findLatest(requestKey: string): Promise<InvoiceRecord | null>;
  insert(draft: InvoiceDraft): Promise<InvoiceRecord>;
}

/** Stable text fingerprint (cyrb53, two seeds). Not for security; only to tell invoices apart. */
function fingerprint(text: string): string {
  const h = (seed: number) => {
    let a = 0xdeadbeef ^ seed, b = 0x41c6ce57 ^ seed;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  };
  return `${h(1)}${h(2)}`;
}

interface InvoiceRequest { molecule: { name: string; smiles: string; canonicalSmiles?: string }; location: string; batchSizeMg: number }

/** Builds the record to save for this request from already-computed invoice data. */
export function invoiceDraft(request: InvoiceRequest, route: SynthesisRoute, invoice: InvoiceData): InvoiceDraft {
  const steps = route.steps.map(s => [s.number, s.reactionSmiles ?? '', s.conditions?.reagents ?? '', s.conditions?.catalyst ?? '', s.conditions?.solvent ?? '']);
  const request_key = fingerprint(JSON.stringify([request.molecule.canonicalSmiles ?? request.molecule.smiles, route.name, steps, request.batchSizeMg, request.location, invoice.currency]));
  const { batch, subtotal, tax, grandTotal, pricedCount, unpricedCount } = invoice;
  const content_hash = fingerprint(JSON.stringify([
    invoice.items.map(i => [i.reagent, i.cas, i.supplier, i.packSize, i.unitPrice, i.qty, i.total, i.productId, i.usedIn]),
    subtotal, tax.rate, tax.amount, grandTotal, batch.materialCost,
  ]));
  return {
    request_key, content_hash, molecule_name: request.molecule.name, route_name: route.name, location: request.location,
    batch_size_mg: request.batchSizeMg, currency: invoice.currency,
    lines: invoice.items, totals: { batch, subtotal, tax, grandTotal, pricedCount, unpricedCount },
  };
}

/**
 * Opening an invoice never changes a saved one:
 * - identical content was saved before → that record (same number);
 * - the request has a saved invoice with different content (prices moved since) → the saved record,
 *   unchanged, unless `reissue` asks for a new invoice with today's content and a new number;
 * - nothing saved yet → saved now.
 */
export async function openInvoice(repo: InvoiceRepo, draft: InvoiceDraft, opts: { reissue?: boolean } = {}): Promise<InvoiceRecord> {
  const exact = await repo.findExact(draft.request_key, draft.content_hash);
  if (exact) return exact;
  if (!opts.reissue) {
    const latest = await repo.findLatest(draft.request_key);
    if (latest) return latest;
  }
  return repo.insert(draft);
}

export const OVERBUY_NOTE = 'Why these differ: suppliers sell fixed pack sizes, so you must buy far more of each material than this batch uses. The purchase total pays for whole packs; the batch material cost counts only what the batch consumes. The unused remainder stays in your stock.';
