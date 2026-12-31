import { Button } from '@/components/ui/button';
import type { PipelineResults } from '@/types/chemtrace';
import { downloadRoutesCSV, downloadCROBrief, downloadJSON } from '@/lib/exportUtils';
import SectionLabel from './SectionLabel';
import type { Currency } from '@/lib/currency';
import { useSupplierCatalog, procurementRows } from '@/lib/stepMaterials';
import { routeReagents } from '@/lib/invoice';

// A real Benchling transfer is a future integration that needs a Benchling API path
// and explicit user authorisation. Do not re-add a placeholder send action.
export default function ExportSection({ results, currency }: { results: PipelineResults; currency: Currency }) {
  const catalog = useSupplierCatalog();
  const exportResults = { ...results, routes: results.routes.map(r => ({ ...r, reagentProcurement: procurementRows(routeReagents(r), catalog) })) };

  return (
    <section>
      <SectionLabel label="EXPORT" />
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
        <Button variant="outline" className="h-auto min-h-10 whitespace-normal text-xs" onClick={() => downloadRoutesCSV(exportResults, currency)}>↓ Routes CSV</Button>
        <Button variant="outline" className="h-auto min-h-10 whitespace-normal text-xs" onClick={() => downloadCROBrief(exportResults, currency)}>↓ CRO brief</Button>
        <Button variant="outline" className="h-auto min-h-10 whitespace-normal text-xs" onClick={() => downloadJSON(exportResults, currency)}>↓ JSON data</Button>
      </div>
    </section>
  );
}
