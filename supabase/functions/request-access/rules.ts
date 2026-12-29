// Field limits for an access request. The public form (src/lib/accessRequest.ts), this function
// and the database constraints all use these, so the form never accepts what the server refuses.
export const LIMITS = { name: 100, email: 255, company: 150, purpose: 2000 } as const;
export const FIELDS = ["name", "email", "company", "purpose"] as const;
export type Field = (typeof FIELDS)[number];
