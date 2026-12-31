import { describe, expect, it } from 'vitest';
import { convertCurrency } from '@/lib/currency';
import { convertCurrency as sharedConvert } from '../../supabase/functions/_shared/currency.ts';
import { FACTORS, isFactor, normalise, packQuantity, rank, rankMaterial, regionPosition, type CatalogueOffer } from '../../supabase/functions/supplier-ranking/ranking.ts';
import { inOrder, leadTimeText, purityText, regionText, unitPriceText, withRanking } from '@/lib/supplierRanking';

const offer = (id: string, patch: Partial<CatalogueOffer> = {}): CatalogueOffer => ({
  id, material_key: 'acid', supplier: `Supplier ${id}`, country: 'USA', product_name: 'Acid', product_url: 'https://example.com',
  pack_size: '500 g', price: 127, currency: 'USD', grade: '99%', lead_time_days: 5, ...patch,
});
const ids = (list: { id: string }[]) => list.map(x => x.id);

describe('normalised supplier record', () => {
  it('gives the price of one gram in the single requested currency, converted once from the original', () => {
    expect(normalise(offer('a'), 'GBP')).toMatchObject({ unit_price: 0.2, unit_currency: 'GBP', price_basis: 'g', pack_price: 127, pack_currency: 'USD' });
    expect(normalise(offer('a'), 'USD').unit_price).toBeCloseTo(0.254);
    expect(normalise(offer('a', { pack_size: '1 kg', price: 117, currency: 'EUR' }), 'GBP').unit_price).toBeCloseTo(0.1);
  });
  it('uses the same conversion as every other price in the app', () => {
    expect(convertCurrency).toBe(sharedConvert);
  });
  it('keeps packs sold by volume per millilitre instead of guessing a density', () => {
    expect(normalise(offer('a', { pack_size: '1 L', price: 127 }), 'USD')).toMatchObject({ unit_price: 0.127, price_basis: 'mL' });
    expect(packQuantity('500 mL')).toEqual({ quantity: 500, basis: 'mL' });
    expect(packQuantity('Cylinder')).toBeNull();
  });
  it('stores missing values as missing, never as zero', () => {
    const r = normalise(offer('a', { price: null, lead_time_days: null, country: '', grade: null }), 'GBP');
    expect(r).toMatchObject({ unit_price: null, price_basis: null, lead_time_days: null, ship_region: null, purity_percent: null, purity_grade: null });
    expect(normalise(offer('a', { price: 0 }), 'GBP').unit_price).toBeNull();
    expect(normalise(offer('a', { pack_size: 'Cylinder' }), 'GBP').unit_price).toBeNull();
    expect(normalise(offer('a', { currency: 'JPY' }), 'GBP').unit_price).toBeNull();
    expect([unitPriceText(r), leadTimeText(r), regionText(r), purityText(r)]).toEqual(['Unknown', 'Unknown', 'Unknown', 'Unknown']);
  });
  it('keeps a real lead time of 0 days as 0, not as unknown', () => {
    expect(normalise(offer('a', { lead_time_days: 0 }), 'GBP').lead_time_days).toBe(0);
  });
  it('reads a stated percentage from the grade and keeps the grade as written', () => {
    expect(normalise(offer('a', { grade: '>98%' }), 'GBP')).toMatchObject({ purity_percent: 98, purity_grade: '>98%' });
    expect(normalise(offer('a', { grade: 'ACS' }), 'GBP')).toMatchObject({ purity_percent: null, purity_grade: 'ACS' });
  });
});

