// Tolerant JSON reader for model replies (no runtime dependencies, so it is unit-tested).
// deno-lint-ignore no-explicit-any
export function extractJson(raw: string): any {
  const cleaned = raw.trim().replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  try { return JSON.parse(cleaned); } catch { /* */ }
  const s = cleaned.indexOf("{"), e = cleaned.lastIndexOf("}");
  if (s >= 0 && e > s) { try { return JSON.parse(cleaned.slice(s, e + 1)); } catch { /* */ } }
  return null;
}
