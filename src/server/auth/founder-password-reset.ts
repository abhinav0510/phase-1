import "server-only";

import { createHash } from "node:crypto";
import { createAdminClient } from "@/server/integrations/supabase/admin";
import { isMailConfigured, sendMail } from "@/server/integrations/mail/smtp";
import { founderEmailForStartup } from "@/server/auth/provisioning";
import { logActivity } from "@/server/data/activity";
import { isValidEmail } from "@/shared/lib/email-render";
import { renderPasswordResetEmail } from "@/shared/lib/password-reset-email";
import { normaliseResetEmail, RESET_LIMITS, resetLinkOrigin } from "@/shared/lib/password-reset-rules";

/**
 * Founder "forgot password". A reset link is emailed ONLY when the typed address
 * is a registered founder email, checked strictly:
 *   1. exact match (trimmed, lower-case) against startup_contacts — the emails
 *      mirrored from the Founders Info sheet, the same list founders sign in with;
 *   2. the address belongs to exactly ONE startup (shared addresses never get a link);
 *   3. that startup has an ACTIVE founder login whose Auth account exists.
 * The link goes only to the address that was typed — never to the startup's other
 * emails, and never to the internal s<id>@founders.sidana.local login address.
 *
 * The caller always shows the same message, whatever happens here, so the page
 * can't be used to find out which emails are registered.
 */

export type ResetOutcome =
  | "sent"
  | "invalid_email"
  | "not_registered"
  | "ambiguous"
  | "no_active_login"
  | "rate_limited"
  | "mail_not_configured"
  | "failed";

const ACTION = "password_reset_requested" as const;

/** One-way hash so the activity log can rate-limit without storing typed addresses that aren't ours. */
const hash = (s: string) => createHash("sha256").update(`sv-reset:${s}`).digest("hex").slice(0, 32);

interface Founder {
  startupId: number;
  startupName: string | null;
  founderName: string | null;
  authUserId: string;
}

async function findRegisteredFounder(email: string): Promise<{ founder: Founder } | { outcome: ResetOutcome }> {
  const admin = createAdminClient();
  const { data: contacts, error } = await admin
    .from("startup_contacts")
    .select("startup_id,founder_name,email")
    .eq("email", email)
    .limit(10);
  if (error) throw new Error(`startup_contacts read failed: ${error.code || error.message}`);
  // eq() is already exact; re-check in code so a loose filter can never widen the match.
  const rows = (contacts ?? []).filter((c) => String(c.email ?? "").trim().toLowerCase() === email);
  const ids = Array.from(new Set(rows.map((r) => Number(r.startup_id))));
  if (ids.length === 0) return { outcome: "not_registered" };
  if (ids.length > 1) return { outcome: "ambiguous" };
  const startupId = ids[0];

  const loginEmail = founderEmailForStartup(startupId);
  const { data: logins, error: uErr } = await admin
    .from("app_users")
    .select("id,email,active,role")
    .eq("startup_id", startupId)
    .eq("role", "founder");
  if (uErr) throw new Error(`app_users read failed: ${uErr.code || uErr.message}`);
  const login = (logins ?? []).find((u) => u.active !== false && String(u.email ?? "").toLowerCase() === loginEmail);
  if (!login) return { outcome: "no_active_login" };

  const { data: authUser } = await admin.auth.admin.getUserById(String(login.id));
  if (!authUser?.user || String(authUser.user.email ?? "").toLowerCase() !== loginEmail) {
    return { outcome: "no_active_login" };
  }

  const { data: startup } = await admin.from("startups").select("name").eq("id", startupId).maybeSingle();
  return {
    founder: {
      startupId,
      startupName: (startup?.name as string | undefined) ?? null,
      founderName: (rows[0]?.founder_name as string | undefined) ?? null,
      authUserId: String(login.id),
    },
  };
}

async function recentRequests(field: "email_hash" | "ip_hash", value: string): Promise<number> {
  const admin = createAdminClient();
  const since = new Date(Date.now() - RESET_LIMITS.windowMinutes * 60_000).toISOString();
  const { count, error } = await admin
    .from("portal_activity")
    .select("id", { count: "exact", head: true })
    .eq("action", ACTION)
    .eq(`meta->>${field}`, value)
    .gte("at", since);
  // If the log can't be read, refuse rather than allow unlimited sends.
  if (error) return Number.POSITIVE_INFINITY;
  return count ?? 0;
}

/**
 * Handles one request. Returns what happened (for logs and tests only — never
 * shown to the person on the page).
 */
export async function requestFounderPasswordReset(input: {
  email: string;
  ip: string | null;
  origin: string;
}): Promise<ResetOutcome> {
  const email = normaliseResetEmail(input.email);
  if (!email || !isValidEmail(email)) return "invalid_email";

  const emailHash = hash(email);
  const ipHash = hash(input.ip ?? "unknown");

  // Limits come first and count every request, registered or not.
  const [byEmail, byIp] = await Promise.all([recentRequests("email_hash", emailHash), recentRequests("ip_hash", ipHash)]);
  const limited = byEmail >= RESET_LIMITS.perEmail || byIp >= RESET_LIMITS.perIp;

  let outcome: ResetOutcome;
  let startupId: number | null = null;
  try {
    if (limited) {
      outcome = "rate_limited";
    } else {
      const found = await findRegisteredFounder(email);
      if ("outcome" in found) {
        outcome = found.outcome;
      } else if (!isMailConfigured()) {
        startupId = found.founder.startupId;
        outcome = "mail_not_configured";
      } else {
        const f = found.founder;
        startupId = f.startupId;
        const admin = createAdminClient();
        // A one-time recovery token for the founder's login. generateLink does not
        // send anything itself; the link is emailed below to the real address only.
        const { data, error } = await admin.auth.admin.generateLink({
          type: "recovery",
          email: founderEmailForStartup(f.startupId),
        });
        const tokenHash = data?.properties?.hashed_token;
        if (error || !tokenHash) throw new Error(`generateLink failed: ${error?.message ?? "no token"}`);
        const link = `${resetLinkOrigin(input.origin)}/reset-password?token_hash=${encodeURIComponent(tokenHash)}&type=recovery`;
        const mail = renderPasswordResetEmail({
          link,
          startupName: f.startupName,
          founderName: f.founderName,
          loginId: f.startupId,
        });
        await sendMail({ to: email, ...mail });
        outcome = "sent";
      }
    }
  } catch (e) {
    console.error("founder password reset failed:", e instanceof Error ? e.message : e);
    outcome = "failed";
  }

  // Registered addresses are logged in full (they're already ours); anything
  // else only as a hash. The link itself is never logged.
  await logActivity({
    portal: "founder",
    action: ACTION,
    startupId,
    actorLabel: startupId ? email : "unregistered email",
    meta: { outcome, email_hash: emailHash, ip_hash: ipHash },
  });
  return outcome;
}
