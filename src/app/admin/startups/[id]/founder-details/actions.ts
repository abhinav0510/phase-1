"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { requireAdmin } from "@/server/auth/session";
import { STARTUPS_TAG, startupTag } from "@/server/config/cache-tags";
import { logActivity } from "@/server/data/activity";
import { getCrmEditAccess } from "@/server/data/admin";
import { applyFiguresEdit, type FiguresEditResult } from "@/server/data/financials-edit";
import { writeFounderBack } from "@/server/data/founder-writeback";
import { createAdminClient } from "@/server/integrations/supabase/admin";
import { cleanProfileAnswers } from "@/server/validators/profile-answers";
import { FIELD_BY_KEY, displayValue, type Answers } from "@/shared/lib/profile-fields";

export type TeamProfileResult = { ok: true } | { ok: false; error: string; conflict?: boolean };

const NO_RIGHT = "You can view the founder's details but not change them. Ask the super admin for the \"Edit records\" permission.";

/** The signed-in team member, if they may change records (team access: records.edit). */
async function editor() {
  const session = await requireAdmin();
  const access = await getCrmEditAccess(session.authId);
  return { session, allowed: access.records };
}

const validId = (id: unknown): id is number => typeof id === "number" && Number.isInteger(id) && id > 0;

/**
 * The team changes a founder's profile answers (Edit founder details). Same checks and the
 * same effect as the founder's own save (every portal and the sheet), except that it never
 * submits or withdraws the profile from review. Refused if the founder saved since the page
 * was opened, so neither side's change is lost silently.
 */
export async function teamSaveProfile(raw: unknown): Promise<TeamProfileResult> {
  const { session, allowed } = await editor();
  if (!allowed) return { ok: false, error: NO_RIGHT };
  const r = (raw ?? {}) as { startupId?: unknown; answers?: unknown; updatedAt?: unknown };
  if (!validId(r.startupId)) return { ok: false, error: "Reload the page and try again." };
  const startupId = r.startupId;
  const admin = createAdminClient();
  const { data: current, error: readErr } = await admin
    .from("startup_profiles")
    .select("status, answers, updated_at")
    .eq("startup_id", startupId)
    .maybeSingle();
  if (readErr) return { ok: false, error: "Could not save. Please try again." };
  const cur = current as { status: string; answers: Record<string, unknown>; updated_at: string } | null;
  if ((cur?.updated_at ?? null) !== (typeof r.updatedAt === "string" ? r.updatedAt : null)) {
    return { ok: false, conflict: true, error: "The founder (or someone on the team) changed this profile after you opened it. Reload to see their latest answers, then make your change again." };
  }
  const parsed = cleanProfileAnswers(r.answers, false, (cur?.answers ?? {}) as Answers);
  if ("error" in parsed) return { ok: false, error: parsed.error };

  const now = new Date().toISOString();
  const { error } = await admin.from("startup_profiles").upsert(
    { startup_id: startupId, answers: parsed.answers, status: cur?.status ?? "draft", updated_by: session.authId, updated_at: now },
    { onConflict: "startup_id" },
  );
  if (error) return { ok: false, error: "Could not save. Please try again." };

  const before = (cur?.answers ?? {}) as Record<string, unknown>;
  const short = (v: unknown) => {
    const t = displayValue(v).trim();
    return t.length > 120 ? `${t.slice(0, 117)}…` : t;
  };
  const changes = [...new Set([...Object.keys(before), ...Object.keys(parsed.answers)])]
    .filter((k) => short(before[k]) !== short(parsed.answers[k]))
    .map((k) => ({ field: k, label: FIELD_BY_KEY[k]?.label ?? k, before: short(before[k]), after: short(parsed.answers[k]) }));
  if (changes.length) {
    await logActivity({
      portal: "admin",
      action: "profile_edited_by_team",
      actorUserId: session.authId,
      actorLabel: session.appUser?.full_name ?? session.email ?? null,
      startupId,
      meta: { changes },
    });
    writeFounderBack(startupId, "profile");
  }
  revalidateTag(startupTag(startupId));
  revalidateTag(STARTUPS_TAG);
  revalidatePath(`/admin/startups/${startupId}`);
  revalidatePath(`/admin/profiles/${startupId}`);
  return { ok: true };
}

/** The team changes a founder's monthly and yearly figures (Edit founder details). */
export async function teamSaveFigures(startupId: number, raw: unknown): Promise<FiguresEditResult> {
  const { session, allowed } = await editor();
  if (!allowed) return { ok: false, errors: [NO_RIGHT] };
  if (!validId(startupId)) return { ok: false, errors: ["Reload the page and try again."] };
  const r = await applyFiguresEdit(startupId, raw, {
    portal: "admin",
    actorUserId: session.authId,
    actorLabel: session.appUser?.full_name ?? session.email ?? null,
  });
  if (r.ok) revalidatePath(`/admin/startups/${startupId}`);
  return r;
}
