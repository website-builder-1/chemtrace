import { Button } from '@/components/ui/button';
import logo from '@/assets/logo.png';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BrandLogo } from '@/components/site/BrandLogo';
import jsPDF from 'jspdf';
import type { PipelineResults } from '@/types/chemtrace';
import { downloadReagentsCSV } from '@/lib/exportUtils';
import { generateInvoiceData, routeReagents, invoiceDraft, openInvoice, formatUses, OVERBUY_NOTE, type InvoiceLine, type InvoiceRecord } from '@/lib/invoice';
import { invoiceRepo } from '@/lib/invoiceStore';
import { formatCurrency, symbol, isCurrency, type Currency } from '@/lib/currency';
import { useSupplierCatalog, procurementRows } from '@/lib/stepMaterials';
import SectionLabel from './SectionLabel';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
/** Other ways the route wrote this substance, when they differ from the line's name. */
const aliases = (item: InvoiceLine) => (item.listedAs ?? []).filter(n => n.toLowerCase() !== item.reagent.toLowerCase());

/** Everything the invoice shows comes from the saved record, so reopening it shows the same document. */
function invoiceText(saved: InvoiceRecord) {
  const currency: Currency = isCurrency(saved.currency) ? saved.currency : 'GBP';
  const { batch, subtotal, tax, grandTotal, pricedCount, unpricedCount } = saved.totals;
  const money = (amount: number | null) => amount == null ? 'Quote required' : formatCurrency(amount, currency, currency);
  // Never show £0.00 when items are unpriced: show "Quote required" or "£X + quotes".
  const totalLabel = (amount: number | null) => {
    if (pricedCount === 0) return 'Quote required';
    const v = money(amount);
    return unpricedCount > 0 ? `${v} + quotes` : v;
  };
  const pct = tax.rate == null ? '' : `${+(tax.rate * 100).toFixed(1)}%`;
  return {
    currency, money, tax,
    note: pricedCount === 0
      ? 'Pricing on request: none of these reagents are in our supplier catalogue yet. Request quotes from suppliers for a total.'
      : unpricedCount > 0
        ? `Partial estimate: ${unpricedCount} of ${saved.lines.length} items need supplier quotes and are not included in the purchase total.`
        : null,
    // Two different amounts, always shown and labelled separately.
    batchLine: `Batch requirement: ${batch.sizeMg} mg of ${saved.molecule_name}`,
    batchCostLine: `Estimated material cost for this batch: ${money(batch.materialCost)} (cost model, ${money(batch.costPerGram)} per gram of product)`,
    purchaseLine: `Whole supplier packs, before tax: ${totalLabel(subtotal)}`,
    taxLine: tax.rate == null
      ? `${tax.name} (${tax.jurisdiction}): not applied`
      : `${tax.name} ${pct} (${tax.jurisdiction}) on pack purchase: ${totalLabel(tax.amount)}`,
    taxBasis: `Tax basis: production in ${tax.jurisdiction}. ${tax.basis}`,
    totalLine: `${tax.rate == null ? 'PURCHASE TOTAL (excl. tax)' : 'PURCHASE TOTAL (incl. tax)'}: ${totalLabel(grandTotal)}`,
    packRule: `Pack count: ${saved.lines[0]?.qty ?? 1} of each material (one pack per 500 mg of product).`,
    traceRule: 'Each line is one substance, listed once however the route names it, with the route steps that use it and the supplier pack it is priced from.',
  };
}

