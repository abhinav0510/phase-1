import "server-only";

import { requireAdmin, type SessionUser } from "@/server/auth/session";
import { createAdminClient } from "@/server/integrations/supabase/admin";
import { readTeam, readTeamAccess, readTeamMember, VIEW_ONLY, type TeamAccess } from "@/server/data/v1/team-access";
import type { TeamMemberRow } from "@/shared/lib/team-access";

export { VIEW_ONLY, type TeamAccess };

export async function getTeamAccess(authId: string): Promise<TeamAccess> {
  return readTeamAccess(createAdminClient(), authId);
}

export const can = (a: TeamAccess, perm: string) => a.superAdmin || a.perms.has(perm);

/** True when this person may change something somewhere (any permission at all). */
export const canChangeAnything = (a: TeamAccess) => a.superAdmin || a.perms.size > 0;

/** The access for pages: a failed read shows as view only rather than breaking the page. */
export async function teamAccessOrViewOnly(authId: string): Promise<TeamAccess> {
  try {
    return await getTeamAccess(authId);
  } catch {
    return VIEW_ONLY;
  }
}

export const NOT_ALLOWED = "Your access is view only for this. Ask the super admin for the permission.";

/**
 * For server actions that change data: the session if the person holds the permission, else a
 * refusal in plain words. Never trusts the screen: the check runs on every call.
 */
export async function requirePermission(perm: string): Promise<{ ok: true; session: SessionUser; access: TeamAccess } | { ok: false; error: string }> {
  const session = await requireAdmin();
  let access: TeamAccess;
  try {
    access = await getTeamAccess(session.authId);
  } catch {
    return { ok: false, error: "Couldn't check your access. Try again." };
  }
  return can(access, perm) ? { ok: true, session, access } : { ok: false, error: NOT_ALLOWED };
}

/** Everyone on the team with their login and permissions, for the Team access screen. */
export async function listTeam(): Promise<TeamMemberRow[]> {
  return readTeam(createAdminClient());
}

/** One team member's name and whether they already have a login; null if gone. */
export async function getTeamMember(id: number) {
  return readTeamMember(createAdminClient(), id);
}
