// The staff screens offer exactly the roles the server will accept: both read the same lists
// (supabase/functions/admin-users/policy.ts), so a form can never offer a role the server refuses.
export { assignableRoles, creatableRoles, type Role } from '../../supabase/functions/admin-users/policy';

export const ROLE_LABEL: Record<string, string> = { admin: 'Admin', moderator: 'Moderator', client: 'Client', none: 'No access' };
