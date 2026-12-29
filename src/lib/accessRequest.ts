import { z } from 'zod';
import { LIMITS } from '../../supabase/functions/request-access/rules';

export { LIMITS };

// The same limits the server and the database enforce (supabase/functions/request-access/rules.ts).
export const accessRequestSchema = z.object({
  name: z.string().trim().min(1, 'Enter your name.').max(LIMITS.name, `Keep your name under ${LIMITS.name} characters.`),
  email: z.string().trim().min(1, 'Enter your work email.').email('Enter a valid email address.').max(LIMITS.email, 'That email address is too long.'),
  company: z.string().trim().min(1, 'Enter your company.').max(LIMITS.company, `Keep the company name under ${LIMITS.company} characters.`),
  purpose: z.string().trim().min(1, 'Tell us what you want to use Chemtraceit for.').max(LIMITS.purpose, `Keep this under ${LIMITS.purpose} characters.`),
});

export type AccessRequest = z.infer<typeof accessRequestSchema>;
export type AccessRequestErrors = Partial<Record<keyof AccessRequest, string>>;

export function checkAccessRequest(input: Record<keyof AccessRequest, string>): { value?: AccessRequest; errors: AccessRequestErrors } {
  const parsed = accessRequestSchema.safeParse(input);
  if (parsed.success) return { value: parsed.data, errors: {} };
  const errors: AccessRequestErrors = {};
  for (const issue of parsed.error.issues) {
    const field = issue.path[0] as keyof AccessRequest;
    errors[field] ??= issue.message;
  }
  return { errors };
}
