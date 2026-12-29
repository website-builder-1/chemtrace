import { describe, expect, it, vi } from 'vitest';
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
import { adaptEngineRoutes } from '@/lib/retrosynthesis';
import { enrichReagents, type CatalogProduct } from '@/lib/procurement';
import { generateInvoiceData, routeReagents, taxRule, OVERBUY_NOTE } from '@/lib/invoice';
import type { Currency } from '@/lib/currency';

// CHE-43 regression: the 500 mg ibuprofen run, UK production, GBP, as checked on 29 Dec 2026.
const p = (material_key: string, aliases: string[], smiles: string | null, cas: string, pack_size: string, price: number | null, supplier: string): CatalogProduct => ({
  id: `${material_key}-${supplier}`, material_key, aliases, smiles, cas, pack_size, price, supplier, currency: 'USD', country: '—', product_name: material_key,
  product_url: 'https://supplier.example', price_note: '', price_source: 'estimate', updated_at: '2026-09-27T19:00:00Z', price_checked_at: null, auto_status: null,
});
// Catalogue prices as held on 29 Dec 2026 (USD), including materials the route does not use.
const catalogue = [
  p('isobutylbenzene', [], 'CC(C)Cc1ccccc1', '538-93-2', '500 mL', 68, 'TCI Chemicals'),
  p('acetic anhydride', ['ac2o'], 'CC(=O)OC(C)=O', '108-24-7', '500 mL', 72, 'Sigma-Aldrich (Merck)'),
  p('acetic anhydride', ['ac2o'], 'CC(=O)OC(C)=O', '108-24-7', '500 mL', 48, 'TCI Chemicals'),
  p('hydrofluoric acid', ['hf'], null, '7664-39-3', '500 mL', 120, 'Sigma-Aldrich (Merck)'),
  p('hydrogen', ['h2'], '[HH]', '1333-74-0', 'Cylinder', null, 'Linde / BOC'),
  p('raney nickel', ['raney ni'], null, '7440-02-0', '100 g', 145, 'Sigma-Aldrich (Merck)'),
  p('carbon monoxide', ['co'], '[C-]#[O+]', '630-08-0', 'Cylinder', null, 'Linde / BOC'),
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
const build = (location: string, currency: Currency = 'GBP', cat = catalogue) => {
  const route = adaptEngineRoutes([bhc], 'verified-literature', location, 500, 206.28)[0];
  const rows = enrichReagents(routeReagents(route), cat, 'ready');
  return generateInvoiceData({ ...route, reagentProcurement: rows }, 500, currency, location);
};

describe('CHE-43: 500 mg ibuprofen, UK production, GBP', () => {
  const invoice = build('UK');

  it('batch estimate: 500 mg of product costs about £13 in materials consumed', () => {
    expect(invoice.batch).toEqual({ sizeMg: 500, materialCost: 13, costPerGram: 26 });
  });

  it('pack purchase total: whole supplier packs cost £420.47 before tax, separate from the batch estimate', () => {
    expect(invoice.subtotal).toBe(420.47);
    expect(invoice.items.every(i => i.qty === 1)).toBe(true);
    expect(invoice.subtotal).toBeGreaterThan(invoice.batch.materialCost);
    expect(invoice.grandTotal).toBe(504.56);
    expect(OVERBUY_NOTE).toMatch(/fixed pack sizes/);
    expect(OVERBUY_NOTE).toMatch(/whole packs/);
  });

  it('tax basis: UK production applies 20% UK VAT to the pack purchase and names the jurisdiction', () => {
    expect(invoice.tax).toMatchObject({ jurisdiction: 'United Kingdom', name: 'VAT', rate: 0.2, amount: 84.09 });
    expect(invoice.tax.basis).toMatch(/UK standard-rate VAT of 20%/);
  });

  it('tax basis: US production never gets 20% VAT, or any tax line amount', () => {
    const us = build('USA');
    expect(us.tax).toMatchObject({ jurisdiction: 'United States', rate: null, amount: null });
    expect(us.tax.basis).toMatch(/no VAT/);
    expect(us.grandTotal).toBe(us.subtotal);
    expect(us.grandTotal).toBe(420.47);
  });

  it('tax is applied only where one national rate exists', () => {
    expect(taxRule('EU').rate).toBeNull();
    expect(taxRule('India').rate).toBeNull();
    expect(taxRule('Atlantis')).toMatchObject({ jurisdiction: 'Atlantis', rate: null });
    expect(taxRule('Switzerland').rate).toBe(0.081);
    expect(taxRule('Japan').rate).toBe(0.1);
    expect(taxRule('China').rate).toBe(0.13);
  });

  it('invoice line list: exactly the route\'s materials, each once, with pack size and pack price', () => {
    expect(invoice.items.map(i => [i.reagent, i.supplier, i.packSize, i.unitPrice])).toEqual([
      ['isobutylbenzene', 'TCI Chemicals', '500 mL', 53.54],
      ['acetic anhydride', 'TCI Chemicals', '500 mL', 37.8],
      ['hydrofluoric acid', 'Sigma-Aldrich (Merck)', '500 mL', 94.49],
      ['hydrogen', 'Linde / BOC', 'Cylinder', null],
      ['raney nickel', 'Sigma-Aldrich (Merck)', '100 g', 114.17],
      ['carbon monoxide', 'Linde / BOC', 'Cylinder', null],
      ['palladium catalyst', 'Strem Chemicals', '1 g', 74.8],
      ['hydrochloric acid', 'Sigma-Aldrich (Merck)', '500 mL', 45.67],
    ]);
    expect(invoice.unpricedCount).toBe(2);
  });

  it('no methanol: carbon monoxide ("CO") is never read as the structure of methanol', () => {
    const text = JSON.stringify(invoice.items).toLowerCase();
    expect(text).not.toContain('methanol');
    expect(text).not.toContain('67-56-1');
    // Even if the catalogue lost its carbon monoxide entry, "CO" must not fall back to methanol.
    const without = build('UK', 'GBP', catalogue.filter(c => c.material_key !== 'carbon monoxide'));
    const co = without.items.find(i => i.reagent === 'carbon monoxide');
    expect(co).toMatchObject({ supplier: 'Not in catalogue', unitPrice: null });
    expect(JSON.stringify(without.items).toLowerCase()).not.toContain('methanol');
  });

  it('a material attached to the route that no step uses is kept off the invoice', () => {
    const route = adaptEngineRoutes([bhc], 'verified-literature', 'UK', 500, 206.28)[0];
    const stray = { ...route.reagentProcurement[0], name: 'methanol', smiles: 'CO' };
    const lines = routeReagents({ ...route, reagentProcurement: [...route.reagentProcurement, stray] });
    expect(lines.map(l => l.name)).not.toContain('methanol');
    expect(lines).toHaveLength(route.reagentProcurement.length);
  });
});
