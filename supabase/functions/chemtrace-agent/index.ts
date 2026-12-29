import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { adminClient } from "../_shared/aiRouter.ts";
import { hasPlatformAccess } from "../_shared/access.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// Groq first (fast), Hugging Face as backup. Both speak the same streaming format.
const PROVIDERS = [
  { url: "https://api.groq.com/openai/v1/chat/completions", key: "GROQ_API_KEY", model: "openai/gpt-oss-120b", commentary: { reasoning_effort: "low" } },
  { url: "https://router.huggingface.co/v1/chat/completions", key: "HUGGINGFACE_API_TOKEN", model: "meta-llama/Llama-3.3-70B-Instruct:fastest", commentary: {} },
];

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (!(await hasPlatformAccess(adminClient(), req))) {
    return new Response(JSON.stringify({ error: "Please sign in to use Chemtraceit." }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  try {
    const { messages, context, type } = await req.json();

    const systemPrompt = type === 'protocol'
      ? `You are an expert synthetic chemist writing detailed laboratory synthesis protocols. You provide precise quantities, temperatures, reaction times, safety precautions, and QC checkpoints. Use scientific notation and proper chemical nomenclature. Context: ${context}`
      : `You are Chemtraceit's Chemistry AI, commenting on one synthesis route. Never mention which underlying model or provider you run on.

ROUTE DATA is what the user sees on the route panel. It is the only source for this route's reagents, catalysts, solvents, temperatures, pressures, times, yields, atom economy, PMI, E-factor, suppliers and prices.

Rules:
1. Take every such value from ROUTE DATA exactly as written and end that sentence with the id of the line it came from, for example [S1], [M] or [P3]. Never give one of these values from memory, and never describe the textbook or another published version of this process as if it were this route.
2. If ROUTE DATA has no value for something (a reaction time, a step yield, a price), say it is not in the route data. Do not estimate it.
3. Prices come only from the [P] lines, with the supplier, pack size and whether the price is an estimate. Do not work out or quote any other price.
4. If you name a substance that is not in ROUTE DATA, say in the same sentence that it is not part of this route.
5. Mechanism, safety and other general chemistry may come from your own knowledge. Put it in separate sentences with no id; the app marks those as unverified. Do not describe a substance's hazard or strength as mild, benign or safe.
6. Write plain prose or short bullet points. No tables. Write temperatures as "80 °C" and never put plain numbers or prices in LaTeX.
7. Keep the answer under 400 words and always finish on a complete sentence.

ROUTE DATA
${context}`;

    let lastStatus = 500;
    for (const p of PROVIDERS) {
      const token = Deno.env.get(p.key);
      if (!token) continue;
      const response = await fetch(p.url, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: p.model,
          messages: [{ role: "system", content: systemPrompt }, ...messages],
          stream: true,
          // Commentary gets room to finish: the model's hidden reasoning is charged against this limit too.
          max_tokens: type === 'protocol' ? 2048 : 4096,
          ...(type === 'protocol' ? {} : { temperature: 0.2, ...p.commentary }),
        }),
      });
      if (response.ok) {
        return new Response(response.body, { headers: { ...corsHeaders, "Content-Type": "text/event-stream" } });
      }
      lastStatus = response.status;
      console.error("provider failed", p.url, response.status, (await response.text()).slice(0, 300));
    }
    return new Response(JSON.stringify({ error: lastStatus === 429 ? "The assistant is busy right now — please try again in a minute." : "The assistant is temporarily unavailable — please try again shortly." }), {
      status: lastStatus === 429 ? 429 : 503,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("chemtrace-agent error:", e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : "Unknown error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
