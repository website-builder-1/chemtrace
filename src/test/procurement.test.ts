import { describe, expect, it } from 'vitest';
import { enrichReagents, priceLabel, priceStatus, type CatalogProduct } from '@/lib/procurement';

type Row = { name: string; smiles?: string; cas: string; supplier: string; country: string; price: string; availability: string; productUrl?: string; unitPrice?: number };
const NOW = new Date('2026-12-29T12:00:00Z').getTime();
const p = (o: Partial<CatalogProduct>): CatalogProduct => ({
  id: Math.random().toString(36), supplier: 'Sigma-Aldrich (Merck)', country: 'Germany/USA', material_key: 'x', aliases: [], product_name: 'x', smiles: null, cas: null,
  pack_size: '500 mL', price: 10, currency: 'USD', product_url: 'https://supplier.example/x', price_note: '', price_source: 'estimate',
  updated_at: '2026-09-27T19:00:00Z', price_checked_at: '2026-12-29T06:00:00Z', auto_status: 'blocked by supplier (403)', ...o,
});
const cat = [
  p({ material_key: 'methanol', aliases: ['meoh'], smiles: 'CO', cas: '67-56-1', supplier: 'Fisher Scientific', country: 'USA', price: 42, pack_size: '1 L', product_url: 'https://fisher.example/methanol' }),
  p({ material_key: 'carbon monoxide', aliases: ['co'], smiles: '[C-]#[O+]', cas: '630-08-0', supplier: 'Linde / BOC', country: 'UK/Germany', price: null, pack_size: 'Cylinder' }),
  p({ material_key: 'acetic anhydride', aliases: ['ac2o'], smiles: 'CC(=O)OC(C)=O', cas: '108-24-7', price: 72 }),
  p({ material_key: 'acetic anhydride', aliases: ['ac2o'], smiles: 'CC(=O)OC(C)=O', cas: '108-24-7', supplier: 'TCI Chemicals', country: 'Japan', price: 48, product_url: 'https://tci.example/ac2o' }),
  p({ material_key: 'ethanol', aliases: ['etoh'], smiles: 'CCO', cas: '64-17-5', price: 85 }),
  p({ material_key: 'hydrochloric acid', aliases: ['hcl'], cas: '7647-01-0', price: 58 }),
  p({ material_key: 'sulfuric acid', aliases: ['h2so4'], cas: '7664-93-9', price: 66 }),
  p({ material_key: 'hydrogen', aliases: ['h2'], smiles: '[HH]', cas: '1333-74-0', supplier: 'Linde / BOC', country: 'UK/Germany', price: null, pack_size: 'Cylinder' }),
];
const r = (name: string, smiles?: string): Row => ({ name, smiles, cas: '—', supplier: 'Not in catalogue', country: '—', price: 'Search suppliers', availability: 'No catalogue price' });
const rows = (list: Row[]) => enrichReagents(list, cat, 'ready', NOW);

describe('reagent procurement rows', () => {
  it("gives each reagent its own supplier, country, CAS, pack price, product link and checked date", () => {
    const [meoh, ac2o] = rows([r('CO', 'CO'), r('acetic anhydride')]);
    expect(meoh).toMatchObject({ name: 'methanol', supplier: 'Fisher Scientific', country: 'USA', cas: '67-56-1', price: 'USD 42 / 1 L', productUrl: 'https://fisher.example/methanol' });
    expect(ac2o).toMatchObject({ supplier: 'TCI Chemicals', country: 'Japan', cas: '108-24-7', price: 'USD 48 / 500 mL', productUrl: 'https://tci.example/ac2o' });
    expect(ac2o.availability).toBe('Estimate · last checked 27 Sept 2026');
  });
  it('reads the reagent name "CO" as carbon monoxide, not as the structure of methanol', () => {
    expect(rows([r('CO')])[0]).toMatchObject({ supplier: 'Linde / BOC', cas: '630-08-0' });
  });
  it('shows "Not in catalogue" with a supplier search link for unlisted reagents, never a made-up or look-alike entry', () => {
    for (const name of ['ethanolamine', 'hydrogen peroxide', 'CC(C)Cc1ccccc1']) {
      const [row] = rows([r(name)]);
      expect(row).toMatchObject({ supplier: 'Not in catalogue', country: '—', cas: '—', price: 'Search suppliers', unitPrice: undefined });
      expect(row.productUrl).toContain('pubchem.ncbi.nlm.nih.gov');
      expect(row.productUrl).toContain(encodeURIComponent(name));
      expect(JSON.stringify(row)).not.toMatch(/sigma|Germany/i);
    }
  });
  it('accepts grade words, splits combined entries, and drops duplicates and "none"', () => {
    expect(rows([r('conc. H2SO4')])[0].cas).toBe('7664-93-9');
    expect(rows([r('PdCl2(PPh3)2 / HCl')]).map(x => [x.name, x.supplier])).toEqual([['PdCl2(PPh3)2', 'Not in catalogue'], ['hydrochloric acid', 'Sigma-Aldrich (Merck)']]);
    expect(rows([r('CC(=O)OC(C)=O', 'CC(=O)OC(C)=O'), r('acetic anhydride'), r('none')]).map(x => x.name)).toEqual(['acetic anhydride']);
  });
  it('does not call reagents unlisted while the catalogue is loading or failed to load', () => {
    expect(enrichReagents([r('ethanol')], [], 'loading')[0].supplier).toBe('Loading catalogue…');
    expect(enrichReagents([r('ethanol')], [], 'error')[0].supplier).toBe('Catalogue unavailable');
  });
});

describe('price freshness labels', () => {
  const at = (h: number) => new Date(NOW - h * 3600_000).toISOString();
  it('never shows an estimate or a staff price as live', () => {
    expect(priceStatus(p({ price_source: 'estimate', auto_status: 'price found', updated_at: at(1) }), NOW)).toBe('estimate');
    expect(priceLabel(p({ price_source: 'estimate' }), NOW)).toBe('Estimate · last checked 27 Sept 2026');
    expect(priceLabel(p({ price_source: 'manual', updated_at: '2026-12-01T10:00:00Z' }), NOW)).toBe('Staff-checked · 1 Dec 2026');
  });
  it('shows a supplier price as live only when the latest check succeeded recently', () => {
    expect(priceLabel(p({ price_source: 'auto', auto_status: 'price found', updated_at: at(6) }), NOW)).toBe('Live supplier price · 29 Dec 2026');
  });
  it('keeps the previous price as "last checked <date>" when the supplier blocks the request or the check is old', () => {
    expect(priceLabel(p({ price_source: 'auto', auto_status: 'blocked by supplier (403)', updated_at: '2026-12-20T06:00:00Z' }), NOW)).toBe('Supplier price · last checked 20 Dec 2026');
    expect(priceStatus(p({ price_source: 'auto', auto_status: 'price found', updated_at: at(72) }), NOW)).toBe('supplier');
  });
});
