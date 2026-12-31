// Supplier ranking rules (CHE-21). Pure: no network or database access, so the rules are unit-tested
// (src/test/supplierRanking.test.ts) and index.ts only loads the rows and returns the result.
//
// DECISION: strict priority ordering on the dominant factor, not a weighted composite, because the
// issue asks for a factor that dominates the default ranking. The chosen factor alone decides the
// order; the other factors are consulted only to break exact ties, in the fixed order of FACTORS.
import { convertCurrency, isCurrency, type Currency } from "../_shared/currency.ts";

export const FACTORS = ["price", "lead_time", "region", "purity"] as const;
export type Factor = typeof FACTORS[number];
export const DEFAULT_FACTOR: Factor = "price";
export const isFactor = (v: unknown): v is Factor => typeof v === "string" && (FACTORS as readonly string[]).includes(v);

/** A catalogue row as stored: nothing derived, nothing filled in. */
export interface CatalogueOffer {
  id: string; material_key: string; supplier: string; country: string | null;
  product_name: string; product_url: string; pack_size: string | null;
  price: number | null; currency: string | null; grade: string | null; lead_time_days: number | null;
}

/** The normalised record every ranking and every row is built from. A missing value is null, never 0. */
export interface SupplierRecord {
  id: string; material_key: string; supplier: string; product_name: string; product_url: string;
  /** Price of one unit of `price_basis`, in `unit_currency`. */
  unit_price: number | null;
  unit_currency: Currency;
  /** "g" when the pack is sold by mass; "mL" when it is sold by volume (no density is stored, so it cannot be turned into mass). */
  price_basis: "g" | "mL" | null;
  /** The pack as the supplier lists it, in its original currency. */
  pack_price: number | null; pack_currency: string | null; pack_size: string | null;
  lead_time_days: number | null;
  ship_region: string | null;
  /** The stated percentage when the grade gives one (">98%" → 98). */
  purity_percent: number | null;
  /** The grade exactly as listed ("ACS", ">98%"). */
  purity_grade: string | null;
}

const text = (v: string | null | undefined) => { const t = (v ?? "").trim(); return t && t !== "—" && t !== "-" ? t : null; };

const MASS: Record<string, number> = { mg: 0.001, g: 1, kg: 1000 };
const VOLUME: Record<string, number> = { "µl": 0.001, ul: 0.001, ml: 1, l: 1000 };

/** "500 g" → 500 g, "1 L" → 1000 mL. Packs without a stated quantity ("Cylinder") give null. */
export function packQuantity(pack: string | null | undefined): { quantity: number; basis: "g" | "mL" } | null {
  const m = (pack ?? "").trim().match(/^(\d+(?:\.\d+)?)\s*([a-zµ]+)$/i);
  if (!m) return null;
  const n = Number(m[1]), unit = m[2].toLowerCase();
  if (!(n > 0)) return null;
  if (unit in MASS) return { quantity: n * MASS[unit], basis: "g" };
  if (unit in VOLUME) return { quantity: n * VOLUME[unit], basis: "mL" };
  return null;
}

export function normalise(o: CatalogueOffer, currency: Currency): SupplierRecord {
  const pack = packQuantity(o.pack_size);
  // A price of 0 is not a price: it is treated as missing, like null.
  const priced = o.price != null && o.price > 0 && o.currency != null && isCurrency(o.currency) && pack != null;
  const grade = text(o.grade);
  const pct = grade?.match(/(\d+(?:\.\d+)?)\s*%/);
  const lead = o.lead_time_days;
  return {
    id: o.id, material_key: o.material_key, supplier: o.supplier, product_name: o.product_name, product_url: o.product_url,
    // The pack price is converted once, from its original currency, by the shared helper; then divided by the pack quantity.
    unit_price: priced ? convertCurrency(o.price!, o.currency as Currency, currency) / pack!.quantity : null,
    unit_currency: currency,
    price_basis: priced ? pack!.basis : null,
    pack_price: o.price != null && o.price > 0 ? o.price : null, pack_currency: text(o.currency), pack_size: text(o.pack_size),
    lead_time_days: typeof lead === "number" && Number.isFinite(lead) && lead >= 0 ? lead : null,
    ship_region: text(o.country),
    purity_percent: pct ? Number(pct[1]) : null,
    purity_grade: grade,
  };
}

