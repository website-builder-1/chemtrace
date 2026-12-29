// Literature ingestion + hybrid retrieval (keyword + vector, RRF) over open sources.
import { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { embed } from "./aiRouter.ts";
import { rankChunks, topicTerms } from "./researchText.ts";

interface Doc { source: string; external_id: string; doi?: string; title: string; abstract?: string; year?: number; journal?: string; url?: string }

async function europePmc(q: string): Promise<Doc[]> {
  try {
    const r = await fetch(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(q)}&format=json&resultType=core&pageSize=8`);
    if (!r.ok) return [];
    const j = await r.json();
    // deno-lint-ignore no-explicit-any
    return (j?.resultList?.result ?? []).filter((x: any) => x.title).map((x: any) => ({
      source: "europepmc", external_id: String(x.id), doi: x.doi, title: x.title,
      abstract: (x.abstractText ?? "").replace(/<[^>]+>/g, ""), year: Number(x.pubYear) || undefined,
      journal: x.journalInfo?.journal?.title, url: x.doi ? `https://doi.org/${x.doi}` : `https://europepmc.org/article/${x.source}/${x.id}`,
    }));
  } catch { return []; }
}

function openAlexAbstract(inv?: Record<string, number[]>): string {
  if (!inv) return "";
  const words: string[] = [];
  for (const [w, pos] of Object.entries(inv)) for (const p of pos) words[p] = w;
  return words.join(" ");
}

async function openAlex(q: string): Promise<Doc[]> {
  try {
    const r = await fetch(`https://api.openalex.org/works?search=${encodeURIComponent(q)}&per-page=8&mailto=admin@chemtraceit.com`);
    if (!r.ok) return [];
    const j = await r.json();
    // deno-lint-ignore no-explicit-any
    return (j?.results ?? []).filter((x: any) => x.title).map((x: any) => ({
      source: "openalex", external_id: String(x.id).split("/").pop()!, doi: x.doi?.replace("https://doi.org/", ""),
      title: x.title, abstract: openAlexAbstract(x.abstract_inverted_index), year: x.publication_year,
      journal: x.primary_location?.source?.display_name, url: x.doi ?? x.id,
    }));
  } catch { return []; }
}

function chunk(text: string, size = 900): string[] {
  const sents = text.split(/(?<=[.!?])\s+/);
  const out: string[] = []; let cur = "";
  for (const s of sents) { if ((cur + " " + s).length > size && cur) { out.push(cur.trim()); cur = s; } else cur += " " + s; }
  if (cur.trim()) out.push(cur.trim());
  return out.slice(0, 6);
}

export async function ingest(admin: SupabaseClient, q: string, entities: string[] = []) {
  const [a, b] = await Promise.all([europePmc(q), openAlex(q)]);
  const seen = new Set<string>();
  const docs = [...a, ...b].filter((d) => {
    const k = (d.doi ?? d.title).toLowerCase();
    if (seen.has(k)) return false; seen.add(k); return true;
  });
  let chunksAdded = 0;
  let embedOk = true; // stop asking a provider that has just refused
  for (const d of docs) {
    const { data: row } = await admin.from("literature_docs")
      .upsert({ ...d, entities }, { onConflict: "source,external_id" }).select("id").single();
    if (!row) continue;
    const { count } = await admin.from("literature_chunks").select("id", { count: "exact", head: true }).eq("doc_id", row.id);
    if (count) continue;
    const pieces = chunk(`${d.title}. ${d.abstract ?? ""}`);
    const emb = embedOk ? await embed(pieces) : null;
    if (!emb) embedOk = false;
    await admin.from("literature_chunks").upsert(pieces.map((c, i) => ({
      doc_id: row.id, chunk_index: i, content: c,
      embedding: emb ? JSON.stringify(emb.vectors[i]) : null, embed_model: emb?.model ?? null,
    })), { onConflict: "doc_id,chunk_index" });
    chunksAdded += pieces.length;
  }
  return { docs: docs.length, chunksAdded };
}

export interface Evidence { n: number; title: string; year?: number; journal?: string; url?: string; doi?: string; source: string; excerpt: string; score: number }

