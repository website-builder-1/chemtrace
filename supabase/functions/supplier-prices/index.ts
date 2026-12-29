// Reads supplier product pages for a published price and updates supplier_products.
// Called daily by a scheduler, or on demand by an admin/moderator ("Refresh prices").
// Rules that keep the labels honest:
//  - A price is stored as an automatic ("auto") price only when the supplier's page for that one product returned it.
//  - For an auto price, updated_at is the last time the supplier's page confirmed it; a blocked or failed check
//    leaves price, price_source and updated_at untouched, so the app shows "last checked <date>", never "live".
//  - Staff-set prices (manual_override) are never overwritten; the price seen is only recorded in auto_price.
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "npm:@supabase/supabase-js@2";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const PRICE_FOUND = "price found"; // the app reads this exact text to decide whether a price may be called live
const CURRENCIES = ["GBP", "USD", "EUR"];

async function isStaff(req: Request): Promise<boolean> {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return false;
  const { data } = await admin.auth.getUser(token).catch(() => ({ data: null }));
  const uid = data?.user?.id; if (!uid) return false;
  const { data: r } = await admin.from("user_roles").select("role").eq("user_id", uid).in("role", ["admin", "moderator"]);
  return (r ?? []).length > 0;
}

type Hit = { price: number; currency: string };
/** The price of the single product a page describes. Search and listing pages are refused: their first price can belong to another product. */
function extractPrice(html: string): Hit | "several" | null {
  const products: any[] = [];
  const collect = (o: any) => {
    if (!o || typeof o !== "object") return;
    const t = o["@type"];
    if (t === "Product" || (Array.isArray(t) && t.includes("Product"))) { products.push(o); return; }
    Object.values(o).forEach(collect);
  };
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { collect(JSON.parse(m[1])); } catch { /* not valid JSON */ }
  }
  if (products.length > 1) return "several";
  if (products.length === 1) {
    const offers = [products[0].offers].flat().filter(Boolean);
    if (offers.length > 1) return "several"; // several pack sizes: cannot tell which one the catalogue row is
    const o = offers[0];
    const price = Number(o?.price ?? o?.lowPrice);
    if (price > 0 && CURRENCIES.includes(o?.priceCurrency)) return { price, currency: o.priceCurrency };
  }
  return null;
}

type Outcome = "updated" | "confirmed" | "staff_price_kept" | "blocked" | "not_found" | "no_price" | "unreachable";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const staff = await isStaff(req);
  if (!staff) {
    // Scheduler path: at most one run every 6 hours.
    const { data } = await admin.from("supplier_products").select("price_checked_at").order("price_checked_at", { ascending: false, nullsFirst: false }).limit(1);
    const last = data?.[0]?.price_checked_at ? new Date(data[0].price_checked_at).getTime() : 0;
    if (Date.now() - last < 6 * 3600_000) return json({ skipped: "checked recently" });
  }
  const { data: rows, error } = await admin.from("supplier_products")
    .select("id, material_key, supplier_id, product_url, price, currency, manual_override, suppliers(name)");
  if (error) return json({ error: error.message }, 500);
  const now = new Date().toISOString();
  const check = async (r: any) => {
    let outcome: Outcome, status: string, hit: Hit | null = null;
    try {
      const res = await fetch(r.product_url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; ChemtraceitPriceCheck/1.0; +https://chemtraceit.com)", Accept: "text/html" }, signal: AbortSignal.timeout(8000) });
      if (res.status === 404 || res.status === 410) { outcome = "not_found"; status = `page not found (${res.status}) — the link needs updating`; }
      else if (!res.ok) { outcome = "blocked"; status = `blocked by supplier (${res.status})`; }
      else {
        const found = extractPrice(await res.text());
        if (found === "several") { outcome = "no_price"; status = "page lists several products or pack sizes — needs a link to one product"; }
        else if (!found) { outcome = "no_price"; status = "page loaded, no price published"; }
        else { hit = found; outcome = "confirmed"; status = PRICE_FOUND; }
      }
    } catch { outcome = "unreachable"; status = "no response from supplier site"; }
    const patch: Record<string, unknown> = { price_checked_at: now, auto_status: status, auto_price: hit?.price ?? null };
    if (hit && r.manual_override) { outcome = "staff_price_kept"; }
    else if (hit) {
      if (hit.price !== Number(r.price) || hit.currency !== r.currency) outcome = "updated";
      Object.assign(patch, { price: hit.price, currency: hit.currency, price_source: "auto", updated_by: null, updated_at: now, price_note: "Price read from supplier page" });
    }
    const { error: e } = await admin.from("supplier_products").update(patch).eq("id", r.id);
    if (e) { outcome = "unreachable"; status = `could not save: ${e.message}`; }
    return { id: r.id, material: r.material_key, supplier: r.suppliers?.name ?? r.supplier_id, outcome, status, price: hit?.price ?? null, currency: hit?.currency ?? null };
  };
  // A few requests at a time: asking one supplier for dozens of pages at once gets every request dropped.
  const queue = [...(rows ?? [])];
  const results: Awaited<ReturnType<typeof check>>[] = [];
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let r = queue.shift(); r; r = queue.shift()) results.push(await check(r));
  }));
  const count = (...o: Outcome[]) => results.filter(x => o.includes(x.outcome)).length;
  const summary = {
    checked: results.length, succeeded: count("updated", "confirmed", "staff_price_kept"), updated: count("updated"),
    blocked: count("blocked"), not_found: count("not_found"), no_price: count("no_price"), unreachable: count("unreachable"),
  };
  return json(staff ? { ...summary, checked_at: now, results } : summary);
});
