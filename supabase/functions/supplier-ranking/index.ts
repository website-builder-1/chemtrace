// Ranks the catalogue suppliers of each requested material and keeps each user's default ranking factor.
// The rules are in ranking.ts; this file only checks the caller, loads the rows and stores the preference.
// The procurement screens call it today; a public API can call the same function later.
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "npm:@supabase/supabase-js@2";
import { z } from "npm:zod@3";
import { platformUserId } from "../_shared/access.ts";
import { isCurrency } from "../_shared/currency.ts";
import { DEFAULT_FACTOR, FACTORS, isFactor, rankMaterial, type CatalogueOffer } from "./ranking.ts";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const Body = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("rank"),
    materials: z.array(z.object({ ref: z.string().min(1).max(200), keys: z.array(z.string().min(1).max(200)).max(20) })).max(200),
    currency: z.string().refine(isCurrency, "currency must be GBP, USD or EUR"),
    preferred_regions: z.array(z.string().min(1).max(60)).max(20).default([]),
  }),
  z.object({ action: z.literal("set_preference"), factor: z.enum(FACTORS) }),
]);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const userId = await platformUserId(admin, req);
  if (!userId) return json({ error: "Sign in with a client, moderator or admin account." }, 401);
  let raw: unknown;
  try { raw = await req.json(); } catch { return json({ error: "Body must be JSON." }, 400); }
  const parsed = Body.safeParse(raw);
  if (!parsed.success) return json({ error: parsed.error.flatten() }, 400);
  const body = parsed.data;

  if (body.action === "set_preference") {
    const { data, error } = await admin.from("profiles").update({ supplier_ranking: body.factor }).eq("id", userId).select("id");
    if (error) return json({ error: error.message }, 500);
    if (!data?.length) return json({ error: "No profile to save the preference on." }, 404);
    return json({ preference: body.factor });
  }

  const { data: profile } = await admin.from("profiles").select("supplier_ranking").eq("id", userId).maybeSingle();
  const preference = isFactor(profile?.supplier_ranking) ? profile.supplier_ranking : DEFAULT_FACTOR;

  const keys = [...new Set(body.materials.flatMap(m => m.keys))];
  let offers: CatalogueOffer[] = [];
  if (keys.length) {
    const { data, error } = await admin.from("supplier_products")
      .select("id, material_key, product_name, product_url, pack_size, price, currency, grade, lead_time_days, suppliers(name, country)")
      .in("material_key", keys).order("id");
    if (error) return json({ error: error.message }, 500);
    // deno-lint-ignore no-explicit-any
    offers = (data ?? []).map((r: any) => ({
      id: r.id, material_key: r.material_key, supplier: r.suppliers?.name ?? "", country: r.suppliers?.country ?? null,
      product_name: r.product_name, product_url: r.product_url, pack_size: r.pack_size,
      price: r.price == null ? null : Number(r.price), currency: r.currency, grade: r.grade, lead_time_days: r.lead_time_days,
    }));
  }
  return json({
    preference, currency: body.currency,
    materials: body.materials.map(m => rankMaterial(m.ref, offers.filter(o => m.keys.includes(o.material_key)), body.currency, body.preferred_regions)),
  });
});