describe('ranking on one dominant factor', () => {
  const cheapSlow = offer('cheap', { price: 50, lead_time_days: 30, country: 'Japan', grade: '95%' });
  const dearFast = offer('dear', { price: 200, lead_time_days: 1, country: 'UK', grade: '99.9%' });
  const middle = offer('mid', { price: 100, lead_time_days: 7, country: 'Germany', grade: 'ACS' });
  const records = [dearFast, middle, cheapSlow].map(o => normalise(o, 'GBP'));
  const preferred = ['UK', 'EU', 'Switzerland'];

  it('ranks cheapest unit price first', () => {
    expect(ids(rank(records, 'price', preferred))).toEqual(['cheap', 'mid', 'dear']);
  });
  it('ranks shortest lead time first', () => {
    expect(ids(rank(records, 'lead_time', preferred))).toEqual(['dear', 'mid', 'cheap']);
  });
  it('ranks by the preferred regions of the production location, in their order', () => {
    expect(ids(rank(records, 'region', preferred))).toEqual(['dear', 'mid', 'cheap']);
    expect(regionPosition('Germany/USA', ['USA', 'EU'])).toBe(0);
    expect(regionPosition('France', ['UK', 'EU'])).toBe(1);
    expect(regionPosition('Canada', ['UK', 'EU'])).toBe(2);
  });
  it('ranks the highest stated purity first, then named grades', () => {
    expect(ids(rank(records, 'purity', preferred))).toEqual(['dear', 'cheap', 'mid']);
  });
  it('is a strict priority, not a blend: the best on the chosen factor wins however poor its other values', () => {
    const worstElsewhere = normalise(offer('z', { price: 1, lead_time_days: 365, country: 'Canada', grade: null }), 'GBP');
    expect(ids(rank([...records, worstElsewhere], 'price', preferred))[0]).toBe('z');
    expect(ids(rank([...records, worstElsewhere], 'lead_time', preferred)).at(-1)).toBe('z');
  });
  it('breaks an exact tie with the other factors in a fixed order, then by supplier name', () => {
    const a = normalise(offer('a', { lead_time_days: 3, price: 90 }), 'GBP');
    const b = normalise(offer('b', { lead_time_days: 3, price: 60 }), 'GBP');
    expect(ids(rank([a, b], 'lead_time'))).toEqual(['b', 'a']);
    const twin1 = normalise(offer('t1', { supplier: 'Zeta' }), 'GBP'), twin2 = normalise(offer('t2', { supplier: 'Alpha' }), 'GBP');
    expect(ids(rank([twin1, twin2], 'price'))).toEqual(['t2', 't1']);
  });
  it('lists per-gram prices before per-millilitre prices, which cannot be compared with them', () => {
    const byVolume = normalise(offer('vol', { pack_size: '1 L', price: 1 }), 'GBP');
    expect(ids(rank([byVolume, ...records], 'price')).at(-1)).toBe('vol');
  });
});

describe('suppliers missing the factor being sorted on', () => {
  const noLead = offer('nolead', { lead_time_days: null, price: 10 });
  const fast = offer('fast', { lead_time_days: 2, price: 300 });
  const slow = offer('slow', { lead_time_days: 40, price: 200 });
  const noPrice = offer('noprice', { price: null, lead_time_days: 1 });

  it('puts a supplier with no lead time last on a lead-time sort and still lists it', () => {
    const out = rank([noLead, fast, slow].map(o => normalise(o, 'GBP')), 'lead_time');
    expect(ids(out)).toEqual(['fast', 'slow', 'nolead']);
    expect(leadTimeText(out[2])).toBe('Unknown');
  });
  it('ranks that same supplier first on price, where its value is known', () => {
    expect(ids(rank([noLead, fast, slow].map(o => normalise(o, 'GBP')), 'price'))[0]).toBe('nolead');
  });
  it('never drops a supplier on any factor, and a missing value is last on that factor only', () => {
    const all = [noLead, fast, slow, noPrice, offer('bare', { price: null, lead_time_days: null, country: null, grade: null })];
    const m = rankMaterial('acid', all, 'GBP', ['USA']);
    for (const f of FACTORS) {
      expect(m.order[f]).toHaveLength(all.length);
      expect(new Set(m.order[f])).toEqual(new Set(ids(all)));
      expect(m.order[f].at(-1)).toBe('bare');
    }
    expect(m.order.price.slice(-2)).toEqual(['noprice', 'bare']);
    expect(m.order.lead_time[0]).toBe('noprice');
    expect(ids(inOrder(m, 'lead_time'))).toEqual(m.order.lead_time);
  });
  it('ranks an empty list of suppliers as an empty list', () => {
    expect(rankMaterial('nothing', [], 'GBP')).toMatchObject({ suppliers: [], order: { price: [], lead_time: [], region: [], purity: [] } });
  });
});

describe('screen helpers', () => {
  it('accepts only the four factors', () => {
    expect(FACTORS).toEqual(['price', 'lead_time', 'region', 'purity']);
    expect(isFactor('lead_time')).toBe(true);
    expect(isFactor('weighted')).toBe(false);
    expect(isFactor(null)).toBe(false);
  });
  it('shows the unit price in the selected currency with its basis', () => {
    expect(unitPriceText(normalise(offer('a'), 'USD'))).toBe('$0.254/g');
    expect(unitPriceText(normalise(offer('a', { pack_size: '5 g' }), 'GBP'))).toBe('£20.00/g');
  });
  it('orders catalogue offers by the ranking and keeps any the ranking does not know', () => {
    const m = rankMaterial('acid', [offer('x', { lead_time_days: 9 }), offer('y', { lead_time_days: 2 })], 'GBP');
    const out = withRanking([{ id: 'x' }, { id: 'new' }, { id: 'y' }], m, 'lead_time');
    expect(out.map(o => o.offer.id)).toEqual(['y', 'x', 'new']);
    expect(withRanking([{ id: 'x' }, { id: 'y' }], undefined, 'price').map(o => o.offer.id)).toEqual(['x', 'y']);
  });
});
