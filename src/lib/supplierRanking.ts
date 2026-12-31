// Client side of the supplier ranking (CHE-21). The order is decided only by the supplier-ranking server
// function (rules: supabase/functions/supplier-ranking/ranking.ts); this file asks for it, remembers which
// factor the screen is sorted by, and words the four values. It never sorts suppliers itself.
import { useEffect, useMemo, useRef } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';
import { symbol, type Currency } from './currency';
import { FACTORS, isFactor, type Factor, type RankedMaterial, type SupplierRecord } from '../../supabase/functions/supplier-ranking/ranking.ts';

export { FACTORS };
export type { Factor, RankedMaterial, SupplierRecord };

export const UNKNOWN = 'Unknown';
/** Column headings. */
export const FACTOR_HEADING: Record<Factor, string> = { price: 'Unit price', lead_time: 'Lead time', region: 'Ships from', purity: 'Purity' };
/** Names used for the preference and in sentences. */
export const FACTOR_NAME: Record<Factor, string> = { price: 'Price', lead_time: 'Delivery time', region: 'Region', purity: 'Purity' };

export const unitPriceText = (r: SupplierRecord): string => {
  if (r.unit_price == null || !r.price_basis) return UNKNOWN;
  const digits = r.unit_price >= 1 ? 2 : r.unit_price >= 0.01 ? 3 : 4;
  return `${symbol(r.unit_currency)}${r.unit_price.toFixed(digits)}/${r.price_basis}`;
};
export const leadTimeText = (r: SupplierRecord): string =>
  r.lead_time_days == null ? UNKNOWN : `${r.lead_time_days} day${r.lead_time_days === 1 ? '' : 's'}`;
export const regionText = (r: SupplierRecord): string => r.ship_region ?? UNKNOWN;
export const purityText = (r: SupplierRecord): string => r.purity_grade ?? UNKNOWN;

/** A material's suppliers in the server's order for one factor. Every supplier is returned. */
export function inOrder(m: RankedMaterial, factor: Factor): SupplierRecord[] {
  const byId = new Map(m.suppliers.map(s => [s.id, s]));
  const listed = (m.order[factor] ?? []).map(id => byId.get(id)).filter((s): s is SupplierRecord => !!s);
  return listed.length === m.suppliers.length ? listed : m.suppliers;
}

export interface RankingRequestMaterial { ref: string; keys: string[] }
interface RankingResponse { preference: Factor; currency: Currency; materials: RankedMaterial[] }

const KEY = 'supplier-ranking';
const SORT_PARAM = 'rank';

/**
 * Ranked suppliers for a set of materials, in the selected currency. `catalog` is only watched so the
 * ranking is asked for again when the catalogue changes.
 */
export function useSupplierRanking(materials: RankingRequestMaterial[], currency: Currency, preferredRegions: string[], catalog: unknown) {
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const wanted = useMemo(() => {
    const byRef = new Map<string, string[]>();
    materials.forEach(m => { if (m.keys.length) byRef.set(m.ref, [...m.keys].sort()); });
    return [...byRef].sort(([a], [b]) => a.localeCompare(b)).map(([ref, keys]) => ({ ref, keys }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(materials)]);

  const query = useQuery({
    queryKey: [KEY, wanted, currency, preferredRegions],
    enabled: wanted.length > 0,
    queryFn: async (): Promise<RankingResponse> => {
      const { data, error } = await supabase.functions.invoke('supplier-ranking', {
        body: { action: 'rank', materials: wanted, currency, preferred_regions: preferredRegions },
      });
      if (error || !Array.isArray(data?.materials)) throw new Error(error?.message ?? 'The supplier ranking did not come back.');
      return data as RankingResponse;
    },
  });

  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    client.invalidateQueries({ queryKey: [KEY] });
  }, [catalog, client]);

  const save = useMutation({
    mutationFn: async (factor: Factor) => {
      const { data, error } = await supabase.functions.invoke('supplier-ranking', { body: { action: 'set_preference', factor } });
      if (error || data?.preference !== factor) throw new Error(error?.message ?? 'The preference was not saved.');
      return factor;
    },
    onSuccess: (factor) => {
      client.setQueriesData<RankingResponse>({ queryKey: [KEY] }, old => (old ? { ...old, preference: factor } : old));
      // The screen follows the new default straight away.
      setParams(prev => { const next = new URLSearchParams(prev); next.delete(SORT_PARAM); return next; }, { replace: true });
      toast.success(`Suppliers are now ranked by ${FACTOR_NAME[factor].toLowerCase()} by default.`);
    },
    onError: () => toast.error('Your default ranking could not be saved. Try again.'),
  });

  const chosen = params.get(SORT_PARAM);
  const preference = query.data?.preference;
  const factor: Factor = isFactor(chosen) ? chosen : preference ?? 'price';
  const byRef = useMemo(() => new Map((query.data?.materials ?? []).map(m => [m.ref, m])), [query.data]);

  return {
    byRef, factor, preference,
    status: wanted.length === 0 ? 'empty' as const : query.isError ? 'error' as const : query.data ? 'ready' as const : 'loading' as const,
    sortBy: (f: Factor) => setParams(prev => { const next = new URLSearchParams(prev); next.set(SORT_PARAM, f); return next; }, { replace: true }),
    savePreference: (f: Factor) => save.mutate(f),
    saving: save.isPending,
  };
}

/**
 * Catalogue offers of one material put in the server's order, each with its ranked record. Until the
 * ranking has arrived the offers keep the order they came in; an offer is never dropped.
 */
export function withRanking<T extends { id: string }>(offers: T[], m: RankedMaterial | undefined, factor: Factor): Array<{ offer: T; record?: SupplierRecord }> {
  if (!m) return offers.map(offer => ({ offer }));
  const byId = new Map(offers.map(o => [o.id, o]));
  const ranked = inOrder(m, factor).filter(r => byId.has(r.id)).map(record => ({ offer: byId.get(record.id)!, record }));
  const seen = new Set(ranked.map(x => x.offer.id));
  return [...ranked, ...offers.filter(o => !seen.has(o.id)).map(offer => ({ offer }))];
}
