import { Button } from '@/components/ui/button';
import logo from '@/assets/logo.png';
import { useState } from 'react';
import { BrandLogo } from '@/components/site/BrandLogo';
import jsPDF from 'jspdf';
import type { PipelineResults } from '@/types/chemtrace';
import { downloadReagentsCSV } from '@/lib/exportUtils';
import { generateInvoiceData, routeReagents, OVERBUY_NOTE } from '@/lib/invoice';
import { formatCurrency, symbol, type Currency } from '@/lib/currency';
import { useSupplierCatalog, procurementRows } from '@/lib/stepMaterials';
import SectionLabel from './SectionLabel';

export default function InvoicePanel({ results, currency }: { results: PipelineResults; currency: Currency }) {
  const catalog = useSupplierCatalog();
  const recommended = results.routes.find(r => r.id === results.recommendedRouteId);
  const [showInvoice, setShowInvoice] = useState(false);
  if (!recommended) return null;
  // Lines come only from the selected route's own materials, priced from the supplier catalogue.
  const rec = { ...recommended, reagentProcurement: procurementRows(routeReagents(recommended), catalog) };
  const invoice = generateInvoiceData(rec, results.batchSizeMg, currency, results.location);
  const { pricedCount, unpricedCount, tax } = invoice;
  const sym = symbol(currency);
  const money = (amount: number | null) => amount == null ? 'Quote required' : formatCurrency(amount, currency, currency);
  // Never show £0.00 when items are unpriced: show "Quote required" or "£X + quotes".
  const totalLabel = (amount: number | null) => {
    if (pricedCount === 0) return 'Quote required';
    const v = money(amount);
    return unpricedCount > 0 ? `${v} + quotes` : v;
  };
  const note = pricedCount === 0
    ? 'Pricing on request: none of these reagents are in our supplier catalogue yet. Request quotes from suppliers for a total.'
    : unpricedCount > 0
      ? `Partial estimate: ${unpricedCount} of ${invoice.items.length} items need supplier quotes and are not included in the purchase total.`
      : null;
  // Two different amounts, always shown and labelled separately.
  const batchLine = `Batch requirement: ${invoice.batch.sizeMg} mg of ${results.molecule.name}`;
  const batchCostLine = `Estimated material cost for this batch: ${money(invoice.batch.materialCost)} (cost model, ${money(invoice.batch.costPerGram)} per gram of product)`;
  const purchaseLine = `Whole supplier packs, before tax: ${totalLabel(invoice.subtotal)}`;
  const pct = tax.rate == null ? '' : `${+(tax.rate * 100).toFixed(1)}%`;
  const taxLine = tax.rate == null
    ? `${tax.name} (${tax.jurisdiction}): not applied`
    : `${tax.name} ${pct} (${tax.jurisdiction}) on pack purchase: ${totalLabel(tax.amount)}`;
  const taxBasis = `Tax basis: production in ${tax.jurisdiction}. ${tax.basis}`;
  const totalLine = `${tax.rate == null ? 'PURCHASE TOTAL (excl. tax)' : 'PURCHASE TOTAL (incl. tax)'}: ${totalLabel(invoice.grandTotal)}`;
  const packRule = `Pack count: ${invoice.items[0]?.qty ?? 1} of each material (one pack per 500 mg of product).`;

  // Identify critical-path reagent (longest lead time)
  const criticalReagent = rec.reagentProcurement.length > 0
    ? rec.reagentProcurement.reduce((a, b) => (b.leadDays > a.leadDays ? b : a))
    : null;

  const downloadPDF = () => {
    const doc = new jsPDF();
    let y = 20;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.addImage(logo, 'PNG', 20, 14, 9, 8);
    doc.text('Chemtraceit', 33, y); y += 10;
    doc.text('Reagent invoice', 20, y); y += 10;
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text(`Invoice: ${invoice.invoiceNumber}  |  Date: ${invoice.date}`, 20, y); y += 6;
    doc.text(`Molecule: ${results.molecule.name}  |  Route: ${rec.name}  |  Batch: ${results.batchSizeMg} mg  |  Production: ${tax.jurisdiction}  |  Currency: ${currency}`, 20, y); y += 10;

    // Table header
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    const cols = [20, 62, 86, 118, 140, 152, 172];
    ['Reagent', 'CAS', 'Supplier', 'Pack size', 'Packs', `Pack ${sym}`, `Total ${sym}`].forEach((h, i) => doc.text(h, cols[i], y));
    y += 2;
    doc.setDrawColor(196, 186, 166);
    doc.line(20, y, 190, y); y += 5;

    doc.setFont('helvetica', 'normal');
    invoice.items.forEach(item => {
      if (y > 270) { doc.addPage(); y = 20; }
      doc.text(item.reagent.slice(0, 22), cols[0], y);
      doc.text(item.cas, cols[1], y);
      doc.text(item.supplier.slice(0, 15), cols[2], y);
      doc.text(item.packSize.slice(0, 14), cols[3], y);
      doc.text(String(item.qty), cols[4], y);
      doc.text(money(item.unitPrice).replace('Quote required', 'Quote'), cols[5], y);
      doc.text(money(item.total).replace('Quote required', 'Quote'), cols[6], y);
      y += 5;
    });

    y += 3;
    doc.line(20, y, 190, y); y += 6;
    const para = (text: string, bold = false) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.splitTextToSize(text, 170).forEach((l: string) => { if (y > 280) { doc.addPage(); y = 20; } doc.text(l, 20, y); y += 4.5; });
    };
    para('1. WHAT THIS BATCH USES', true);
    para(batchLine);
    para(batchCostLine);
    y += 3;
    para('2. WHAT YOU HAVE TO BUY', true);
    para(purchaseLine);
    para(taxLine);
    doc.setFontSize(10);
    para(totalLine, true);
    doc.setFontSize(8);
    y += 3;
    para(OVERBUY_NOTE);
    para(packRule);
    para(taxBasis);
    if (note) para(note);

    doc.save(`chemtrace_invoice_${invoice.invoiceNumber}.pdf`);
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
        <Button variant="outline" onClick={downloadPDF} className="text-xs">↓ Invoice PDF</Button>
        <Button variant="outline" onClick={() => downloadReagentsCSV(rec.reagentProcurement, results.molecule.name, currency)} className="text-xs">↓ Reagents CSV</Button>
      </div>

      {showInvoice && (
        <div className="bg-card border rounded-[3px] p-5" style={{ borderColor: 'hsl(var(--ct-border))' }}>
          <div className="flex flex-wrap justify-between items-start gap-4 mb-4">
            <div>
              <BrandLogo size="sm" />
              <div className="font-mono-data text-[0.6rem] uppercase tracking-wider" style={{ color: 'hsl(var(--ct-muted))' }}>REAGENT INVOICE</div>
            </div>
            <div className="text-right font-mono-data text-xs" style={{ color: 'hsl(var(--ct-ink))' }}>
              <div>Invoice: {invoice.invoiceNumber}</div>
              <div>Date: {invoice.date}</div>
              <div>Currency: {currency}</div>
            </div>
          </div>

          <div className="font-body text-xs mb-3" style={{ color: 'hsl(var(--ct-muted))' }}>
            Molecule: {results.molecule.name} | Route: {rec.name} | Batch: {results.batchSizeMg} mg | Production: {tax.jurisdiction}
          </div>

          <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] border-collapse mb-4">
            <thead>
              <tr style={{ backgroundColor: 'hsl(var(--ct-sidebar))' }}>
                {['Reagent', 'CAS', 'Supplier', 'Pack size', 'Packs', 'Pack price', 'Total'].map(h => (
                  <th key={h} className="font-mono-data uppercase text-[0.6rem] text-brand-paper font-medium px-2 py-1.5 text-left">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {invoice.items.map((item, i) => (
                <tr key={`${item.reagent}-${i}`} style={{ backgroundColor: i % 2 === 0 ? 'hsl(var(--ct-paper2))' : 'hsl(var(--card))', borderBottom: '1px solid hsl(var(--ct-border))' }}>
                  <td className="font-body text-xs px-2 py-1.5">{item.reagent}</td>
                  <td className="font-mono-data text-[0.7rem] px-2 py-1.5">{item.cas}</td>
                  <td className="font-body text-xs px-2 py-1.5">{item.supplier}</td>
                  <td className="font-mono-data text-xs px-2 py-1.5">{item.packSize}</td>
                  <td className="font-mono-data text-xs px-2 py-1.5 text-center">{item.qty}</td>
                  <td className="font-mono-data text-xs px-2 py-1.5">{money(item.unitPrice)}</td>
                  <td className="font-mono-data text-xs px-2 py-1.5 font-medium">{money(item.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>

          <div className="grid gap-4 sm:grid-cols-2" data-testid="invoice-summary">
            <div className="p-3 rounded-[3px] space-y-1" style={{ backgroundColor: 'hsl(var(--ct-paper2))', border: '1px solid hsl(var(--ct-border))' }}>
              <div className="font-mono-data uppercase text-[0.6rem] tracking-wider" style={{ color: 'hsl(var(--ct-muted))' }}>1. What this batch uses</div>
              <div className="font-mono-data text-xs" style={{ color: 'hsl(var(--ct-ink))' }}>{batchLine}</div>
              <div className="font-mono-data text-xs" style={{ color: 'hsl(var(--ct-ink))' }}>{batchCostLine}</div>
            </div>
            <div className="p-3 rounded-[3px] space-y-1" style={{ backgroundColor: 'hsl(var(--ct-paper2))', border: '1px solid hsl(var(--ct-border))' }}>
              <div className="font-mono-data uppercase text-[0.6rem] tracking-wider" style={{ color: 'hsl(var(--ct-muted))' }}>2. What you have to buy</div>
              <div className="font-mono-data text-xs" style={{ color: 'hsl(var(--ct-ink))' }}>{purchaseLine}</div>
              <div className="font-mono-data text-xs" style={{ color: 'hsl(var(--ct-ink))' }}>{taxLine}</div>
              <div className="font-mono-data text-sm font-bold" style={{ color: 'hsl(var(--ct-teal))' }}>{totalLine}</div>
            </div>
          </div>
          <div className="mt-3 space-y-1 font-body text-xs" style={{ color: 'hsl(var(--ct-muted))' }}>
            <p style={{ color: 'hsl(var(--ct-ink))' }}>{OVERBUY_NOTE}</p>
            <p>{packRule}</p>
            <p>{taxBasis}</p>
            {note && <p>{note}</p>}
          </div>
        </div>
      )}
    </section>
  );
}