export interface SearchResult { evidence: Evidence[]; /** false when meaning-based (embedding) search was unavailable and only keywords were used */ semantic: boolean }

/**
 * Hybrid retrieval that still works on keywords alone. A whole question is never used as one all-words-required
 * keyword query (that matches almost nothing): chunks are fetched per entity and per topic word, then ordered by
 * how much of the question they cover. Database errors are thrown, not hidden as "no results".
 */
export async function searchDetailed(admin: SupabaseClient, q: { question: string; entities?: string[]; terms?: string[]; k?: number; ingestFirst?: boolean }): Promise<SearchResult> {
  const entities = (q.entities ?? []).map((e) => e.trim()).filter(Boolean);
  const terms = q.terms ?? topicTerms(q.question, entities);
  const k = q.k ?? 8;
  const key = `lit2:${entities.join("+").toLowerCase()}|${terms.join("+")}|${k}`;
  const { data: cached } = await admin.from("search_cache").select("payload, created_at").eq("cache_key", key).maybeSingle();
  if (cached && Date.now() - new Date(cached.created_at).getTime() < 7 * 86400_000) return cached.payload as SearchResult;

  // External sources get a short keyword query, not the whole sentence.
  if (q.ingestFirst !== false) await ingest(admin, [...entities, ...terms.slice(0, entities.length ? 2 : 4)].join(" ") || q.question, entities);
  const e = await embed([q.question]);
  const embedding = e ? JSON.stringify(e.vectors[0]) : null;
  const phrase = (x: string) => `"${x.replace(/"/g, " ")}"`;
  const queries = entities.length
    ? entities.flatMap((ent) => [phrase(ent), ...terms.slice(0, 3).map((t) => `${phrase(ent)} ${t}`)])
    : [terms.join(" "), terms.join(" or ")].filter(Boolean);
  if (!queries.length) queries.push(q.question);

  const results = await Promise.all(queries.map((query_text, i) =>
    admin.rpc("hybrid_search_chunks", { query_text, query_embedding: i === 0 ? embedding : null, match_count: 40 })));
  const failed = results.find((r) => r.error);
  if (failed && results.every((r) => r.error)) throw new Error(`literature search failed: ${failed.error!.message}`);
  // deno-lint-ignore no-explicit-any
  const rows: any[] = [];
  const seenChunk = new Set<string>();
  // Topic-specific matches first, so they win ties.
  for (const r of [...results.slice(1), results[0]]) for (const row of (r.data ?? [])) { if (!seenChunk.has(row.chunk_id)) { seenChunk.add(row.chunk_id); rows.push(row); } }
  const ranked = rankChunks(rows, entities, terms);

  const docIds = [...new Set(ranked.map((r) => r.doc_id))];
  const { data: docs } = docIds.length ? await admin.from("literature_docs").select("*").in("id", docIds) : { data: [] };
  // deno-lint-ignore no-explicit-any
  const byId = new Map((docs ?? []).map((d: any) => [d.id, d]));
  const seenDoc = new Set<string>();
  const out: Evidence[] = [];
  for (const r of ranked) {
    if (out.length >= k) break;
    if (seenDoc.has(r.doc_id)) continue; seenDoc.add(r.doc_id);
    // deno-lint-ignore no-explicit-any
    const d: any = byId.get(r.doc_id); if (!d) continue;
    out.push({ n: out.length + 1, title: d.title, year: d.year, journal: d.journal, url: d.url, doi: d.doi, source: d.source, excerpt: r.content.slice(0, 600), score: r.score });
  }
  const result: SearchResult = { evidence: out, semantic: !!e };
  if (out.length) await admin.from("search_cache").upsert({ cache_key: key, payload: result, created_at: new Date().toISOString() });
  return result;
}

export async function search(admin: SupabaseClient, q: string, opts: { ingestFirst?: boolean; entities?: string[]; k?: number } = {}): Promise<Evidence[]> {
  return (await searchDetailed(admin, { question: q, entities: opts.entities, k: opts.k, ingestFirst: opts.ingestFirst })).evidence;
}
