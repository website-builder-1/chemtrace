import { COMPANY_INCORPORATED, COMPANY_REGISTRATION_LINE } from '@/content/company';

export function CompanyDetails({ onDark = false }: { onDark?: boolean }) {
  return (
    <div
      className="font-body text-xs leading-relaxed"
      style={{ color: onDark ? 'hsl(var(--ct-sidebar-label))' : 'hsl(var(--ct-muted))' }}
    >
      <p>{COMPANY_REGISTRATION_LINE}</p>
      <p className="mt-1">Incorporated {COMPANY_INCORPORATED}.</p>
    </div>
  );
}
