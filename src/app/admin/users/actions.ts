"use server";

import { z } from "zod";
import { requireAdmin } from "@/server/auth/session";
import { createAdminClient } from "@/server/integrations/supabase/admin";
import { generateTempPassword } from "@/server/auth/temp-password";
import { can, getTeamAccess, getTeamMember, NOT_ALLOWED, requirePermission } from "@/server/auth/team-access";
import { crmEditError } from "@/shared/lib/crm-edit";
import { ALL_PERMISSIONS } from "@/shared/lib/team-access";
import { ADMIN_ROLES, type UserRole } from "@/shared/types/db";

type Result = { ok: true; tempPassword: string } | { ok: false; error: string };


/**
 * A new one-time password for any login. A team login's needs "Manage the team"; a founder's or
 * investor's needs "Edit startups, investors and deals".
 */
export async function resetUserPassword(userId: string): Promise<Result> {
  const session = await requireAdmin();

  if (typeof userId !== "string" || userId.length < 10) {
    return { ok: false, error: "Invalid user id." };
  }

  const admin = createAdminClient();
  const role = await admin.from("app_users").select("role").eq("id", userId).maybeSingle();
  if (role.error) return { ok: false, error: "Couldn't check this login. Try again." };
  const isTeam = ADMIN_ROLES.includes((role.data as { role: UserRole } | null)?.role as UserRole);
  let access;
  try {
    access = await getTeamAccess(session.authId);
  } catch {
    return { ok: false, error: "Couldn't check your access. Try again." };
  }
  if (!can(access, isTeam ? "admins.manage" : "records.edit")) return { ok: false, error: NOT_ALLOWED };

  const { data: target } = await admin.auth.admin.getUserById(userId);
  if (!target?.user) {
    return { ok: false, error: "Auth user not found." };
  }

  const tempPassword = generateTempPassword();

  const { error } = await admin.auth.admin.updateUserById(userId, {
    password: tempPassword,
    app_metadata: { ...(target.user.app_metadata ?? {}), must_reset: true },
  });

  if (error) return { ok: false, error: error.message };

  return { ok: true, tempPassword };
}

// ---------------------------------------------------------------- Team access
// No revalidatePath here: the screen updates itself after each save, every admin page reads access
// fresh on each request, and Next 15.5 can leave a save's transition hanging while it re-streams a
// revalidated page (the buttons then stay disabled).

export type TeamResult = { ok: true } | { ok: false; error: string };
export type NewLoginResult = { ok: true; email: string; password: string; name: string } | { ok: false; error: string };

const Perms = z.array(z.enum(ALL_PERMISSIONS as [string, ...string[]])).max(ALL_PERMISSIONS.length);
const MemberId = z.number().int().positive();

const NewLogin = z
  .object({
    email: z.string().trim().toLowerCase().email("Enter the person's email address.").max(200),
    name: z.string().trim().max(80).default(""),
    link: MemberId.nullable(),
    perms: Perms,
  })
  .refine((v) => v.link !== null || v.name.length > 0, { message: "Give the person a name, or pick who they are under \"Link to\"." });

/**
 * A new team login: a sign-in with a one-time password (changed at first sign-in), its app_users
 * row, then its team record and permissions in one database call. If any step fails, the half-made
 * login is removed so the form can simply be sent again.
 */
export async function addTeamLogin(raw: unknown): Promise<NewLoginResult> {
  const gate = await requirePermission("admins.manage");
  if (!gate.ok) return gate;
  const p = NewLogin.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the form." };
  const { email, link, perms } = p.data;
  const db = createAdminClient();

  const taken = await db.from("app_users").select("id").ilike("email", email).limit(1);
  if (taken.error) return { ok: false, error: "Couldn't check the email. Try again." };
  if ((taken.data ?? []).length) return { ok: false, error: "This email already has a login. Find it in the list and change its access there." };

  let name = p.data.name;
  if (link !== null) {
    const m = await getTeamMember(link).catch(() => null);
    if (!m) return { ok: false, error: "This team member no longer exists. Reload the page." };
    if (m.hasLogin) return { ok: false, error: "This team member already has a login." };
    name = m.name;
  }

  const password = generateTempPassword();
  const created = await db.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { role: "owner" },
    app_metadata: { must_reset: true },
  });
  if (created.error || !created.data.user) return { ok: false, error: "Couldn't create the login. Try again." };
  const id = created.data.user.id;
  const undo = async () => {
    await db.from("app_users").delete().eq("id", id);
    await db.auth.admin.deleteUser(id);
  };

  const row = await db.from("app_users").insert({ id, email, full_name: name, role: "owner", active: true });
  if (row.error) {
    await undo();
    return { ok: false, error: "Couldn't create the login. Try again." };
  }
  const added = await db.rpc("team_add_member", { uid: gate.session.authId, p_user: id, p_name: link === null ? name : null, p_link: link, p_perms: perms });
  if (added.error) {
    await undo();
    return { ok: false, error: crmEditError(added.error.message).error };
  }
  return { ok: true, email, password, name };
}

/** Replace one person's permissions (none = view only). */
export async function setTeamPermissions(memberId: number, perms: string[]): Promise<TeamResult> {
  const gate = await requirePermission("admins.manage");
  if (!gate.ok) return gate;
  const id = MemberId.safeParse(memberId);
  const list = Perms.safeParse(perms);
  if (!id.success || !list.success) return { ok: false, error: "Unknown team member or permission." };
  const { error } = await createAdminClient().rpc("team_set_permissions", { uid: gate.session.authId, p_member: id.data, p_perms: list.data });
  if (error) return { ok: false, error: crmEditError(error.message).error };
  return { ok: true };
}

/** Switch a person's login off (they can't sign in) or back on. */
export async function setTeamActive(memberId: number, active: boolean): Promise<TeamResult> {
  const gate = await requirePermission("admins.manage");
  if (!gate.ok) return gate;
  const id = MemberId.safeParse(memberId);
  if (!id.success || typeof active !== "boolean") return { ok: false, error: "Unknown team member." };
  const { error } = await createAdminClient().rpc("team_set_active", { uid: gate.session.authId, p_member: id.data, p_active: active });
  if (error) return { ok: false, error: crmEditError(error.message).error };
  return { ok: true };
}
