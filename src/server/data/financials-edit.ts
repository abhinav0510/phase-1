import "server-only";

import { revalidateTag } from "next/cache";
import { STARTUPS_TAG, startupTag } from "@/server/config/cache-tags";
import { logActivity } from "@/server/data/activity";
import { writeFounderBack } from "@/server/data/founder-writeback";
import { evaluateTriggers } from "@/server/data/investor/signals";
import { isMisNotReady } from "@/server/data/mis";
import { createAdminClient } from "@/server/integrations/supabase/admin";
import { parseFiguresEdit, type FiguresEdit } from "@/server/validators/financials-upload";

export type FiguresEditResult = { ok: true; saved: number; removed: number } | { ok: false; errors: string[] };

const NOT_READY = "Financial uploads aren't switched on yet. Please try again shortly.";
const asText = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v).slice(0, 40) : undefined);

/**
 * Save typed monthly and yearly figures for one startup: filled rows are saved, emptied ones
 * removed, every other month and year stays. Used by the founder (their own startup, from the
 * session) and by the team (Edit founder details), who must check access before calling.
 */
export async function applyFiguresEdit(
  id: number,
  raw: unknown,
  by: { portal: "founder" | "admin"; actorUserId: string; actorLabel?: string | null },
): Promise<FiguresEditResult> {
  const r = (raw ?? {}) as { months?: unknown; years?: unknown };
  const input: FiguresEdit = {
    months: (Array.isArray(r.months) ? r.months : []).slice(0, 400).map((m: any) => ({
      month: asText(m?.month) ?? "",
      revenue: asText(m?.revenue),
      mrr: asText(m?.mrr),
      expenses: asText(m?.expenses),
    })),
    years: (Array.isArray(r.years) ? r.years : []).slice(0, 40).map((y: any) => ({
      fy: Number(y?.fy),
      kind: y?.kind === "projected" ? "projected" : y?.kind === "actual" ? "actual" : ("" as "actual"),
      revenue: asText(y?.revenue),
    })),
  };
  const parsed = parseFiguresEdit(input);
  if (!parsed.ok) return parsed;

  const admin = createAdminClient();
  const now = new Date().toISOString();
  const failed = (code?: string, message?: string): FiguresEditResult => ({
    ok: false,
    errors: [isMisNotReady(message ?? "", code) ? NOT_READY : "Could not save your figures. Please try again."],
  });
  const { save, remove } = parsed;
  if (save.months.length) {
    const { error } = await admin
      .from("startup_financial_months")
      .upsert(save.months.map((m) => ({ ...m, startup_id: id, updated_at: now })), { onConflict: "startup_id,month" });
    if (error) return failed(error.code, error.message);
  }
  if (save.years.length) {
    const { error } = await admin
      .from("startup_financial_years")
      .upsert(save.years.map((y) => ({ ...y, startup_id: id, updated_at: now })), { onConflict: "startup_id,fy_start,kind" });
    if (error) return failed(error.code, error.message);
  }
  if (remove.months.length) {
    const { error } = await admin.from("startup_financial_months").delete().eq("startup_id", id).in("month", remove.months);
    if (error) return failed(error.code, error.message);
  }
  for (const y of remove.years) {
    const { error } = await admin.from("startup_financial_years").delete().eq("startup_id", id).eq("fy_start", y.fy_start).eq("kind", y.kind);
    if (error) return failed(error.code, error.message);
  }

  revalidateTag(STARTUPS_TAG);
  revalidateTag(startupTag(id));
  const saved = save.months.length + save.years.length;
  const removed = remove.months.length + remove.years.length;
  await logActivity({ portal: by.portal, action: by.portal === "admin" ? "figures_edited_by_team" : "figures_entered", actorUserId: by.actorUserId, actorLabel: by.actorLabel ?? null, startupId: id, meta: { months: save.months.length, years: save.years.length, removed } });
  writeFounderBack(id, "figures");
  await evaluateTriggers({ startupId: id }).catch(() => 0);
  return { ok: true, saved, removed };
}
