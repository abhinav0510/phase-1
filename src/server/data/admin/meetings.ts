import "server-only";

import { createAdminClient } from "@/server/integrations/supabase/admin";
import { type CalendarEvent, type IntroCall, toIntroCalls } from "@/shared/lib/intro-calls";
import type { Meeting } from "@/shared/types/db";
import { readAll } from "./deal-sharing";

export function flattenMeetingJoins(row: any): Meeting {
  const { startup, investor, ...rest } = row;
  return {
    ...rest,
    startup_name: rest.startup_name || (startup as any)?.name || null,
    investor_name: rest.investor_name || (investor as any)?.name || null,
  } as Meeting;
}

export async function getUpcomingMeetings(limit = 6): Promise<Meeting[]> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("meetings")
    .select("*, startup:startups(name), investor:investors(name)")
    .gte("scheduled_at", new Date().toISOString())
    .order("scheduled_at", { ascending: true })
    .limit(limit);
  return ((data ?? []) as any[]).map(flattenMeetingJoins);
}

export async function getRecentMeetings(limit = 8): Promise<Meeting[]> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("meetings")
    .select("*, startup:startups(name), investor:investors(name)")
    .order("scheduled_at", { ascending: false, nullsFirst: false })
    .limit(limit);
  return ((data ?? []) as any[]).map(flattenMeetingJoins);
}

export async function listMeetings(params: {
  page?: number;
  pageSize?: number;
  scope?: "upcoming" | "past" | "all";
}): Promise<{ rows: Meeting[]; total: number }> {
  const admin = createAdminClient();
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, params.pageSize ?? 25);
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  const nowIso = new Date().toISOString();

  let q = admin.from("meetings").select("*, startup:startups(name), investor:investors(name)", { count: "exact" });
  if (params.scope === "upcoming") {
    q = q
      .gte("scheduled_at", nowIso)
      .order("scheduled_at", { ascending: true });
  } else if (params.scope === "past") {
    q = q
      .lt("scheduled_at", nowIso)
      .order("scheduled_at", { ascending: false });
  } else {
    q = q.order("scheduled_at", { ascending: false, nullsFirst: false });
  }
  q = q.range(from, to);
  const { data, count: c } = await q;
  return { rows: ((data ?? []) as any[]).map(flattenMeetingJoins), total: c ?? 0 };
}

/** Every meeting from one moment up to another, earliest first (the calendar). Null when the read failed. */
export async function listMeetingsBetween(fromIso: string, toIso: string): Promise<Meeting[] | null> {
  const admin = createAdminClient();
  const { rows, error } = await readAll<any>(
    () => admin.from("meetings").select("id", { count: "exact", head: true }).gte("scheduled_at", fromIso).lt("scheduled_at", toIso),
    (a, b) =>
      admin
        .from("meetings")
        .select("*, startup:startups(name), investor:investors(name)")
        .gte("scheduled_at", fromIso)
        .lt("scheduled_at", toIso)
        .order("scheduled_at", { ascending: true })
        .order("id", { ascending: true })
        .range(a, b),
  );
  return error ? null : rows.map(flattenMeetingJoins);
}

/**
 * Calls with people we don't have as a startup or investor yet, earliest first. They are read
 * straight from the calendar copy, so they never count as meetings. Null when the read failed.
 */
export async function listIntroCalls(range: { from?: string; to?: string }): Promise<IntroCall[] | null> {
  const admin = createAdminClient();
  const within = (q: any) => {
    if (range.from) q = q.gte("start_at", range.from);
    if (range.to) q = q.lt("start_at", range.to);
    return q;
  };
  const [events, known] = await Promise.all([
    readAll<CalendarEvent>(
      () => within(admin.from("cal_events").select("ical_uid", { count: "exact", head: true })),
      (a, b) =>
        within(admin.from("cal_events").select("ical_uid, summary, start_at, status, meet_link, attendees"))
          .order("start_at", { ascending: true })
          .order("ical_uid", { ascending: true })
          .range(a, b),
    ),
    readAll<{ ical_uid: string }>(
      () => admin.from("meetings").select("id", { count: "exact", head: true }).not("ical_uid", "is", null),
      (a, b) => admin.from("meetings").select("ical_uid").not("ical_uid", "is", null).order("id", { ascending: true }).range(a, b),
    ),
  ]);
  if (events.error || known.error) return null;
  return toIntroCalls(events.rows, new Set(known.rows.map((m) => m.ical_uid)));
}