const EU = new Set(["eu", "austria", "belgium", "bulgaria", "croatia", "cyprus", "czechia", "czech republic", "denmark", "estonia", "finland",
  "france", "germany", "greece", "hungary", "ireland", "italy", "latvia", "lithuania", "luxembourg", "malta", "netherlands", "poland",
  "portugal", "romania", "slovakia", "slovenia", "spain", "sweden"]);
const SAME: Record<string, string> = { us: "usa", "united states": "usa", "united kingdom": "uk", "great britain": "uk" };
const place = (s: string) => { const t = s.trim().toLowerCase(); return SAME[t] ?? t; };

/**
 * Position of a supplier's region in the caller's preferred regions (0 = most preferred). A supplier listed
 * under several countries ("Germany/USA") takes its best one. Regions outside the list all share the next position.
 */
export function regionPosition(region: string, preferred: string[]): number {
  const countries = region.split(/[\/,]/).map(place).filter(Boolean);
  const at = preferred.map(place).findIndex(p => countries.some(c => c === p || (p === "eu" && EU.has(c))));
  return at === -1 ? preferred.length : at;
}

const missing = (r: SupplierRecord, f: Factor) =>
  f === "price" ? r.unit_price == null : f === "lead_time" ? r.lead_time_days == null : f === "region" ? r.ship_region == null : r.purity_grade == null;

/** Best first on one factor; 0 when the factor cannot tell the two apart. Only called when neither value is missing. */
function compareKnown(a: SupplierRecord, b: SupplierRecord, f: Factor, preferred: string[]): number {
  switch (f) {
    case "price":
      // Per-gram and per-millilitre prices cannot be compared with each other: per-gram prices are listed first.
      if (a.price_basis !== b.price_basis) return a.price_basis === "g" ? -1 : 1;
      return a.unit_price! - b.unit_price!;
    case "lead_time": return a.lead_time_days! - b.lead_time_days!;
    case "region":
      return regionPosition(a.ship_region!, preferred) - regionPosition(b.ship_region!, preferred) || a.ship_region!.localeCompare(b.ship_region!);
    default:
      // A stated percentage ranks above a grade name with no percentage; grade names are not ranked against each other.
      if (a.purity_percent != null && b.purity_percent != null) return b.purity_percent - a.purity_percent;
      return (a.purity_percent == null ? 1 : 0) - (b.purity_percent == null ? 1 : 0);
  }
}

/** A supplier missing the factor sorts after every supplier that has it, and is never removed. */
function compare(a: SupplierRecord, b: SupplierRecord, f: Factor, preferred: string[]): number {
  const ma = missing(a, f), mb = missing(b, f);
  if (ma || mb) return Number(ma) - Number(mb);
  return compareKnown(a, b, f, preferred);
}

/** Every record, best first on `factor`. Same length as the input, always. */
export function rank(records: SupplierRecord[], factor: Factor, preferred: string[] = []): SupplierRecord[] {
  const chain: Factor[] = [factor, ...FACTORS.filter(f => f !== factor)];
  return [...records].sort((a, b) => {
    for (const f of chain) { const c = compare(a, b, f, preferred); if (c) return c; }
    return a.supplier.localeCompare(b.supplier) || a.id.localeCompare(b.id);
  });
}

export interface RankedMaterial {
  ref: string;
  suppliers: SupplierRecord[];
  /** Supplier record ids, best first, for each factor, so a re-sort needs no second request. */
  order: Record<Factor, string[]>;
}

export function rankMaterial(ref: string, offers: CatalogueOffer[], currency: Currency, preferred: string[] = []): RankedMaterial {
  const suppliers = offers.map(o => normalise(o, currency));
  const order = Object.fromEntries(FACTORS.map(f => [f, rank(suppliers, f, preferred).map(r => r.id)])) as Record<Factor, string[]>;
  return { ref, suppliers, order };
}
