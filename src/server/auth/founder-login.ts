import "server-only";

import { createAdminClient } from "@/server/integrations/supabase/admin";
import { founderEmailForStartup } from "@/server/auth/provisioning";
import { generateTempPassword } from "@/server/auth/temp-password";

export type FounderLoginResult = { ok: true; password: string } | { ok: false; error: string };

/**
 * Create a startup's founder login (the same shape scripts/provision-founders.mjs makes): a Supabase
 * Auth user on the startup's synthetic address with a random one-time password the founder must change
 * at first sign-in, and its app_users row. Refuses if the startup already has a login. The password is
 * returned once, never stored or logged.
 */
export async function createFounderLogin(startupId: number, companyName: string): Promise<FounderLoginResult> {
  const admin = createAdminClient();
  const existing = await admin.from("app_users").select("id").eq("startup_id", startupId).eq("role", "founder").limit(1);
  if (existing.error) return { ok: false, error: "Could not check for an existing login." };
  if ((existing.data ?? []).length > 0) return { ok: false, error: "This startup already has a login. Use Reset password on the Users page." };

  const email = founderEmailForStartup(startupId);
  const password = generateTempPassword();
  const created = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { role: "founder", startup_id: startupId },
    // In app_metadata (service-role only), so the founder can't clear it and keep the one-time password.
    app_metadata: { must_reset: true },
  });
  if (created.error || !created.data.user) return { ok: false, error: "Could not create the login. Try again from the startup panel." };

  const row = await admin.from("app_users").insert({
    id: created.data.user.id,
    email,
    full_name: companyName,
    role: "founder",
    startup_id: startupId,
    active: true,
  });
  if (row.error) {
    // Remove the half-made login so a retry can create it cleanly.
    await admin.auth.admin.deleteUser(created.data.user.id);
    return { ok: false, error: "Could not create the login. Try again from the startup panel." };
  }
  return { ok: true, password };
}
