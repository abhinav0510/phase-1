import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { readAll } from "@/server/data/admin/deal-sharing";
import { istToday } from "@/shared/lib/deal-sharing";
import { istDays } from "./crm";
import { dailyReport, type DealBoardRow } from "./numbers";

/**
 * Reads behind the graphs that come from the v1 deals (the architecture test keeps these tables in this
 * folder). Deals come from the shared deal_board function and the week from daily_report, so a graph
 * agrees with the screens beside it. A failed read returns null, and the graph says so.
 */

/** One day of the team's work, counted like the daily report (0007_v1_shared_numbers.sql). */
export interface DailyWork {
  /** IST day, YYYY-MM-DD. */
  day: string;
  first: number;
  followups: number;
  replies: number;
  passes: number;
  booked: number;
}

const istDay = (at: string) => istToday(new Date(at).getTime());

/** Days with any work in the last `days` days, by IST date. Days without work are left out. */
export async function dailyWork(db: SupabaseClient, days: number): Promise<DailyWork[] | null> {
  const since = new Date(Date.now() - (days + 1) * 86_400_000).toISOString();
  const KINDS = ["reply", "passed", "meeting_booked"];
  const [events, sends] = await Promise.all([
    readAll<{ at: string; kind: string; payload: { reply_kind?: string } | null }>(
      () => db.from("deal_events").select("id", { count: "exact", head: true }).in("kind", KINDS).gte("at", since),
      (a, b) => db.from("deal_events").select("id,at,kind,payload").in("kind", KINDS).gte("at", since).order("id", { ascending: true }).range(a, b),
    ),
    readAll<{ step: string; sent_at: string }>(
      () => db.from("deal_messages").select("id", { count: "exact", head: true }).eq("status", "sent").gte("sent_at", since),
      (a, b) => db.from("deal_messages").select("id,step,sent_at").eq("status", "sent").gte("sent_at", since).order("id", { ascending: true }).range(a, b),
    ),
  ]);
  if (events.error || sends.error) return null;

  const by = new Map<string, DailyWork>();
  const at = (day: string) => {
    let d = by.get(day);
    if (!d) by.set(day, (d = { day, first: 0, followups: 0, replies: 0, passes: 0, booked: 0 }));
    return d;
  };
  for (const m of sends.rows) {
    const d = at(istDay(m.sent_at));
    if (m.step === "initial") d.first++;
    else if (/^fu[123]$/.test(m.step)) d.followups++;
  }
  for (const e of events.rows) {
    const d = at(istDay(e.at));
    if (e.kind === "passed") d.passes++;
    else if (e.kind === "meeting_booked") d.booked++;
    else if (!["out_of_office", "bounce"].includes(e.payload?.reply_kind ?? "")) d.replies++;
  }
  return [...by.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
}

/** The last 7 days by owner, from the shared daily report. */
export async function ownerWeek(db: SupabaseClient): Promise<{ owner: string; replies: number; booked: number; passes: number }[] | null> {
  try {
    const rows = (await Promise.all(istDays(7).map((d) => dailyReport(db, d)))).flat();
    const by = new Map<string, { owner: string; replies: number; booked: number; passes: number }>();
    for (const r of rows) {
      const o = by.get(r.owner_name) ?? { owner: r.owner_name, replies: 0, booked: 0, passes: 0 };
      by.set(r.owner_name, { owner: o.owner, replies: o.replies + r.replies, booked: o.booked + r.meetings_booked, passes: o.passes + r.passes });
    }
    return [...by.values()].sort((a, b) => a.owner.localeCompare(b.owner));
  } catch {
    return null;
  }
}

export type OpenDeal = Pick<DealBoardRow, "deal_id" | "owner_name" | "next_action" | "next_due" | "days_overdue" | "next_message_step" | "next_message_on">;

/** Every active deal (for one owner, or everyone) with what it is waiting for. */
export async function openDeals(db: SupabaseClient, ownerId?: number): Promise<OpenDeal[] | null> {
  const board = () => db.rpc("deal_board", { owner: ownerId ?? null, only_active: true }, { count: "exact" });
  const { rows, error } = await readAll<OpenDeal>(
    () => board().select("deal_id").limit(1),
    (a, b) =>
      board().select("deal_id,owner_name,next_action,next_due,days_overdue,next_message_step,next_message_on").order("deal_id").range(a, b),
  );
  return error ? null : rows;
}

/** For each startup: how many of its deals were shared, and how many of those got a reply. */
export async function replyShare(db: SupabaseClient, startupIds: number[]): Promise<Map<number, { shared: number; replied: number }> | null> {
  const out = new Map(startupIds.map((id) => [id, { shared: 0, replied: 0 }]));
  if (!startupIds.length) return out;
  const board = () =>
    db.rpc("deal_board", { owner: null, only_active: false }, { count: "exact" }).in("startup_id", startupIds).not("first_shared_at", "is", null);
  const { rows, error } = await readAll<Pick<DealBoardRow, "startup_id" | "replied">>(
    () => board().select("deal_id").limit(1),
    (a, b) => board().select("deal_id,startup_id,replied").order("deal_id").range(a, b),
  );
  if (error) return null;
  for (const r of rows) {
    const s = out.get(r.startup_id);
    if (!s) continue;
    s.shared++;
    if (r.replied) s.replied++;
  }
  return out;
}
