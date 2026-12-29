// Public "request access" form: stores the request for admins and tells the project's owner.
// It never creates an account, and nothing is emailed to the person asking.
import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";
import { notifyOwner } from "npm:@lovable.dev/email-js@0.12.0";
import { LIMITS } from "./rules.ts";

const Body = z.object({
  name: z.string().trim().min(1).max(LIMITS.name),
  email: z.string().trim().email().max(LIMITS.email),
  company: z.string().trim().min(1).max(LIMITS.company),
  purpose: z.string().trim().min(1).max(LIMITS.purpose),
  website: z.string().max(200).optional(), // hidden field a person leaves empty
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  let raw: unknown;
  try { raw = await req.json(); } catch { return json({ error: "Invalid request." }, 400); }
  const parsed = Body.safeParse(raw);
  if (!parsed.success) return json({ error: "Please check the form.", fields: parsed.error.flatten().fieldErrors }, 400);
  const { name, email, company, purpose, website } = parsed.data;

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const id = crypto.randomUUID();
  const { error } = await admin.from("access_requests").insert({ id, name, email, company, purpose });
  if (error) {
    console.error("access request not stored:", error.message);
    return json({ error: "We could not save your request. Please try again." }, 500);
  }
  if (website) return json({ ok: true }); // a bot or a check: stored, not emailed

  // Emails the project's owner on every run, in the preview too.
  const result = await notifyOwner(
    {
      subject: "New Chemtraceit access request",
      text: `Name: ${name}\nWork email: ${email}\nCompany: ${company}\n\nWhat they want to use it for:\n${purpose}\n\nOpen the Requests tab of the admin panel to mark it handled.`,
      replyTo: email,
    },
    { apiKey: Deno.env.get("LOVABLE_API_KEY"), idempotencyKey: `access-request-${id}` },
  );
  console.log("owner notification", JSON.stringify(result));
  return json({ ok: true });
});