function downloadPDF(saved: InvoiceRecord) {
  const t = invoiceText(saved);
  const sym = symbol(t.currency);
  const doc = new jsPDF();
  let y = 20;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.addImage(logo, 'PNG', 20, 14, 9, 8);
  doc.text('Chemtraceit', 33, y); y += 10;
  doc.text('Reagent invoice', 20, y); y += 10;
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(`Invoice: ${saved.invoice_number}  |  Date: ${day(saved.created_at)}`, 20, y); y += 6;
  doc.text(`Molecule: ${saved.molecule_name}  |  Route: ${saved.route_name}  |  Batch: ${saved.batch_size_mg} mg  |  Production: ${t.tax.jurisdiction}  |  Currency: ${t.currency}`, 20, y); y += 10;

  // Table header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  const cols = [20, 62, 86, 118, 140, 152, 172];
  ['Reagent', 'CAS', 'Supplier', 'Pack size', 'Packs', `Pack ${sym}`, `Total ${sym}`].forEach((h, i) => doc.text(h, cols[i], y));
  y += 2;
  doc.setDrawColor(196, 186, 166);
  doc.line(20, y, 190, y); y += 5;

  saved.lines.forEach(item => {
    if (y > 266) { doc.addPage(); y = 20; }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text(item.reagent.slice(0, 22), cols[0], y);
    doc.text(item.cas, cols[1], y);
    doc.text(item.supplier.slice(0, 15), cols[2], y);
    doc.text(item.packSize.slice(0, 14), cols[3], y);
    doc.text(String(item.qty), cols[4], y);
    doc.text(t.money(item.unitPrice).replace('Quote required', 'Quote'), cols[5], y);
    doc.text(t.money(item.total).replace('Quote required', 'Quote'), cols[6], y);
    y += 3.5;
    // Trace: where the line comes from in the route.
    doc.setFontSize(6.5);
    const alt = aliases(item);
    doc.text(`${formatUses(item.usedIn)}${alt.length ? `  |  Listed in route as: ${alt.join(', ')}` : ''}`.slice(0, 150), cols[0], y);
    y += 5;
  });
  doc.setFontSize(8);

  y += 1;
  doc.line(20, y, 190, y); y += 6;
  const para = (text: string, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.splitTextToSize(text, 170).forEach((l: string) => { if (y > 280) { doc.addPage(); y = 20; } doc.text(l, 20, y); y += 4.5; });
  };
  para('1. WHAT THIS BATCH USES', true);
  para(t.batchLine);
  para(t.batchCostLine);
  y += 3;
  para('2. WHAT YOU HAVE TO BUY', true);
  para(t.purchaseLine);
  para(t.taxLine);
  doc.setFontSize(10);
  para(t.totalLine, true);
  doc.setFontSize(8);
  y += 3;
  para(OVERBUY_NOTE);
  para(t.packRule);
  para(t.traceRule);
  para(t.taxBasis);
  if (t.note) para(t.note);

  doc.save(`chemtrace_invoice_${saved.invoice_number}.pdf`);
}

