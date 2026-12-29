import { describe, expect, it, vi } from 'vitest';
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
import { adaptEngineRoutes } from '@/lib/retrosynthesis';
import { enrichReagents, isPlaceholder, type CatalogProduct } from '@/lib/procurement';
import { generateInvoiceData, routeReagents, invoiceDraft, openInvoice, formatUses, type InvoiceDraft, type InvoiceRecord, type InvoiceRepo } from '@/lib/invoice';
import { materialsForStep } from '@/lib/stepMaterials';
import type { ReagentInfo } from '@/types/chemtrace';

// CHE-44 regression: one line per substance, no placeholder lines, a saved invoice that keeps its number.
const p = (material_key: string, aliases: string[], smiles: string | null, cas: string, pack_size: string, price: number | null, supplier: string): CatalogProduct => ({
  id: `${material_key}@${supplier}`, material_key, aliases, smiles, cas, pack_size, price, supplier, currency: 'USD', country: '—', product_name: material_key,
  product_url: `https://supplier.example/${encodeURIComponent(material_key)}`, price_note: '', price_source: 'estimate', updated_at: '2026-09-27T19:00:00Z', price_checked_at: null, auto_status: null,
});
const catalogue = [
  p('isobutylbenzene', [], 'CC(C)Cc1ccccc1', '538-93-2', '500 mL', 68, 'TCI Chemicals'),
  p('acetic anhydride', ['ac2o'], 'CC(=O)OC(C)=O', '108-24-7', '500 mL', 72, 'Sigma-Aldrich (Merck)'),
  p('acetic anhydride', ['ac2o'], 'CC(=O)OC(C)=O', '108-24-7', '500 mL', 48, 'TCI Chemicals'),
  p('hydrofluoric acid', ['hf'], null, '7664-39-3', '500 mL', 120, 'Sigma-Aldrich (Merck)'),
  p('hydrogen', ['h2'], '[HH]', '1333-74-0', 'Cylinder', null, 'Linde / BOC'),
  p('raney nickel', ['raney ni'], null, '7440-02-0', '100 g', 145, 'Sigma-Aldrich (Merck)'),
  p('carbon monoxide', ['co'], '[C-]#[O+]', '630-08-0', 'Cylinder', null, 'Linde / BOC'),
  // The live catalogue lists the combined string as an alias; it must still be split.
  p('palladium catalyst', ['pdcl2(pph3)2', 'pdcl2(pph3)2 / hcl'], null, '13965-03-2', '1 g', 95, 'Strem Chemicals'),
  p('methanol', ['meoh'], 'CO', '67-56-1', '1 L', 42, 'Fisher Scientific'),
  p('hydrochloric acid', ['hcl'], null, '7647-01-0', '500 mL', 58, 'Sigma-Aldrich (Merck)'),
];
const bhc = {
  id: 'R1', name: 'BHC (Hoechst) three-step green process', score: 0.95, yieldPercent: 77, decisionReason: '',
  startingMaterials: ['CC(C)Cc1ccccc1', 'CC(=O)OC(C)=O'],
  steps: [
    { number: 1, description: 'Friedel–Crafts acylation of isobutylbenzene', reactionSmiles: 'CC(C)Cc1ccccc1.CC(=O)OC(C)=O>>CC(=O)c1ccc(CC(C)C)cc1.CC(=O)O', conditions: { catalyst: 'HF', reagents: 'acetic anhydride', solvent: 'HF' } },
    { number: 2, description: 'Hydrogenation of ketone to alcohol', reactionSmiles: 'CC(=O)c1ccc(CC(C)C)cc1.[HH]>>CC(O)c1ccc(CC(C)C)cc1', conditions: { catalyst: 'Raney Ni', reagents: 'H2', solvent: 'none' } },
    { number: 3, description: 'Pd-catalysed carbonylation', reactionSmiles: 'CC(O)c1ccc(CC(C)C)cc1.[C-]#[O+]>>CC(C)Cc1ccc(C(C)C(=O)O)cc1', conditions: { catalyst: 'PdCl2(PPh3)2 / HCl', reagents: 'CO', solvent: 'none' } },
  ],
};
const request = (location = 'UK', batchSizeMg = 500) => ({ molecule: { name: 'Ibuprofen', smiles: 'CC(C)Cc1ccc(cc1)C(C)C(=O)O' }, location, batchSizeMg });
const build = (cat = catalogue, location = 'UK', batchMg = 500) => {
  const route = adaptEngineRoutes([bhc], 'verified-literature', location, batchMg, 206.28)[0];
  const rows = enrichReagents(routeReagents(route), cat, 'ready');
  const invoice = generateInvoiceData({ ...route, reagentProcurement: rows }, batchMg, 'GBP', location);
  return { route, rows, invoice, draft: invoiceDraft(request(location, batchMg), route, invoice) };
};
const r = (name: string, smiles?: string): ReagentInfo => ({ name, smiles, cas: '—', supplier: 'Not in catalogue', country: '—', price: 'Search suppliers', availability: 'No catalogue price', leadDays: 5, hazard: '', geoRisk: 'low', status: 'STANDARD', exportControlled: false });
const names = (list: ReagentInfo[], cat = catalogue) => enrichReagents(list, cat, 'ready').map(x => x.name);

