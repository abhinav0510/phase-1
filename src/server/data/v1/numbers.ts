import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * The shared numbers (DELIVERY-PHASES goal B3). Every count shown on more than one screen comes from
 * one database function (db/migrations/0007_v1_shared_numbers.sql), built from the rules in
 * docs/architecture/METRIC-DICTIONARY.md. Pages and other data modules call these, never the v1
 * tables directly (enforced by tests/unit/architecture-boundaries.test.ts).
 *
 * Pass the request's client (RLS, the signed-in user) or the admin client. With the admin client the
 * database trusts the `view` you pass, so pass "founder" whenever the page is for a founder.
 *
 * The functions read the v1 tables, which the Phase 2 loader fills; until then they return zeros.
 * Screens switch to them block by block in Phase 3.
 */

export type View = "team" | "founder";

export interface StartupSummary {
  startup_id: number;
  view: View;
  as_of: string;
  /** True when the team has hidden the counts from this founder; the numbers are then absent. */
  counts_hidden?: boolean;
  investors_shared_with?: number;
  active_deals?: number;
  replies?: number;
  scheduled_meetings?: number;
  meetings_held?: number;
  second_meetings?: number;
}

export interface StartupMeeting {
  meeting_id: number;
  deal_id: number | null;
  investor_id: number;
  /** Null when firm names are hidden from this founder. */
  investor_name: string | null;
  scheduled_at: string;
  duration_min: number | null;
  status: "proposed" | "scheduled" | "held" | "cancelled" | "no_show";
  is_upcoming: boolean;
  is_second: boolean;
  /** Null when meeting details are hidden from this founder. */
  meet_link: string | null;
  has_notes: boolean;
}

export interface InvestorSummary {
  investor_id: number;
  as_of: string;
  startups_shared: number;
  active_deals: number;
  replies: number;
  scheduled_meetings: number;
  meetings_held: number;
  second_meetings: number;
}

export interface DealBoardRow {
  deal_id: number;
  deal_code: string;
  startup_id: number;
  startup_name: string;
  investor_id: number;
  investor_name: string;
  owner_id: number | null;
  owner_name: string | null;
  status: string;
  is_active: boolean;
  is_paused: boolean;
  first_shared_at: string | null;
  last_contact_at: string | null;
  days_since_contact: number | null;
  next_action: string | null;
  next_due: string | null;
  days_overdue: number | null;
  next_message_step: string | null;
  next_message_on: string | null;
  replied: boolean;
  /** Send back with an edit so a change made meanwhile by someone else is caught. */
  version: number;
}

export interface DailyReportRow {
  owner_id: number | null;
  owner_name: string;
  first_emails: number;
  followups: number;
  replies: number;
  passes: number;
  meetings_booked: number;
  meetings_held: number;
}

function must<T>(res: { data: T | null; error: { code?: string; message: string } | null }, what: string): T {
  if (res.error) throw new Error(`Could not read ${what}: ${res.error.code || res.error.message}`);
  if (res.data === null) throw new Error(`Could not read ${what}: no data`);
  return res.data;
}

export async function startupSummary(db: SupabaseClient, startupId: number, view: View): Promise<StartupSummary> {
  return must(await db.rpc("startup_summary", { sid: startupId, view }), "startup summary");
}

export async function startupMeetings(db: SupabaseClient, startupId: number, view: View): Promise<StartupMeeting[]> {
  return must(await db.rpc("startup_meetings", { sid: startupId, view }), "startup meetings");
}

export async function investorSummary(db: SupabaseClient, investorId: number): Promise<InvestorSummary> {
  return must(await db.rpc("investor_summary", { iid: investorId }), "investor summary");
}

export async function dealBoard(
  db: SupabaseClient,
  opts: { ownerId?: number; onlyActive?: boolean } = {},
): Promise<DealBoardRow[]> {
  return must(
    await db.rpc("deal_board", { owner: opts.ownerId ?? null, only_active: opts.onlyActive ?? false }),
    "deal board",
  );
}

/** `day` is an IST date (YYYY-MM-DD); omit for today in IST. */
export async function dailyReport(db: SupabaseClient, day?: string): Promise<DailyReportRow[]> {
  return must(await db.rpc("daily_report", { on_day: day ?? null }), "daily report");
}
