// Platform access guard: only signed-in clients, moderators and admins may use the tools.
import { SupabaseClient } from "npm:@supabase/supabase-js@2";

/** The signed-in user's id when they hold a platform role, otherwise null. */
export async function platformUserId(admin: SupabaseClient, req: Request): Promise<string | null> {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  let userId: string | undefined;
  try { const { data } = await admin.auth.getUser(token); userId = data?.user?.id; } catch { return null; }
  if (!userId) return null;
  const { data: roles } = await admin.from("user_roles").select("role").eq("user_id", userId).in("role", ["client", "moderator", "admin"]);
  return (roles ?? []).length > 0 ? userId : null;
}

export async function hasPlatformAccess(admin: SupabaseClient, req: Request): Promise<boolean> {
  return (await platformUserId(admin, req)) != null;
}
