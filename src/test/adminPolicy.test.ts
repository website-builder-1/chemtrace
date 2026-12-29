import { describe, expect, it } from 'vitest';
import { ACTIONS, assignableRoles, authorize, creatableRoles, type Actor, type Target } from '../../supabase/functions/admin-users/policy';

// CHE-50: who may do what to which account. These are the rules the admin-users function enforces;
// the same attempts are made against the running backend in supabase/functions/admin-users/role_isolation_test.ts.
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const actor = (n: number, role: string | null, disabled = false): Actor => ({ id: id(n), roles: role ? [role] : [], disabled });
const target = (n: number, role: string | null, isMain = false): Target => ({ id: id(n), roles: role ? [role] : [], isMain });
const client = actor(1, 'client'), moderator = actor(2, 'moderator'), admin = actor(3, 'admin'), nobody = actor(4, null);
const aClient = target(5, 'client'), aModerator = target(6, 'moderator'), anAdmin = target(7, 'admin'), mainAdmin = target(8, 'admin', true);
const on = (t: Target, extra: Record<string, unknown> = {}) => ({ targetId: t.id, target: t, ...extra });
const status = (d: ReturnType<typeof authorize>) => (d.ok === true ? 200 : (d as { status: number }).status);
const TARGETED = ['update', 'reset_password', 'disable', 'enable', 'delete'];

describe('CHE-50: account permissions', () => {
  it('a client, and an account with no role, may do nothing at all', () => {
    for (const who of [client, nobody]) {
      for (const action of ACTIONS) {
        expect(status(authorize(who, action, on(aClient, { role: 'client', hasRole: true })))).toBe(403);
        expect(status(authorize(who, action, on(target(Number(who.id.slice(-1)), who.roles[0] ?? null), { role: 'admin', hasRole: true })))).toBe(403);
      }
    }
  });

  it('a moderator cannot create an admin, a moderator or an unknown role; only a client', () => {
    expect(status(authorize(moderator, 'create', { role: 'admin' }))).toBe(403);
    expect(status(authorize(moderator, 'create', { role: 'moderator' }))).toBe(403);
    expect(status(authorize(moderator, 'create', { role: 'owner' }))).toBe(400);
    expect(status(authorize(moderator, 'create', { role: 'client' }))).toBe(200);
    expect(status(authorize(moderator, 'create', {}))).toBe(200);
  });

  it('a moderator cannot touch an admin, another moderator, the main admin or their own account', () => {
    for (const t of [anAdmin, aModerator, mainAdmin, target(2, 'moderator')]) {
      for (const action of TARGETED) expect(status(authorize(moderator, action, on(t)))).toBe(403);
      expect(status(authorize(moderator, 'update', on(t, { role: 'client', hasRole: true })))).toBe(403);
    }
  });

  it('a moderator cannot delete anyone or raise anyone above client', () => {
    expect(status(authorize(moderator, 'delete', on(aClient)))).toBe(403);
    expect(status(authorize(moderator, 'update', on(aClient, { role: 'admin', hasRole: true })))).toBe(403);
    expect(status(authorize(moderator, 'update', on(aClient, { role: 'moderator', hasRole: true })))).toBe(403);
    expect(status(authorize(moderator, 'update', on(aClient, { role: 'owner', hasRole: true })))).toBe(400);
  });

  it('a moderator may manage client accounts, as designed', () => {
    for (const action of ['update', 'reset_password', 'disable', 'enable']) expect(status(authorize(moderator, action, on(aClient)))).toBe(200);
    expect(status(authorize(moderator, 'update', on(aClient, { role: 'none', hasRole: true })))).toBe(200);
    expect(status(authorize(moderator, 'list'))).toBe(200);
  });

  it('a disabled admin or moderator may do nothing', () => {
    for (const who of [actor(2, 'moderator', true), actor(3, 'admin', true)]) {
      for (const action of ACTIONS) expect(status(authorize(who, action, on(aClient, { role: 'client' })))).toBe(403);
    }
  });

  it('nobody, including an admin, can change the main admin account', () => {
    for (const action of TARGETED) expect(status(authorize(admin, action, on(mainAdmin)))).toBe(403);
  });

  it('an admin cannot disable, delete or demote themselves, and can manage everyone else', () => {
    const self = target(3, 'admin');
    expect(status(authorize(admin, 'disable', on(self)))).toBe(400);
    expect(status(authorize(admin, 'delete', on(self)))).toBe(400);
    expect(status(authorize(admin, 'update', on(self, { role: 'client', hasRole: true })))).toBe(400);
    for (const t of [aClient, aModerator, anAdmin]) for (const action of TARGETED) expect(status(authorize(admin, action, on(t)))).toBe(200);
    expect(status(authorize(admin, 'create', { role: 'admin' }))).toBe(200);
  });

  it('a request needs a real, existing account to act on, and a known action', () => {
    expect(status(authorize(admin, 'delete', { targetId: 'not-an-id', target: null }))).toBe(400);
    expect(status(authorize(admin, 'delete', { targetId: id(9), target: null }))).toBe(404);
    // The account looked up must be the one named in the request.
    expect(status(authorize(admin, 'delete', { targetId: id(9), target: aClient }))).toBe(404);
    expect(status(authorize(admin, 'make_admin', on(aClient)))).toBe(400);
  });

  it('the roles a screen may offer are the roles the server accepts', () => {
    expect(creatableRoles(['moderator'])).toEqual(['client']);
    expect(assignableRoles(['moderator'])).toEqual(['client', 'none']);
    expect(creatableRoles(['admin'])).toEqual(['admin', 'moderator', 'client']);
    expect(creatableRoles(['client'])).toEqual([]);
    expect(creatableRoles([])).toEqual([]);
    for (const roles of [['moderator'], ['admin'], ['client'], []]) {
      const who: Actor = { id: id(2), roles, disabled: false };
      for (const role of ['admin', 'moderator', 'client']) {
        expect(authorize(who, 'create', { role }).ok).toBe(creatableRoles(roles).includes(role as never));
      }
    }
  });
});
