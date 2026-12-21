import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { TeamMemberRow } from "@/shared/lib/team-access";

/**
 * Team access from the v1 team tables (db/migrations/0002, 0022). Changes go through the team_*
 * database functions; these only read.
 *
 * What the signed-in team member may change: a team login with no team record, a switched-off
 * record or no permissions can only view. The super admin may do everything.
 */
export interface TeamAccess {
  memberId: number | null;
  superAdmin: boolean;
  perms: ReadonlySet<string>;
}

export const VIEW_ONLY: TeamAccess = { memberId: null, superAdmin: false, perms: new Set() };

export async function readTeamAccess(db: SupabaseClient, authId: string): Promise<TeamAccess> {
  const m = await db.from("team_members").select("id,is_super_admin,active").eq("user_id", authId).maybeSingle();
  if (m.error) throw new Error(`Could not read your team record: ${m.error.code || m.error.message}`);
  const row = m.data as { id: number; is_super_admin: boolean; active: boolean } | null;
  if (!row || row.active === false) return VIEW_ONLY;
  if (row.is_super_admin) return { memberId: row.id, superAdmin: true, perms: new Set() };
  const p = await db.from("team_permissions").select("permission_key").eq("member_id", row.id);
  if (p.error) throw new Error(`Could not read your permissions: ${p.error.code || p.error.message}`);
  return { memberId: row.id, superAdmin: false, perms: new Set(((p.data ?? []) as { permission_key: string }[]).map((r) => r.permission_key)) };
}

/** Everyone on the team with their login and permissions. */
export async function readTeam(db: SupabaseClient): Promise<TeamMemberRow[]> {
  const [members, perms] = await Promise.all([
    db.from("team_members").select("id,display_name,user_id,active,is_super_admin").order("id"),
    db.from("team_permissions").select("member_id,permission_key"),
  ]);
  if (members.error) throw new Error(`Could not read the team: ${members.error.code || members.error.message}`);
  if (perms.error) throw new Error(`Could not read permissions: ${perms.error.code || perms.error.message}`);
  const rows = (members.data ?? []) as { id: number; display_name: string; user_id: string | null; active: boolean; is_super_admin: boolean }[];
  const ids = rows.map((r) => r.user_id).filter((x): x is string => !!x);
  const users = ids.length ? await db.from("app_users").select("id,email").in("id", ids) : { data: [], error: null };
  if (users.error) throw new Error(`Could not read logins: ${users.error.code || users.error.message}`);
  const email = new Map(((users.data ?? []) as { id: string; email: string | null }[]).map((u) => [u.id, u.email]));
  const byMember = new Map<number, string[]>();
  for (const p of (perms.data ?? []) as { member_id: number; permission_key: string }[]) {
    byMember.set(p.member_id, [...(byMember.get(p.member_id) ?? []), p.permission_key]);
  }
  return rows.map((r) => ({
    id: r.id,
    name: r.display_name,
    email: r.user_id ? email.get(r.user_id) ?? null : null,
    hasLogin: !!r.user_id,
    active: r.active,
    superAdmin: r.is_super_admin,
    perms: (byMember.get(r.id) ?? []).sort(),
  }));
}

export async function readTeamMember(db: SupabaseClient, id: number): Promise<{ name: string; hasLogin: boolean } | null> {
  const m = await db.from("team_members").select("display_name,user_id").eq("id", id).maybeSingle();
  if (m.error) throw new Error(`Could not read the team member: ${m.error.code || m.error.message}`);
  const r = m.data as { display_name: string; user_id: string | null } | null;
  return r ? { name: r.display_name, hasLogin: !!r.user_id } : null;
}