describe('CHE-44: 500 mg ibuprofen, one line per substance', () => {
  const { route, rows, invoice } = build();

  it('lists each substance once, with combined entries split, and charges each once', () => {
    expect(invoice.items.map(i => i.reagent)).toEqual([
      'isobutylbenzene', 'acetic anhydride', 'hydrofluoric acid', 'hydrogen', 'raney nickel', 'carbon monoxide', 'palladium catalyst', 'hydrochloric acid',
    ]);
    expect(new Set(invoice.items.map(i => i.cas)).size).toBe(invoice.items.length);
    expect(invoice.items.every(i => i.qty === 1)).toBe(true);
    // acetic anhydride is priced once (£37.80), not twice.
    expect(invoice.items.filter(i => i.cas === '108-24-7').map(i => i.total)).toEqual([37.8]);
    expect(invoice.subtotal).toBe(420.47);
    expect(invoice.subtotal).toBe(+invoice.items.reduce((s, i) => s + (i.total ?? 0), 0).toFixed(2));
  });

  it('has no "none" anywhere: not in the route reagent list, the procurement rows or the invoice', () => {
    const all = JSON.stringify([route.reagents, rows.map(x => x.name), invoice.items.map(i => i.reagent)]).toLowerCase();
    expect(all).not.toContain('none');
  });

  it('keeps every line traceable to its route step and its supplier pack', () => {
    const trace = Object.fromEntries(invoice.items.map(i => [i.reagent, [formatUses(i.usedIn), i.productId, i.listedAs]]));
    expect(trace['isobutylbenzene']).toEqual(['Step 1: starting material', 'isobutylbenzene@TCI Chemicals', ['CC(C)Cc1ccccc1']]);
    expect(trace['acetic anhydride']).toEqual(['Step 1: starting material, reagent', 'acetic anhydride@TCI Chemicals', ['CC(=O)OC(C)=O', 'acetic anhydride']]);
    expect(trace['hydrofluoric acid']).toEqual(['Step 1: catalyst, solvent', 'hydrofluoric acid@Sigma-Aldrich (Merck)', ['HF']]);
    expect(trace['hydrogen']).toEqual(['Step 2: reagent', 'hydrogen@Linde / BOC', ['H2']]);
    expect(trace['palladium catalyst']).toEqual(['Step 3: catalyst', 'palladium catalyst@Strem Chemicals', ['PdCl2(PPh3)2']]);
    expect(trace['hydrochloric acid']).toEqual(['Step 3: catalyst', 'hydrochloric acid@Sigma-Aldrich (Merck)', ['HCl']]);
    for (const i of invoice.items) {
      expect(i.usedIn.length).toBeGreaterThan(0);
      expect(i.productUrl).toContain('https://supplier.example/');
      expect(i.packSize).not.toBe('—');
    }
  });

  it('lists each substance once per step in the step-by-step materials too', () => {
    const step1 = materialsForStep(route.steps[0].conditions, catalogue, route.steps[0], route.steps).map(m => m.name);
    expect(step1).toEqual(['isobutylbenzene', 'acetic anhydride', 'hydrofluoric acid']);
    const step3 = materialsForStep(route.steps[2].conditions, catalogue, route.steps[2], route.steps).map(m => m.name);
    expect(step3).toEqual(['carbon monoxide', 'palladium catalyst', 'hydrochloric acid']);
  });
});

