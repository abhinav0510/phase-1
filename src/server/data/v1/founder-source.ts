import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Where the founder dashboard takes its headline numbers from (Phase 3, block 1).
 *
 *   "sheet"    (default) counted from the PIPELINE copy, which n8n syncs every 15 minutes
 *   "database" the shared startup_summary function on the v1 tables
 *
 * Stored in app_config under FOUNDER_NUMBERS_KEY, so the team turns it on or off with one row and no
 * redeploy. Anything other than the string "database", a missing row or a failed read means "sheet":
 * the dashboard never breaks because of this switch.
 *
 * Leave it on "sheet" until the v1 tables refresh on their own. Today they only change when a
 * catch-up reload runs, so between reloads they fall behind the sheet.
 */
export type FounderNumbersSource = "sheet" | "database";

export const FOUNDER_NUMBERS_KEY = "founder_numbers_source";

export async function founderNumbersSource(db: SupabaseClient): Promise<FounderNumbersSource> {
  const { data, error } = await db.from("app_config").select("value").eq("key", FOUNDER_NUMBERS_KEY).maybeSingle();
  if (error || !data) return "sheet";
  return (data as { value: unknown }).value === "database" ? "database" : "sheet";
}
