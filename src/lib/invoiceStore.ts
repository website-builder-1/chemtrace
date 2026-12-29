import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import type { InvoiceDraft, InvoiceRecord, InvoiceRepo } from './invoice';

const COLS = 'id, invoice_number, created_at, request_key, content_hash, molecule_name, route_name, location, batch_size_mg, currency, lines, totals';

async function userId(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const id = data.session?.user.id;
  if (!id) throw new Error('Sign in to save an invoice.');
  return id;
}

const asRecord = (row: unknown) => (row ?? null) as InvoiceRecord | null;

/** Saved invoices of the signed-in user. Records are never edited or deleted. */
export const invoiceRepo: InvoiceRepo = {
  async findExact(requestKey, contentHash) {
    const { data, error } = await supabase.from('invoices').select(COLS)
      .eq('user_id', await userId()).eq('request_key', requestKey).eq('content_hash', contentHash).maybeSingle();
    if (error) throw error;
    return asRecord(data);
  },
  async findLatest(requestKey) {
    const { data, error } = await supabase.from('invoices').select(COLS)
      .eq('user_id', await userId()).eq('request_key', requestKey).order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (error) throw error;
    return asRecord(data);
  },
  async insert(draft: InvoiceDraft) {
    // The database issues invoice_number and created_at; the value sent here is replaced.
    const { data, error } = await supabase.from('invoices').insert({
      ...draft, user_id: await userId(), invoice_number: 'pending',
      lines: draft.lines as unknown as Json, totals: draft.totals as unknown as Json,
    }).select(COLS).single();
    if (error) {
      // Saved a moment ago from another tab: use that record instead of a second one.
      const existing = error.code === '23505' ? await this.findExact(draft.request_key, draft.content_hash) : null;
      if (existing) return existing;
      throw error;
    }
    return data as unknown as InvoiceRecord;
  },
};
