import "server-only";

import { createAdminClient } from "@/server/integrations/supabase/admin";
import { getAllFounderFacts, getSidanaCodes } from "@/server/data/startup-facts";
import { dailyWork, openDeals, ownerWeek, replyShare } from "@/server/data/v1/graphs";
import { istToday } from "@/shared/lib/deal-sharing";
import { sectorGroup, stageLabel } from "@/shared/lib/sector-taxonomy";
import { parseRaise, raiseCr, resolveStartup } from "@/shared/lib/startup-facts";
import type { Startup } from "@/shared/types/db";
import { readAll } from "./deal-sharing";

/**
 * Light reads behind the admin graphs: whole lists with only the columns a graph needs, counted in the
 * page. A failed read returns null, and the graph says so instead of drawing zeros.
 */

export type { DailyWork } from "@/server/data/v1/graphs";

/** Days with any work in the last `days` days, by IST date. Days without work are left out. */
export const getDailyWork = (days = 90) => dailyWork(createAdminClient(), days);

/** The last 7 days by owner, like the daily report. */
export const getOwnerWeek = () => ownerWeek(createAdminClient());

/** Every active deal (for one owner, or everyone) with what it is waiting for. */
export const getOpenDeals = (ownerId?: number) => openDeals(createAdminClient(), ownerId);

/** For each of these startups: deals shared, and how many of those got a reply. */
export const getReplyShare = (startupIds: number[]) => replyShare(createAdminClient(), startupIds);

export interface StartupShape {
  id: number;
  name: string | null;
  sector: string | null;
  stage: string | null;
  status: string | null;
  bucket: string | null;
  ask_current_cr: number | null;
  revenue_inr_l: number | null;
  created_at: string | null;
}

export async function getStartupShapes(): Promise<StartupShape[] | null> {
  const admin = createAdminClient();
  const { rows, error } = await readAll<StartupShape>(
    () => admin.from("startups").select("id", { count: "exact", head: true }),
    (a, b) =>
      admin
        .from("startups")
        .select("id,name,sector,stage,status,bucket,ask_current_cr,revenue_inr_l,created_at")
        .order("id", { ascending: true })
        .range(a, b),
  );
  return error ? null : rows;
}

export interface InvestorShape {
  id: number;
  type: string | null;
  status: string | null;
  sectors: string[] | null;
  stage_pref: string[] | null;
  cheque_min_cr: number | null;
  cheque_max_cr: number | null;
  created_at: string | null;
}

export async function getInvestorShapes(): Promise<InvestorShape[] | null> {
  const admin = createAdminClient();
  const { rows, error } = await readAll<InvestorShape>(
    () => admin.from("investors").select("id", { count: "exact", head: true }),
    (a, b) =>
      admin
        .from("investors")
        .select("id,type,status,sectors,stage_pref,cheque_min_cr,cheque_max_cr,created_at")
        .order("id", { ascending: true })
        .range(a, b),
  );
  return error ? null : rows;
}

/** When every meeting is or was, and whether it was held. */
export async function getMeetingTimes(): Promise<{ scheduled_at: string | null; held: boolean | null }[] | null> {
  const admin = createAdminClient();
  const { rows, error } = await readAll<{ scheduled_at: string | null; held: boolean | null }>(
    () => admin.from("meetings").select("id", { count: "exact", head: true }),
    (a, b) => admin.from("meetings").select("id,scheduled_at,held").order("id", { ascending: true }).range(a, b),
  );
  return error ? null : rows;
}

export interface StartupFigure {
  id: number;
  name: string | null;
  /** The group its first matching sector belongs to ("Health"), not the typed text: that differs for nearly every startup. */
  sector: string | null;
  /** Its matching stage, by name. */
  stage: string | null;
  bucket: string | null;
  /** The raise in ₹ crore. */
  raise_cr: number | null;
  /** Yearly revenue in ₹ crore. */
  revenue_cr: number | null;
}

/** Every startup's raise, revenue, main sector and stage, with the founder's own values first. */
export async function getStartupFigures(): Promise<StartupFigure[] | null> {
  const admin = createAdminClient();
  const [{ rows, error }, facts, codes] = await Promise.all([
    readAll<Startup>(
      () => admin.from("startups").select("id", { count: "exact", head: true }),
      (a, b) =>
        admin
          .from("startups")
          .select("id,name,sector,subsector,stage,bucket,ask_as_written,ask_amount,ask_currency,ask_current_cr,revenue_inr_l")
          .order("id", { ascending: true })
          .range(a, b),
    ),
    getAllFounderFacts(),
    getSidanaCodes(),
  ]);
  if (error) return null;
  return rows.map((row) => {
    const s = resolveStartup(row, facts.get(row.id) ?? null, codes(row.id, row.name));
    const raise =
      s.ask_amount != null ? raiseCr({ currency: s.ask_currency === "USD" ? "USD" : "INR", amount: Number(s.ask_amount) }) : (s.ask_current_cr ?? raiseCr(parseRaise(s.ask_as_written)));
    return {
      id: s.id,
      name: s.name,
      sector: s.facts.sectorCodes.map(sectorGroup).find(Boolean) ?? null,
      stage: s.facts.stageCode ? stageLabel(s.facts.stageCode) : null,
      bucket: s.bucket,
      raise_cr: raise == null ? null : Number(raise),
      revenue_cr: s.revenue_inr_l == null ? null : Number(s.revenue_inr_l) / 100,
    };
  });
}

export interface ActivityShape {
  /** All actions ever, per portal ("all" is their sum). */
  counts: Record<"all" | "investor" | "founder" | "system" | "admin", number>;
  /** Every action of the last `days` days, by IST day. */
  recent: { day: string; portal: string; action: string }[];
}

/** Portal activity for the tab counts and the two graphs on its page. */
export async function getActivityShape(days: number): Promise<ActivityShape | null> {
  const admin = createAdminClient();
  const since = new Date(Date.parse(`${istToday(Date.now())}T00:00:00+05:30`) - (days - 1) * 86_400_000).toISOString();
  const PORTALS = ["investor", "founder", "system", "admin"] as const;
  const [recent, ...counts] = await Promise.all([
    readAll<{ portal: string; action: string; at: string }>(
      () => admin.from("portal_activity").select("id", { count: "exact", head: true }).gte("at", since),
      (a, b) => admin.from("portal_activity").select("id,portal,action,at").gte("at", since).order("id", { ascending: true }).range(a, b),
    ),
    ...PORTALS.map((p) => admin.from("portal_activity").select("id", { count: "exact", head: true }).eq("portal", p)),
  ]);
  if (recent.error || counts.some((c) => c.error)) return null;
  const [investor, founder, system, adminCount] = counts.map((c) => c.count ?? 0);
  return {
    counts: { all: investor + founder + system + adminCount, investor, founder, system, admin: adminCount },
    recent: recent.rows.map((r) => ({ day: istToday(Date.parse(r.at)), portal: r.portal, action: r.action })),
  };
}