export default function InvoicePanel({ results, currency }: { results: PipelineResults; currency: Currency }) {
  const catalog = useSupplierCatalog();
  const queryClient = useQueryClient();
  const recommended = results.routes.find(r => r.id === results.recommendedRouteId);
  const [showInvoice, setShowInvoice] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  // Lines come only from the selected route's own materials, priced from the supplier catalogue.
  const rows = recommended ? procurementRows(routeReagents(recommended), catalog) : [];
  // An invoice is saved only from a loaded catalogue, never from "Loading…" rows.
  const ready = !!recommended && catalog.length > 0;
  const draft = ready ? invoiceDraft(results, recommended, generateInvoiceData({ ...recommended, reagentProcurement: rows }, results.batchSizeMg, currency, results.location)) : null;
  const queryKey = ['invoice', draft?.request_key ?? 'none'];
  // Saved the first time it is opened; after that the saved record is what is shown.
  const fetchSaved = () => openInvoice(invoiceRepo, draft!);
  const { data: saved, isError } = useQuery({ queryKey, queryFn: fetchSaved, enabled: showInvoice && ready, staleTime: Infinity, retry: 1 });

  if (!recommended) return null;
  const outdated = !!saved && !!draft && saved.content_hash !== draft.content_hash;
  const t = saved ? invoiceText(saved) : null;

  // Identify critical-path reagent (longest lead time)
  const criticalReagent = rows.length > 0 ? rows.reduce((a, b) => (b.leadDays > a.leadDays ? b : a)) : null;

  const withInvoice = async (reissue: boolean, then: (rec: InvoiceRecord) => void) => {
    if (!draft) return;
    setBusy(true); setFailed(false);
    try {
      const rec = reissue
        ? await openInvoice(invoiceRepo, draft, { reissue: true })
        : await queryClient.fetchQuery({ queryKey, queryFn: fetchSaved, staleTime: Infinity });
      queryClient.setQueryData(queryKey, rec);
      then(rec);
    } catch (e) {
      console.error('Invoice could not be saved:', e);
      setFailed(true);
    }
    setBusy(false);
  };

  return (
    <section>
      <SectionLabel label="INVOICE & PROCUREMENT" />
      {criticalReagent && (
        <div className="mb-3 p-3 rounded-[3px] font-body text-sm" style={{ backgroundColor: 'hsl(var(--ct-review-bg))', borderLeft: '3px solid hsl(var(--ct-status-gold))', color: 'hsl(var(--ct-ink))' }}>
          <span className="font-mono-data uppercase text-[0.6rem] tracking-wider mr-2" style={{ color: 'hsl(var(--ct-status-gold))' }}>⚠ CRITICAL PATH</span>
          <strong>{criticalReagent.name}</strong> from {criticalReagent.supplier} ({criticalReagent.country}) has the longest lead time, at <strong>{criticalReagent.leadDays} days</strong>. It sets the start date for the whole synthesis.
        </div>
      )}
      <div className="flex flex-wrap gap-3 mb-3">
        <Button onClick={() => setShowInvoice(!showInvoice)} className="text-xs">{showInvoice ? 'Hide invoice' : 'View invoice'}</Button>
        <Button variant="outline" disabled={!ready || busy} onClick={() => withInvoice(false, downloadPDF)} className="text-xs">↓ Invoice PDF</Button>
        <Button variant="outline" onClick={() => downloadReagentsCSV(rows, results.molecule.name, currency)} className="text-xs">↓ Reagents CSV</Button>
      </div>
      {(failed || (showInvoice && isError)) && (
        <p role="alert" className="font-body text-xs mb-3" style={{ color: 'hsl(var(--ct-status-red))' }}>The invoice could not be saved, so no invoice number was issued. Check your connection and try again.</p>
      )}

      {showInvoice && !saved && !isError && (
        <p className="font-body text-xs" style={{ color: 'hsl(var(--ct-muted))' }}>{ready ? 'Saving invoice…' : 'Loading supplier catalogue…'}</p>
      )}

      {showInvoice && saved && t && (
        <div className="bg-card border rounded-[3px] p-5" style={{ borderColor: 'hsl(var(--ct-border))' }}>
          <div className="flex flex-wrap justify-between items-start gap-4 mb-4">
            <div>
              <BrandLogo size="sm" />
              <div className="font-mono-data text-[0.6rem] uppercase tracking-wider" style={{ color: 'hsl(var(--ct-muted))' }}>REAGENT INVOICE</div>
            </div>
            <div className="text-right font-mono-data text-xs" style={{ color: 'hsl(var(--ct-ink))' }}>
              <div>Invoice: <span data-testid="invoice-number">{saved.invoice_number}</span></div>
              <div>Date: {day(saved.created_at)}</div>
              <div>Currency: {t.currency}</div>
            </div>
          </div>

          <div className="font-body text-xs mb-3" style={{ color: 'hsl(var(--ct-muted))' }}>
            Molecule: {saved.molecule_name} | Route: {saved.route_name} | Batch: {saved.batch_size_mg} mg | Production: {t.tax.jurisdiction}
          </div>

          {outdated && (
            <div className="mb-3 p-3 rounded-[3px] font-body text-xs flex flex-wrap items-center gap-3" style={{ backgroundColor: 'hsl(var(--ct-review-bg))', borderLeft: '3px solid hsl(var(--ct-status-gold))', color: 'hsl(var(--ct-ink))' }}>
              <span>This is the invoice saved on {day(saved.created_at)}, shown exactly as saved. Supplier prices or route details have changed since.</span>
              <Button variant="outline" disabled={busy} onClick={() => withInvoice(true, () => {})} className="text-xs h-8">Issue new invoice with today's prices</Button>
            </div>
          )}

          <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse mb-4">
            <thead>
              <tr style={{ backgroundColor: 'hsl(var(--ct-sidebar))' }}>
                {['Reagent', 'Used in', 'CAS', 'Supplier pack', 'Pack size', 'Packs', 'Pack price', 'Total'].map(h => (
                  <th key={h} className="font-mono-data uppercase text-[0.6rem] text-brand-paper font-medium px-2 py-1.5 text-left">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {saved.lines.map((item, i) => (
                <tr key={`${item.reagent}-${i}`} style={{ backgroundColor: i % 2 === 0 ? 'hsl(var(--ct-paper2))' : 'hsl(var(--card))', borderBottom: '1px solid hsl(var(--ct-border))' }}>
                  <td className="font-body text-xs px-2 py-1.5">
                    {item.reagent}
                    {aliases(item).length > 0 && <div className="font-mono-data text-[0.6rem] break-all" style={{ color: 'hsl(var(--ct-muted))' }}>Listed in route as: {aliases(item).join(', ')}</div>}
                  </td>
                  <td className="font-body text-xs px-2 py-1.5">{formatUses(item.usedIn)}</td>
                  <td className="font-mono-data text-[0.7rem] px-2 py-1.5 whitespace-nowrap">{item.cas}</td>
                  <td className="font-body text-xs px-2 py-1.5">
                    {item.productUrl
                      ? <a href={item.productUrl} target="_blank" rel="noopener noreferrer" className="underline" style={{ color: 'hsl(var(--ct-teal))' }}>{item.supplier}</a>
                      : item.supplier}
                    <div className="font-mono-data text-[0.6rem]" style={{ color: 'hsl(var(--ct-muted))' }}>{item.priceBasis}</div>
                  </td>
                  <td className="font-mono-data text-xs px-2 py-1.5">{item.packSize}</td>
                  <td className="font-mono-data text-xs px-2 py-1.5 text-center">{item.qty}</td>
                  <td className="font-mono-data text-xs px-2 py-1.5">{t.money(item.unitPrice)}</td>
                  <td className="font-mono-data text-xs px-2 py-1.5 font-medium">{t.money(item.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>

          <div className="grid gap-4 sm:grid-cols-2" data-testid="invoice-summary">
            <div className="p-3 rounded-[3px] space-y-1" style={{ backgroundColor: 'hsl(var(--ct-paper2))', border: '1px solid hsl(var(--ct-border))' }}>
              <div className="font-mono-data uppercase text-[0.6rem] tracking-wider" style={{ color: 'hsl(var(--ct-muted))' }}>1. What this batch uses</div>
              <div className="font-mono-data text-xs" style={{ color: 'hsl(var(--ct-ink))' }}>{t.batchLine}</div>
              <div className="font-mono-data text-xs" style={{ color: 'hsl(var(--ct-ink))' }}>{t.batchCostLine}</div>
            </div>
            <div className="p-3 rounded-[3px] space-y-1" style={{ backgroundColor: 'hsl(var(--ct-paper2))', border: '1px solid hsl(var(--ct-border))' }}>
              <div className="font-mono-data uppercase text-[0.6rem] tracking-wider" style={{ color: 'hsl(var(--ct-muted))' }}>2. What you have to buy</div>
              <div className="font-mono-data text-xs" style={{ color: 'hsl(var(--ct-ink))' }}>{t.purchaseLine}</div>
              <div className="font-mono-data text-xs" style={{ color: 'hsl(var(--ct-ink))' }}>{t.taxLine}</div>
              <div className="font-mono-data text-sm font-bold" style={{ color: 'hsl(var(--ct-teal))' }}>{t.totalLine}</div>
            </div>
          </div>
          <div className="mt-3 space-y-1 font-body text-xs" style={{ color: 'hsl(var(--ct-muted))' }}>
            <p style={{ color: 'hsl(var(--ct-ink))' }}>{OVERBUY_NOTE}</p>
            <p>{t.packRule}</p>
            <p>{t.traceRule}</p>
            <p>{t.taxBasis}</p>
            {t.note && <p>{t.note}</p>}
          </div>
        </div>
      )}
    </section>
  );
}