describe('CHE-44: alias pairs resolve to one line', () => {
  it('hydrogen / H2', () => {
    expect(names([r('hydrogen'), r('H2'), r('[HH]', '[HH]'), r('H2 gas')])).toEqual(['hydrogen']);
  });
  it('carbon monoxide / CO, and never methanol', () => {
    expect(names([r('carbon monoxide'), r('CO'), r('[C-]#[O+]', '[C-]#[O+]')])).toEqual(['carbon monoxide']);
    expect(names([r('CO'), r('CO', 'CO')])).toEqual(['carbon monoxide', 'methanol']);
  });
  it('acetic anhydride written as a structure, a name and an abbreviation', () => {
    const [line, ...rest] = enrichReagents([r('CC(=O)OC(C)=O', 'CC(=O)OC(C)=O'), r('acetic anhydride'), r('Ac2O'), r('Acetic Anhydride')], catalogue, 'ready');
    expect(rest).toEqual([]);
    expect(line).toMatchObject({ name: 'acetic anhydride', supplier: 'TCI Chemicals', unitPrice: 48 });
    expect(line.listedAs).toEqual(['CC(=O)OC(C)=O', 'acetic anhydride', 'Ac2O', 'Acetic Anhydride']);
  });
  it('still merges when the supplier catalogue has no entry for the substance', () => {
    expect(names([r('hydrogen'), r('H2'), r('carbon monoxide'), r('CO'), r('CC(=O)OC(C)=O', 'CC(=O)OC(C)=O'), r('acetic anhydride')], []))
      .toEqual(['hydrogen', 'carbon monoxide', 'acetic anhydride']);
    expect(enrichReagents([r('H2')], [], 'ready')[0].supplier).toBe('Not in catalogue');
  });
  it('none, blank, "-" and similar never become lines, alone or inside a combined entry', () => {
    for (const x of ['none', 'None', ' ', '', '-', '—', 'n/a', 'N/A', 'neat', 'no solvent', 'solvent-free']) expect(isPlaceholder(x)).toBe(true);
    for (const x of ['HCl', 'CO', 'O', 'nonane']) expect(isPlaceholder(x)).toBe(false);
    expect(names([r('none'), r(''), r('-'), r('n/a'), r('HCl / none'), r('none / none')])).toEqual(['hydrochloric acid']);
    const route = adaptEngineRoutes([bhc], 'verified-literature', 'UK', 500, 206.28)[0];
    const invoice = generateInvoiceData({ ...route, reagentProcurement: [r('none'), r('-'), r('')] }, 500, 'GBP', 'UK');
    expect(invoice.items).toEqual([]);
  });
});

describe('CHE-44: saved invoices', () => {
  const memoryRepo = () => {
    const saved: InvoiceRecord[] = [];
    const repo: InvoiceRepo = {
      findExact: async (k, h) => saved.find(x => x.request_key === k && x.content_hash === h) ?? null,
      findLatest: async k => [...saved].reverse().find(x => x.request_key === k) ?? null,
      insert: async (d: InvoiceDraft) => {
        const rec = { ...structuredClone(d), id: `id-${saved.length + 1}`, invoice_number: `CT-2026-${String(saved.length + 1).padStart(6, '0')}`, created_at: `2026-12-29T22:0${saved.length}:00Z` };
        saved.push(rec); return rec;
      },
    };
    return { repo, saved };
  };

  it('the same invoice keeps its number, lines and totals when reopened or rerendered', async () => {
    const { repo, saved } = memoryRepo();
    const first = await openInvoice(repo, build().draft);
    const again = await openInvoice(repo, build().draft);
    const third = await openInvoice(repo, build().draft);
    expect(first.invoice_number).toBe('CT-2026-000001');
    expect([again.invoice_number, third.invoice_number]).toEqual([first.invoice_number, first.invoice_number]);
    expect(again.lines).toEqual(first.lines);
    expect(again.totals).toEqual(first.totals);
    expect(saved).toHaveLength(1);
    expect(build().draft.request_key).toBe(build().draft.request_key);
  });

  it('a different invoice gets a different number', async () => {
    const { repo, saved } = memoryRepo();
    const uk = await openInvoice(repo, build().draft);
    const usa = await openInvoice(repo, build(catalogue, 'USA').draft);
    const bigger = await openInvoice(repo, build(catalogue, 'UK', 1000).draft);
    expect(new Set([uk.invoice_number, usa.invoice_number, bigger.invoice_number]).size).toBe(3);
    expect(saved).toHaveLength(3);
  });

  it('a saved invoice is shown as saved after prices change, until a new one is issued', async () => {
    const { repo, saved } = memoryRepo();
    const original = await openInvoice(repo, build().draft);
    const dearer = catalogue.map(c => c.material_key === 'isobutylbenzene' ? { ...c, price: 100 } : c);
    const changed = build(dearer).draft;
    expect(changed.request_key).toBe(original.request_key);
    expect(changed.content_hash).not.toBe(original.content_hash);

    const reopened = await openInvoice(repo, changed);
    expect(reopened.invoice_number).toBe(original.invoice_number);
    expect(reopened.totals.subtotal).toBe(420.47);
    expect(reopened.lines).toEqual(original.lines);

    const reissued = await openInvoice(repo, changed, { reissue: true });
    expect(reissued.invoice_number).not.toBe(original.invoice_number);
    expect(reissued.totals.subtotal).toBeGreaterThan(420.47);
    expect(saved[0]).toEqual(original);
    // Issuing again with the same prices does not create a third record.
    expect((await openInvoice(repo, changed, { reissue: true })).invoice_number).toBe(reissued.invoice_number);
    expect(saved).toHaveLength(2);
  });
});
