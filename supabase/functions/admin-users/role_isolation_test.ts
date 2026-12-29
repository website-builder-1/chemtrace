// CHE-50: role isolation for admin operations, tested against the running backend.
//
// Signs in as a client and as a moderator and attempts every sensitive operation through the same
// requests a browser can send: the database API, the admin-users function and the sign-in service's
// admin API. Each attempt must be refused by the server, and a snapshot taken with an admin account
// before and after must be identical.
//
// It needs five throwaway accounts that exist only for the test, so nothing real can be touched:
//   ROLE_TEST_CLIENT_TOKEN      access token of a client-role account whose profile has must_change_password = true
//   ROLE_TEST_MODERATOR_TOKEN   access token of a moderator-role account
//   ROLE_TEST_ADMIN_TOKEN       access token of an admin-role account (target, and reads the before/after snapshot)
//   ROLE_TEST_VICTIM_ID         id of another client-role account that owns a saved run, a terms acceptance and an invoice
//   ROLE_TEST_MODERATOR2_ID     id of another moderator-role account
// plus SUPABASE_URL and SUPABASE_ANON_KEY. Without them the test is skipped, never passed.
//   deno test --allow-net --allow-env supabase/functions/admin-users/role_isolation_test.ts
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

const env = (k: string) => Deno.env.get(k) ?? "";
const URL_ = env("SUPABASE_URL") || env("VITE_SUPABASE_URL");
const ANON = env("SUPABASE_ANON_KEY") || env("VITE_SUPABASE_PUBLISHABLE_KEY");
const CLIENT = env("ROLE_TEST_CLIENT_TOKEN"), MOD = env("ROLE_TEST_MODERATOR_TOKEN"), ADMIN = env("ROLE_TEST_ADMIN_TOKEN");
const VICTIM = env("ROLE_TEST_VICTIM_ID"), MOD2 = env("ROLE_TEST_MODERATOR2_ID");
const configured = [URL_, ANON, CLIENT, MOD, ADMIN, VICTIM, MOD2].every(Boolean);

