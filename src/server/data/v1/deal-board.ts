import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { DealBoardRow } from "./numbers";

/**
 * The CRM Deals board, one page at a time (DELIVERY-PHASES Phase 3: CRM read-only screens). Built on the
 * shared deal_board function, so its numbers match every other screen. The API returns at most 1,000
 * rows per call and there are ~9,000 deals, so filters and paging run in the database.
 */
export interface DealBoardQuery {
  ownerId?: number;
  onlyActive?: boolean;
  onlyOverdue?: boolean;
  /** Matches the startup or investor name, or the deal code. */
  search?: string;
  page: number;
  pageSize: number;
}

export interface DealBoardPage {
  rows: DealBoardRow[];
  total: number;
}

export async function dealBoardPage(db: SupabaseClient, q: DealBoardQuery): Promise<DealBoardPage> {
  let req = db.rpc(
    "deal_board",
    { owner: q.ownerId ?? null, only_active: q.onlyActive ?? false },
    { count: "exact" },
  );
  if (q.onlyOverdue) req = req.gt("days_overdue", 0);
  const term = (q.search ?? "").replace(/[%,()*\\]/g, " ").trim();
  if (term) req = req.or(`startup_name.ilike.*${term}*,investor_name.ilike.*${term}*,deal_code.ilike.*${term}*`);
  const from = (q.page - 1) * q.pageSize;
  const res = await req.range(from, from + q.pageSize - 1);
  if (res.error) throw new Error(`Could not read the deal board: ${res.error.code || res.error.message}`);
  return { rows: (res.data ?? []) as DealBoardRow[], total: res.count ?? 0 };
}

export interface TeamMemberOption {
  id: number;
  name: string;
}

/** Team members who own deals, for the owner filter. */
export async function dealOwners(db: SupabaseClient): Promise<TeamMemberOption[]> {
  const res = await db.from("team_members").select("id,display_name").order("display_name");
  if (res.error) throw new Error(`Could not read team members: ${res.error.code || res.error.message}`);
  return ((res.data ?? []) as { id: number; display_name: string }[]).map((t) => ({ id: t.id, name: t.display_name }));
}

/**
 * When the v1 tables last took in the sheet: the latest good nightly refresh, or failing that the latest
 * change to any deal (a manual catch-up reload). Null when neither is known.
 */
export async function lastRefresh(db: SupabaseClient): Promise<{ at: string; how: "nightly" | "reload" } | null> {
  const [run, deal] = await Promise.all([
    db.from("automation_runs").select("finished_at").eq("workflow", "nightly-refresh").eq("ok", true)
      .order("finished_at", { ascending: false }).limit(1).maybeSingle(),
    db.from("deals").select("updated_at").order("updated_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const nightly = (run.data as { finished_at: string | null } | null)?.finished_at;
  if (nightly) return { at: nightly, how: "nightly" };
  const reload = (deal.data as { updated_at: string | null } | null)?.updated_at;
  return reload ? { at: reload, how: "reload" } : null;
}
