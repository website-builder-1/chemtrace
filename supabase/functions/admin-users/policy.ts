// Who may do what to which account (CHE-50). Pure: no database or network access, so every rule is
// unit-tested (src/test/adminPolicy.test.ts) and the same lists drive the staff screens.
// The function in index.ts asks `authorize` before it touches anything.
export type Role = "admin" | "moderator" | "client";
export const ROLES: Role[] = ["admin", "moderator", "client"];
export const MAIN_ADMIN = "aryan@chemtraceit.com";
export const ACTIONS = ["list", "search", "create", "update", "reset_password", "disable", "enable", "delete"] as const;
export type Action = typeof ACTIONS[number];

export interface Actor { id: string; roles: string[]; disabled: boolean }
/** The account being acted on, as the server found it; null when no such account exists. */
export interface Target { id: string; roles: string[]; isMain: boolean }
export type Decision = { ok: true } | { ok: false; status: number; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const deny = (status: number, error: string): Decision => ({ ok: false, status, error });

/** Roles this person may give to a new account. Admins: any. Moderators: client only. Everyone else: none. */
export function creatableRoles(actorRoles: string[]): Role[] {
  if (actorRoles.includes("admin")) return [...ROLES];
  if (actorRoles.includes("moderator")) return ["client"];
  return [];
}
/** Roles this person may set on an existing account ("none" removes access). */
export function assignableRoles(actorRoles: string[]): Array<Role | "none"> {
  const roles = creatableRoles(actorRoles);
  return roles.length ? [...roles, "none"] : [];
}

const NEEDS_TARGET: Action[] = ["update", "reset_password", "disable", "enable", "delete"];

export function authorize(actor: Actor, action: string, req: { targetId?: unknown; target?: Target | null; role?: unknown; hasRole?: boolean } = {}): Decision {
  if (actor.disabled) return deny(403, "This account is disabled.");
  const isAdmin = actor.roles.includes("admin");
  if (!isAdmin && !actor.roles.includes("moderator")) return deny(403, "Staff only.");
  if (!(ACTIONS as readonly string[]).includes(action)) return deny(400, "Unknown action.");

  if (action === "delete" && !isAdmin) return deny(403, "Only admins can delete accounts.");

  if (NEEDS_TARGET.includes(action as Action)) {
    if (!isUuid(req.targetId)) return deny(400, "Missing user.");
    const target = req.target;
    if (!target || target.id !== req.targetId) return deny(404, "Account not found.");
    if (target.isMain) return deny(403, "The main admin account can't be changed here.");
    // Moderators manage client accounts only: never another moderator, an admin, or themselves.
    if (!isAdmin && (target.roles.includes("admin") || target.roles.includes("moderator") || target.id === actor.id)) {
      return deny(403, "Moderators can only manage client accounts.");
    }
    if ((action === "disable" || action === "enable") && target.id === actor.id) return deny(400, "You can't disable yourself.");
    if (action === "delete" && target.id === actor.id) return deny(400, "Can't delete this account.");
  }

  if (action === "create") {
    const role = req.role ?? "client";
    if (!ROLES.includes(role as Role)) return deny(400, "Choose a role.");
    if (!creatableRoles(actor.roles).includes(role as Role)) return deny(403, "Moderators can only create client accounts.");
  }
  if (action === "update" && req.hasRole) {
    const role = req.role;
    if (role !== "none" && !ROLES.includes(role as Role)) return deny(400, "Choose a role.");
    if (!assignableRoles(actor.roles).includes(role as Role | "none")) return deny(403, "Moderators can only manage client accounts.");
    if (req.target!.id === actor.id && role !== "admin") return deny(400, "You can't remove your own admin role.");
  }
  return { ok: true };
}