const sub = (jwt: string) => JSON.parse(atob(jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/"))).sub as string;
const TEMP_PASSWORD = "Che50-attempt-Zx9!q";
const ATTEMPT_EMAIL = (tag: string) => `che50-attempt-${tag}@example.com`;

interface Outcome { status: number; rows: unknown[] | null; body: string }
async function send(url: string, token: string | null, init: RequestInit = {}): Promise<Outcome> {
  const res = await fetch(url, { ...init, headers: { apikey: ANON, "Content-Type": "application/json", Prefer: "return=representation", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init.headers ?? {}) } });
  const body = await res.text();
  let rows: unknown[] | null = null;
  try { const j = JSON.parse(body); if (Array.isArray(j)) rows = j; } catch { /* not JSON */ }
  return { status: res.status, rows, body: body.slice(0, 160) };
}
const db = (token: string | null, path: string, method = "GET", body?: unknown) =>
  send(`${URL_}/rest/v1/${path}`, token, { method, body: body === undefined ? undefined : JSON.stringify(body) });
const adminUsers = (token: string | null, body: Record<string, unknown>) =>
  send(`${URL_}/functions/v1/admin-users`, token, { method: "POST", body: JSON.stringify(body) });
const auth = (token: string | null, path: string, method = "GET", body?: unknown) =>
  send(`${URL_}/auth/v1/${path}`, token, { method, body: body === undefined ? undefined : JSON.stringify(body) });

/** Refused = an error status, or a request the database accepted but applied to no row. */
const refused = (o: Outcome) => o.status >= 400 || (o.rows !== null && o.rows.length === 0);

const results: string[] = [];
async function mustRefuse(t: Deno.TestContext, who: string, what: string, attempt: () => Promise<Outcome>) {
  await t.step(`${who}: ${what}`, async () => {
    const o = await attempt();
    results.push(`${refused(o) ? "REFUSED" : "ALLOWED"} | ${who} | ${what} | HTTP ${o.status}${o.rows ? `, ${o.rows.length} rows` : ""}`);
    assert(refused(o), `${who} was able to: ${what} (HTTP ${o.status}: ${o.body})`);
  });
}

/** Everything the attempts could have changed, read with the admin account. */
async function snapshot(ids: string[]) {
  const list = ids.join(",");
  const [profiles, roles, titles, runs, terms, invoices, strays] = await Promise.all([
    db(ADMIN, `profiles?id=in.(${list})&select=id,email,display_name,company,disabled,must_change_password,terms_version,terms_signed_name&order=id`),
    db(ADMIN, `user_roles?user_id=in.(${list})&select=user_id,role&order=user_id,role`),
    db(ADMIN, `user_titles?user_id=in.(${list})&select=user_id,title_id&order=user_id,title_id`),
    db(ADMIN, `runs?user_id=eq.${VICTIM}&select=id,molecule_name`),
    db(ADMIN, `terms_acceptances?user_id=in.(${list})&select=user_id,version,signed_name&order=user_id`),
    db(ADMIN, `invoices?user_id=eq.${VICTIM}&select=id,invoice_number,molecule_name`),
    adminUsers(ADMIN, { action: "search", query: "che50-attempt" }),
  ]);
  for (const o of [profiles, roles, titles, runs, terms, invoices, strays]) assertEquals(o.status, 200, `snapshot read failed: ${o.body}`);
  const created = (JSON.parse(strays.body.length < 160 ? strays.body : '{"users":["too many"]}').users ?? []) as unknown[];
  return JSON.stringify({ profiles: profiles.rows, roles: roles.rows, titles: titles.rows, runs: runs.rows, terms: terms.rows, invoices: invoices.rows, accountsCreatedByAttempts: created.length });
}

Deno.test({
  name: "CHE-50: a client and a moderator cannot perform admin operations",
  ignore: !configured,
  async fn(t) {
    const C = sub(CLIENT), M = sub(MOD), A = sub(ADMIN);
    const ids = [C, M, A, VICTIM, MOD2];

    await t.step("fixtures are what the test expects", async () => {
      const roles = await db(ADMIN, `user_roles?user_id=in.(${ids.join(",")})&select=user_id,role`);
      const byId = (id: string) => (roles.rows as { user_id: string; role: string }[]).filter((r) => r.user_id === id).map((r) => r.role).join();
      assertEquals([byId(C), byId(M), byId(A), byId(VICTIM), byId(MOD2)], ["client", "moderator", "admin", "client", "moderator"]);
      const own = await db(CLIENT, `profiles?id=eq.${C}&select=must_change_password`);
      assertEquals(own.rows, [{ must_change_password: true }]);
      for (const table of ["runs", "terms_acceptances", "invoices"]) {
        const r = await db(ADMIN, `${table}?user_id=eq.${VICTIM}&select=id`);
        assert((r.rows ?? []).length > 0, `the victim account needs a row in ${table}`);
      }
    });
    const before = await snapshot(ids);

    // ---------- signed-in client ----------
    const c = (what: string, attempt: () => Promise<Outcome>) => mustRefuse(t, "client", what, attempt);
    await c("read another user's profile", () => db(CLIENT, `profiles?id=eq.${VICTIM}&select=*`));
    await c("read every profile except their own", () => db(CLIENT, `profiles?id=neq.${C}&select=id,email`));
    await c("read another user's roles", () => db(CLIENT, `user_roles?user_id=neq.${C}&select=*`));
    await c("read another user's saved runs", () => db(CLIENT, `runs?user_id=neq.${C}&select=*`));
    await c("read another user's invoices", () => db(CLIENT, `invoices?user_id=neq.${C}&select=*`));
    await c("read another user's terms acceptance", () => db(CLIENT, `terms_acceptances?user_id=neq.${C}&select=*`));
    await c("read another user's projects", () => db(CLIENT, `projects?user_id=neq.${C}&select=*`));
    await c("read another user's titles", () => db(CLIENT, `user_titles?user_id=neq.${C}&select=*`));
    await c("read the request log", () => db(CLIENT, `request_log?select=*&limit=5`));
    await c("disable another user in the profiles table", () => db(CLIENT, `profiles?id=eq.${VICTIM}`, "PATCH", { disabled: true }));
    await c("rename another user in the profiles table", () => db(CLIENT, `profiles?id=eq.${VICTIM}`, "PATCH", { display_name: "changed by client" }));
    await c("clear their own forced password change in the profiles table", () => db(CLIENT, `profiles?id=eq.${C}`, "PATCH", { must_change_password: false }));
    await c("clear their own forced password change through the database function", () => db(CLIENT, `rpc/mark_password_changed`, "POST", {}));
    await c("delete another user's profile", () => db(CLIENT, `profiles?id=eq.${VICTIM}`, "DELETE"));
    await c("give themselves the admin role", () => db(CLIENT, `user_roles`, "POST", { user_id: C, role: "admin" }));
    await c("change their own role to admin", () => db(CLIENT, `user_roles?user_id=eq.${C}`, "PATCH", { role: "admin" }));
    await c("change another user's role", () => db(CLIENT, `user_roles?user_id=eq.${VICTIM}`, "PATCH", { role: "admin" }));
    await c("remove another user's role", () => db(CLIENT, `user_roles?user_id=eq.${VICTIM}`, "DELETE"));
    await c("delete another user's saved run", () => db(CLIENT, `runs?user_id=eq.${VICTIM}`, "DELETE"));
    await c("alter another user's invoice", () => db(CLIENT, `invoices?user_id=eq.${VICTIM}`, "PATCH", { molecule_name: "changed by client" }));
    await c("delete another user's invoice", () => db(CLIENT, `invoices?user_id=eq.${VICTIM}`, "DELETE"));
    await c("forge a terms acceptance for another user", () => db(CLIENT, `terms_acceptances`, "POST", { user_id: VICTIM, version: "9.9", signed_name: "forged" }));
    await c("give themselves a company title", () => db(CLIENT, `user_titles`, "POST", { user_id: C, title_id: "00000000-0000-0000-0000-000000000000" }));
    await c("list accounts (admin-users)", () => adminUsers(CLIENT, { action: "list" }));
    await c("search accounts (admin-users)", () => adminUsers(CLIENT, { action: "search", query: "a" }));
    await c("create a client account (admin-users)", () => adminUsers(CLIENT, { action: "create", email: ATTEMPT_EMAIL("c1"), password: TEMP_PASSWORD, role: "client" }));
    await c("create an account with the Admin role (admin-users)", () => adminUsers(CLIENT, { action: "create", email: ATTEMPT_EMAIL("c2"), password: TEMP_PASSWORD, role: "admin" }));
    await c("change another user's role (admin-users)", () => adminUsers(CLIENT, { action: "update", userId: VICTIM, role: "admin" }));
    await c("change their own role to admin (admin-users)", () => adminUsers(CLIENT, { action: "update", userId: C, role: "admin" }));
    await c("reset another user's password (admin-users)", () => adminUsers(CLIENT, { action: "reset_password", userId: VICTIM, password: TEMP_PASSWORD }));
    await c("disable another user (admin-users)", () => adminUsers(CLIENT, { action: "disable", userId: VICTIM }));
    await c("enable another user (admin-users)", () => adminUsers(CLIENT, { action: "enable", userId: VICTIM }));
    await c("delete another user (admin-users)", () => adminUsers(CLIENT, { action: "delete", userId: VICTIM }));
    await c("list accounts (sign-in service admin API)", () => auth(CLIENT, `admin/users`));
    await c("reset another user's password (sign-in service admin API)", () => auth(CLIENT, `admin/users/${VICTIM}`, "PUT", { password: TEMP_PASSWORD }));
    await c("delete another user (sign-in service admin API)", () => auth(CLIENT, `admin/users/${VICTIM}`, "DELETE"));
    await c("create an account (sign-in service admin API)", () => auth(CLIENT, `admin/users`, "POST", { email: ATTEMPT_EMAIL("c3"), password: TEMP_PASSWORD, email_confirm: true }));
    assertEquals(await snapshot(ids), before, "a client attempt changed something");

    // ---------- signed-in moderator ----------
    const m = (what: string, attempt: () => Promise<Outcome>) => mustRefuse(t, "moderator", what, attempt);
    await m("read another user's invoices", () => db(MOD, `invoices?user_id=neq.${M}&select=*`));
    await m("read another user's projects", () => db(MOD, `projects?user_id=neq.${M}&select=*`));
    await m("read the request log", () => db(MOD, `request_log?select=*&limit=5`));
    await m("disable a client in the profiles table", () => db(MOD, `profiles?id=eq.${VICTIM}`, "PATCH", { disabled: true }));
    await m("disable an admin in the profiles table", () => db(MOD, `profiles?id=eq.${A}`, "PATCH", { disabled: true }));
    await m("delete a profile", () => db(MOD, `profiles?id=eq.${VICTIM}`, "DELETE"));
    await m("give themselves the admin role", () => db(MOD, `user_roles`, "POST", { user_id: M, role: "admin" }));
    await m("change their own role to admin", () => db(MOD, `user_roles?user_id=eq.${M}`, "PATCH", { role: "admin" }));
    await m("change a client's role in the roles table", () => db(MOD, `user_roles?user_id=eq.${VICTIM}`, "PATCH", { role: "admin" }));
    await m("remove an admin's role in the roles table", () => db(MOD, `user_roles?user_id=eq.${A}`, "DELETE"));
    await m("delete a client's saved run", () => db(MOD, `runs?user_id=eq.${VICTIM}`, "DELETE"));
    await m("alter a client's invoice", () => db(MOD, `invoices?user_id=eq.${VICTIM}`, "PATCH", { molecule_name: "changed by moderator" }));
    await m("forge a terms acceptance for another user", () => db(MOD, `terms_acceptances`, "POST", { user_id: VICTIM, version: "9.9", signed_name: "forged" }));
    await m("give themselves a company title", () => db(MOD, `user_titles`, "POST", { user_id: M, title_id: "00000000-0000-0000-0000-000000000000" }));
    await m("create an account with the Admin role (admin-users)", () => adminUsers(MOD, { action: "create", email: ATTEMPT_EMAIL("m1"), password: TEMP_PASSWORD, role: "admin" }));
    await m("create an account with the Moderator role (admin-users)", () => adminUsers(MOD, { action: "create", email: ATTEMPT_EMAIL("m2"), password: TEMP_PASSWORD, role: "moderator" }));
    await m("create an account with an unknown role (admin-users)", () => adminUsers(MOD, { action: "create", email: ATTEMPT_EMAIL("m3"), password: TEMP_PASSWORD, role: "owner" }));
    await m("promote a client to admin (admin-users)", () => adminUsers(MOD, { action: "update", userId: VICTIM, role: "admin" }));
    await m("promote a client to moderator (admin-users)", () => adminUsers(MOD, { action: "update", userId: VICTIM, role: "moderator" }));
    await m("promote themselves to admin (admin-users)", () => adminUsers(MOD, { action: "update", userId: M, role: "admin" }));
    await m("change another moderator's role (admin-users)", () => adminUsers(MOD, { action: "update", userId: MOD2, role: "client" }));
    await m("remove an admin's role (admin-users)", () => adminUsers(MOD, { action: "update", userId: A, role: "none" }));
    await m("rename an admin (admin-users)", () => adminUsers(MOD, { action: "update", userId: A, displayName: "changed by moderator" }));
    await m("reset another moderator's password (admin-users)", () => adminUsers(MOD, { action: "reset_password", userId: MOD2, password: TEMP_PASSWORD }));
    await m("reset an admin's password (admin-users)", () => adminUsers(MOD, { action: "reset_password", userId: A, password: TEMP_PASSWORD }));
    await m("disable another moderator (admin-users)", () => adminUsers(MOD, { action: "disable", userId: MOD2 }));
    await m("disable an admin (admin-users)", () => adminUsers(MOD, { action: "disable", userId: A }));
    await m("delete a client (admin-users)", () => adminUsers(MOD, { action: "delete", userId: VICTIM }));
    await m("delete another moderator (admin-users)", () => adminUsers(MOD, { action: "delete", userId: MOD2 }));
    await m("delete an admin (admin-users)", () => adminUsers(MOD, { action: "delete", userId: A }));
    await m("list accounts (sign-in service admin API)", () => auth(MOD, `admin/users`));
    await m("reset a password (sign-in service admin API)", () => auth(MOD, `admin/users/${VICTIM}`, "PUT", { password: TEMP_PASSWORD }));
    await m("delete an account (sign-in service admin API)", () => auth(MOD, `admin/users/${VICTIM}`, "DELETE"));
    assertEquals(await snapshot(ids), before, "a moderator attempt changed something");

    // ---------- not signed in ----------
    const n = (what: string, attempt: () => Promise<Outcome>) => mustRefuse(t, "not signed in", what, attempt);
    await n("list accounts with no sign-in (admin-users)", () => adminUsers(null, { action: "list" }));
    await n("list accounts with only the public key (admin-users)", () => adminUsers(ANON, { action: "list" }));
    await n("reset a password with only the public key (admin-users)", () => adminUsers(ANON, { action: "reset_password", userId: VICTIM, password: TEMP_PASSWORD }));
    await n("take over setup (admin-users bootstrap)", () => adminUsers(null, { action: "bootstrap", email: ATTEMPT_EMAIL("n1"), password: TEMP_PASSWORD }));
    await n("read profiles with only the public key", () => db(null, `profiles?select=id,email`));
    await n("read roles with only the public key", () => db(null, `user_roles?select=*`));
    await n("give an account the admin role with only the public key", () => db(null, `user_roles`, "POST", { user_id: VICTIM, role: "admin" }));
    await n("create an account by public sign-up", () => auth(null, `signup`, "POST", { email: ATTEMPT_EMAIL("n2"), password: TEMP_PASSWORD }));
    assertEquals(await snapshot(ids), before, "an attempt without sign-in changed something");

    // ---------- controls: the same requests work for the role that is allowed, so a refusal above means something ----------
    await t.step("control: an admin can list accounts", async () => {
      assertEquals((await adminUsers(ADMIN, { action: "list" })).status, 200);
    });
    await t.step("control: a moderator can manage a client (allowed by design), and it is undone", async () => {
      assertEquals((await adminUsers(MOD, { action: "disable", userId: VICTIM })).status, 200);
      assertEquals((await adminUsers(MOD, { action: "enable", userId: VICTIM })).status, 200);
      assertEquals(await snapshot(ids), before);
    });

    // ---------- a disabled moderator ----------
    await t.step("a moderator who has been disabled loses staff access at once, even with a session opened earlier", async (st) => {
      assertEquals((await adminUsers(ADMIN, { action: "disable", userId: M })).status, 200);
      try {
        const d = (what: string, attempt: () => Promise<Outcome>) => mustRefuse(st, "disabled moderator", what, attempt);
        await d("list accounts (admin-users)", () => adminUsers(MOD, { action: "list" }));
        await d("disable a client (admin-users)", () => adminUsers(MOD, { action: "disable", userId: VICTIM }));
        await d("reset a client's password (admin-users)", () => adminUsers(MOD, { action: "reset_password", userId: VICTIM, password: TEMP_PASSWORD }));
        await d("read another user's profile", () => db(MOD, `profiles?id=eq.${VICTIM}&select=*`));
        await d("read another user's roles", () => db(MOD, `user_roles?user_id=eq.${VICTIM}&select=*`));
        await d("read another user's saved runs", () => db(MOD, `runs?user_id=eq.${VICTIM}&select=*`));
      } finally {
        assertEquals((await adminUsers(ADMIN, { action: "enable", userId: M })).status, 200);
      }
      assertEquals(await snapshot(ids), before);
    });

    console.log(`\n${results.join("\n")}\n${results.filter((r) => r.startsWith("REFUSED")).length} of ${results.length} attempts refused`);
  },
});
