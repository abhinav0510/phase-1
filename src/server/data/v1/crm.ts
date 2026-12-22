import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { DealBoardRow, InvestorSummary, StartupSummary } from "./numbers";

/**
 * The read-only CRM (DELIVERY-PHASES Phase 3, the agreed "Sidana CRM walkthrough" design): one tab per
 * group of Pilot sheet tabs, read from the database as of the last refresh. Counts that appear on more
 * than one screen come from the shared functions (deal_board, startup_summary, investor_summary,
 * daily_report), never from counting rows here. Nothing in this module writes.
 */

const fail = (what: string, e: { code?: string; message: string }) => new Error(`Could not read ${what}: ${e.code || e.message}`);

/** Strips characters that would break a PostgREST `or=` filter. */
export function searchTerm(q: string | undefined): string {
  return (q ?? "").replace(/[%,()*\\:"']/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

export interface Paged<T> {
  rows: T[];
  total: number;
}

// ---------------------------------------------------------------- Startups (STARTUPS, STARTUP_PROFILE, Founders Info)

export interface CrmStartupRow {
  id: number;
  name: string;
  sector: string | null;
  stage: string | null;
  bucket: string | null;
  owner_name: string | null;
  status: string | null;
  lifecycle_status: string | null;
  ask_as_written: string | null;
  revenue_note: string | null;
  pause_reason: string | null;
}

export interface CrmStartupQuery {
  /** active / paused / onboarding (lifecycle), or all. */
  view: "active" | "paused" | "onboarding" | "all";
  bucket?: string;
  owner?: string;
  search?: string;
  page: number;
  pageSize: number;
}

const STARTUP_LIST = "id,name,sector,stage,bucket,owner_name,status,lifecycle_status,ask_as_written,revenue_note,pause_reason";

export async function crmStartups(db: SupabaseClient, q: CrmStartupQuery): Promise<Paged<CrmStartupRow>> {
  let req = db.from("startups").select(STARTUP_LIST, { count: "exact" });
  if (q.view !== "all") req = req.eq("lifecycle_status", q.view);
  if (q.bucket) req = req.eq("bucket", q.bucket);
  if (q.owner) req = req.eq("owner_name", q.owner);
  const term = searchTerm(q.search);
  if (term) req = req.or(`name.ilike.*${term}*,sector.ilike.*${term}*`);
  const from = (q.page - 1) * q.pageSize;
  const res = await req.order("name").range(from, from + q.pageSize - 1);
  if (res.error) throw fail("startups", res.error);
  return { rows: (res.data ?? []) as CrmStartupRow[], total: res.count ?? 0 };
}

/** How many startups are active, paused and in total, for the filter chips. */
export async function crmStartupCounts(db: SupabaseClient): Promise<{ active: number; paused: number; onboarding: number; all: number }> {
  const count = async (lifecycle?: string) => {
    let req = db.from("startups").select("id", { count: "exact", head: true });
    if (lifecycle) req = req.eq("lifecycle_status", lifecycle);
    const res = await req;
    if (res.error) throw fail("startup counts", res.error);
    return res.count ?? 0;
  };
  const [active, paused, onboarding, all] = await Promise.all([count("active"), count("paused"), count("onboarding"), count()]);
  return { active, paused, onboarding, all };
}

/** Distinct owners on the startup list, for the owner filter. */
export async function crmStartupOwners(db: SupabaseClient): Promise<string[]> {
  const res = await db.from("startups").select("owner_name").not("owner_name", "is", null).limit(1000);
  if (res.error) throw fail("startup owners", res.error);
  return [...new Set(((res.data ?? []) as { owner_name: string }[]).map((r) => r.owner_name))].sort();
}

export interface CrmStartupDetail {
  startup: CrmStartupRow & {
    subsector: string | null;
    raise_inr_cr: number | null;
    runway_months: number | null;
    mandate_signed_on: string | null;
    mandate_closed_on: string | null;
    notes: string | null;
    updated_at: string | null;
    version?: number;
    owner_id?: number | null;
  };
  contacts: { founder_name: string | null; email: string | null; phone: string | null; location: string | null; is_primary: boolean | null }[];
  profile: {
    active: boolean | null;
    confirmed: string | null;
    sector_codes: string[] | null;
    business_model: string | null;
    stage_code: string | null;
    raise_cr: number | null;
    arr_cr: number | null;
    geography: string | null;
    review_flags: string | null;
  } | null;
  /** The pitch deck link investors get (the hourly deck sync keeps this copy equal to STARTUPS). */
  deckLink: string | null;
  summary: StartupSummary | null;
  deals: DealBoardRow[];
}

export async function crmStartup(db: SupabaseClient, id: number): Promise<CrmStartupDetail | null> {
  if (!Number.isInteger(id) || id <= 0) return null;
  const s = await db
    .from("startups")
    .select(`${STARTUP_LIST},subsector,raise_inr_cr,runway_months,mandate_signed_on,mandate_closed_on,notes,updated_at,version,owner_id`)
    .eq("id", id)
    .maybeSingle();
  if (s.error) throw fail("the startup", s.error);
  if (!s.data) return null;
  const [contacts, deck, profile, summary, deals] = await Promise.all([
    db.from("startup_contacts").select("founder_name,email,phone,location,is_primary").eq("startup_id", id).limit(10),
    db.from("startup_decks").select("deck_link").eq("startup_id", id).maybeSingle(),
    db.from("startup_match_profile")
      .select("active,confirmed,sector_codes,business_model,stage_code,raise_cr,arr_cr,geography,review_flags")
      .eq("startup_id", id).limit(1).maybeSingle(),
    db.rpc("startup_summary", { sid: id, view: "team" }),
    db.rpc("deal_board", { owner: null, only_active: false }).eq("startup_id", id)
      .order("last_contact_at", { ascending: false, nullsFirst: false }).limit(25),
  ]);
  if (contacts.error) throw fail("startup contacts", contacts.error);
  if (deck.error) throw fail("the pitch deck link", deck.error);
  if (profile.error) throw fail("the matching profile", profile.error);
  if (summary.error) throw fail("the startup summary", summary.error);
  if (deals.error) throw fail("the startup's deals", deals.error);
  return {
    startup: s.data as CrmStartupDetail["startup"],
    contacts: (contacts.data ?? []) as CrmStartupDetail["contacts"],
    deckLink: (deck.data as { deck_link: string | null } | null)?.deck_link ?? null,
    profile: (profile.data ?? null) as CrmStartupDetail["profile"],
    summary: (summary.data ?? null) as StartupSummary | null,
    deals: (deals.data ?? []) as DealBoardRow[],
  };
}

// ---------------------------------------------------------------- Investors (INVESTORS, INVESTOR_CRITERIA)

export interface CrmInvestorRow {
  id: number;
  name: string;
  contact_person: string | null;
  type: string | null;
  status: string | null;
  sectors: string[] | null;
  stage_pref: string[] | null;
  cheque_as_written: string | null;
  geography: string | null;
  do_not_contact: boolean | null;
  suppressed: boolean | null;
  last_contacted_on: string | null;
}

export type InvestorView = "all" | "active" | "paused" | "pending" | "dnc";

export interface CrmInvestorQuery {
  view: InvestorView;
  type?: string;
  search?: string;
  page: number;
  pageSize: number;
}

const INVESTOR_LIST =
  "id,name,contact_person,type,status,sectors,stage_pref,cheque_as_written,geography,do_not_contact,suppressed,last_contacted_on";

/** Do-not-contact: the flag or the status (the sheet uses both). */
const DNC_FILTER = "do_not_contact.is.true,status.eq.do_not_contact";

export async function crmInvestors(db: SupabaseClient, q: CrmInvestorQuery): Promise<Paged<CrmInvestorRow>> {
  let req = db.from("investors").select(INVESTOR_LIST, { count: "exact" });
  if (q.view === "dnc") req = req.or(DNC_FILTER);
  else if (q.view !== "all") req = req.eq("status", q.view);
  if (q.type) req = req.eq("type", q.type);
  const term = searchTerm(q.search);
  // A second or= would replace the do-not-contact one, so search narrows by name only in that view.
  if (term) req = q.view === "dnc" ? req.ilike("name", `*${term}*`) : req.or(`name.ilike.*${term}*,contact_person.ilike.*${term}*`);
  const from = (q.page - 1) * q.pageSize;
  const res = await req.order("name").range(from, from + q.pageSize - 1);
  if (res.error) throw fail("investors", res.error);
  return { rows: (res.data ?? []) as CrmInvestorRow[], total: res.count ?? 0 };
}

export async function crmInvestorCounts(db: SupabaseClient): Promise<Record<InvestorView, number>> {
  const views: InvestorView[] = ["all", "active", "paused", "pending", "dnc"];
  const counts = await Promise.all(
    views.map(async (v) => {
      let req = db.from("investors").select("id", { count: "exact", head: true });
      if (v === "dnc") req = req.or(DNC_FILTER);
      else if (v !== "all") req = req.eq("status", v);
      const res = await req;
      if (res.error) throw fail("investor counts", res.error);
      return res.count ?? 0;
    }),
  );
  return Object.fromEntries(views.map((v, i) => [v, counts[i]])) as Record<InvestorView, number>;
}

export interface CrmInvestorDetail {
  investor: CrmInvestorRow & {
    email: string | null;
    linkedin_url: string | null;
    cheque_min_cr: number | null;
    cheque_max_cr: number | null;
    suppressed_reason: string | null;
    thesis_call_on: string | null;
    contacted_by: string | null;
    why_line: string | null;
    notes: string | null;
    version?: number;
  };
  criteria: {
    status: string | null;
    sector_mode: string | null;
    sectors_in: string[] | null;
    sectors_excluded: string[] | null;
    models_in: string[] | null;
    models_excluded: string[] | null;
    stage_min: string | null;
    stage_max: string | null;
    cheque_min_cr: number | null;
    cheque_max_cr: number | null;
    arr_min_cr: number | null;
    revenue_required: boolean | null;
    women_only: boolean | null;
    geography_scope: string | null;
    thesis_summary: string | null;
    confidence: string | null;
    review_reason: string | null;
  } | null;
  contacts: { name: string | null; email: string | null; is_primary: boolean | null; status: string | null }[];
  summary: InvestorSummary | null;
  deals: DealBoardRow[];
}

export async function crmInvestor(db: SupabaseClient, id: number): Promise<CrmInvestorDetail | null> {
  if (!Number.isInteger(id) || id <= 0) return null;
  const v = await db
    .from("investors")
    .select(`${INVESTOR_LIST},email,linkedin_url,cheque_min_cr,cheque_max_cr,suppressed_reason,thesis_call_on,contacted_by,why_line,notes,version`)
    .eq("id", id)
    .maybeSingle();
  if (v.error) throw fail("the investor", v.error);
  if (!v.data) return null;
  const [criteria, contacts, summary, deals] = await Promise.all([
    db.from("investor_criteria")
      .select("status,sector_mode,sectors_in,sectors_excluded,models_in,models_excluded,stage_min,stage_max,cheque_min_cr,cheque_max_cr,arr_min_cr,revenue_required,women_only,geography_scope,thesis_summary,confidence,review_reason")
      .eq("investor_id", id).limit(1).maybeSingle(),
    db.from("investor_contacts").select("name,email,is_primary,status").eq("investor_id", id)
      .order("is_primary", { ascending: false }).limit(10),
    db.rpc("investor_summary", { iid: id }),
    db.rpc("deal_board", { owner: null, only_active: false }).eq("investor_id", id)
      .order("last_contact_at", { ascending: false, nullsFirst: false }).limit(25),
  ]);
  if (criteria.error) throw fail("the investor criteria", criteria.error);
  if (contacts.error) throw fail("investor contacts", contacts.error);
  if (summary.error) throw fail("the investor summary", summary.error);
  if (deals.error) throw fail("the investor's deals", deals.error);
  return {
    investor: v.data as CrmInvestorDetail["investor"],
    criteria: (criteria.data ?? null) as CrmInvestorDetail["criteria"],
    contacts: (contacts.data ?? []) as CrmInvestorDetail["contacts"],
    summary: (summary.data ?? null) as InvestorSummary | null,
    deals: (deals.data ?? []) as DealBoardRow[],
  };
}

// ---------------------------------------------------------------- Overview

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

export type DayTotals = Omit<DailyReportRow, "owner_id" | "owner_name">;

const ZERO: DayTotals = { first_emails: 0, followups: 0, replies: 0, passes: 0, meetings_booked: 0, meetings_held: 0 };

export function addTotals(rows: DailyReportRow[]): DayTotals {
  return rows.reduce<DayTotals>(
    (t, r) => ({
      first_emails: t.first_emails + (r.first_emails ?? 0),
      followups: t.followups + (r.followups ?? 0),
      replies: t.replies + (r.replies ?? 0),
      passes: t.passes + (r.passes ?? 0),
      meetings_booked: t.meetings_booked + (r.meetings_booked ?? 0),
      meetings_held: t.meetings_held + (r.meetings_held ?? 0),
    }),
    { ...ZERO },
  );
}

/** The last `days` IST dates, today first, as YYYY-MM-DD. */
export function istDays(days: number, now = new Date()): string[] {
  return Array.from({ length: days }, (_, i) =>
    new Date(now.getTime() - i * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }),
  );
}

export interface ActivityItem {
  id: number;
  at: string;
  kind: string;
  payload: Record<string, unknown> | null;
  deal_code: string | null;
  startup_name: string | null;
  investor_name: string | null;
}

export interface CrmOverview {
  today: DailyReportRow[];
  todayTotals: DayTotals;
  week: DayTotals;
  activity: ActivityItem[];
}

export async function crmOverview(db: SupabaseClient): Promise<CrmOverview> {
  const days = istDays(7);
  const [reports, events] = await Promise.all([
    Promise.all(
      days.map(async (d) => {
        const res = await db.rpc("daily_report", { on_day: d });
        if (res.error) throw fail("the daily report", res.error);
        return (res.data ?? []) as DailyReportRow[];
      }),
    ),
    db.from("deal_events").select("id,at,kind,payload,deal_id")
      .not("kind", "eq", "note")
      .order("at", { ascending: false }).limit(15),
  ]);
  if (events.error) throw fail("recent activity", events.error);
  const ev = (events.data ?? []) as { id: number; at: string; kind: string; payload: Record<string, unknown> | null; deal_id: number }[];
  const ids = [...new Set(ev.map((e) => e.deal_id))];
  const names = new Map<number, DealBoardRow>();
  if (ids.length) {
    const b = await db.rpc("deal_board", { owner: null, only_active: false }).in("deal_id", ids).limit(ids.length);
    if (b.error) throw fail("deal names", b.error);
    for (const r of (b.data ?? []) as DealBoardRow[]) names.set(r.deal_id, r);
  }
  return {
    today: reports[0],
    todayTotals: addTotals(reports[0]),
    week: addTotals(reports.flat()),
    activity: ev.map((e) => {
      const d = names.get(e.deal_id);
      return { id: e.id, at: e.at, kind: e.kind, payload: e.payload, deal_code: d?.deal_code ?? null, startup_name: d?.startup_name ?? null, investor_name: d?.investor_name ?? null };
    }),
  };
}

// ---------------------------------------------------------------- Follow-ups (FOLLOWUP_DIARY + what the deals owe)

export interface FollowupRow {
  id: number;
  due_date: string | null;
  kind: string | null;
  what_to_ask: string | null;
  status: string | null;
  startup_id: number | null;
  investor_id: number | null;
  deal_id: number | null;
}

export interface CrmFollowups {
  /** Rows from the FOLLOWUP_DIARY copy (empty until that tab is loaded). */
  diary: FollowupRow[];
  /** Active deals whose next action is due within the window, oldest first. */
  due: DealBoardRow[];
  dueTotal: number;
  /** Active deals with a follow-up email scheduled within the window. */
  emails: DealBoardRow[];
  emailsTotal: number;
}

export async function crmFollowups(db: SupabaseClient, opts: { until: string; ownerId?: number; limit: number }): Promise<CrmFollowups> {
  const board = () => db.rpc("deal_board", { owner: opts.ownerId ?? null, only_active: true }, { count: "exact" });
  const [diary, due, emails] = await Promise.all([
    db.from("followups").select("id,due_date,kind,what_to_ask,status,startup_id,investor_id,deal_id")
      .or("status.is.null,status.not.in.(done,cancelled)").order("due_date").limit(200),
    board().lte("next_due", opts.until).order("next_due").order("deal_id").limit(opts.limit),
    board().not("next_message_on", "is", null).lte("next_message_on", opts.until).order("next_message_on").order("deal_id").limit(opts.limit),
  ]);
  if (diary.error) throw fail("follow-ups", diary.error);
  if (due.error) throw fail("deals due", due.error);
  if (emails.error) throw fail("scheduled emails", emails.error);
  return {
    diary: (diary.data ?? []) as FollowupRow[],
    due: (due.data ?? []) as DealBoardRow[],
    dueTotal: due.count ?? 0,
    emails: (emails.data ?? []) as DealBoardRow[],
    emailsTotal: emails.count ?? 0,
  };
}

// ---------------------------------------------------------------- Deal Ops (DEAL_OPS)

export interface DocRequestRow {
  id: number;
  startup_id: number | null;
  investor_id: number | null;
  item: string | null;
  kind: string | null;
  asked_on: string | null;
  chases: number | null;
  status: string | null;
  sent_on: string | null;
  notes: string | null;
}

export async function crmDocRequests(db: SupabaseClient): Promise<DocRequestRow[]> {
  const res = await db.from("doc_requests")
    .select("id,startup_id,investor_id,item,kind,asked_on,chases,status,sent_on,notes")
    .order("asked_on", { ascending: false, nullsFirst: false }).limit(300);
  if (res.error) throw fail("document requests", res.error);
  return (res.data ?? []) as DocRequestRow[];
}

/** Names for ids shown in a table, so rows read "Startup × Investor" instead of numbers. */
export async function crmNames(db: SupabaseClient, startupIds: number[], investorIds: number[]): Promise<{ startups: Map<number, string>; investors: Map<number, string> }> {
  const pick = async (table: "startups" | "investors", ids: number[]) => {
    const uniq = [...new Set(ids.filter((n) => Number.isInteger(n)))];
    if (!uniq.length) return new Map<number, string>();
    const res = await db.from(table).select("id,name").in("id", uniq).limit(uniq.length);
    if (res.error) throw fail(`${table} names`, res.error);
    return new Map(((res.data ?? []) as { id: number; name: string }[]).map((r) => [r.id, r.name]));
  };
  const [startups, investors] = await Promise.all([pick("startups", startupIds), pick("investors", investorIds)]);
  return { startups, investors };
}

// ---------------------------------------------------------------- Settings (CONFIG, TEMPLATES)

export interface CrmSettings {
  config: { key: string; value: unknown; description: string | null; updated_at: string | null }[];
  workflows: { workflow: string; label: string | null; enabled: boolean | null; paused_reason: string | null; schedule_note: string | null }[];
  templates: { key: string; subject: string | null; body_html: string | null; notes: string | null; version: number | null; updated_at: string | null }[];
}

export async function crmSettings(db: SupabaseClient): Promise<CrmSettings> {
  const [config, workflows, templates] = await Promise.all([
    db.from("app_config").select("key,value,description,updated_at").order("key"),
    db.from("workflow_controls").select("workflow,label,enabled,paused_reason,schedule_note").order("workflow"),
    db.from("email_templates").select("key,subject,body_html,notes,version,updated_at").order("key"),
  ]);
  if (config.error) throw fail("settings", config.error);
  if (workflows.error) throw fail("workflow controls", workflows.error);
  if (templates.error) throw fail("email templates", templates.error);
  return {
    config: (config.data ?? []) as CrmSettings["config"],
    workflows: (workflows.data ?? []) as CrmSettings["workflows"],
    templates: (templates.data ?? []) as CrmSettings["templates"],
  };
}

/** The pause switch as copied into the database at the last refresh (the live switch is CONFIG!B19). */
export async function crmPauseCopy(db: SupabaseClient): Promise<boolean | null> {
  const res = await db.from("app_config").select("value").eq("key", "global_pause").maybeSingle();
  if (res.error) throw fail("the pause setting", res.error);
  const v = (res.data as { value: unknown } | null)?.value;
  return v === true || v === "true" ? true : v === false || v === "false" ? false : null;
}

// ---------------------------------------------------------------- Search across the CRM

export interface CrmSearch {
  startups: CrmStartupRow[];
  investors: CrmInvestorRow[];
  deals: DealBoardRow[];
}

export async function crmSearch(db: SupabaseClient, q: string | undefined): Promise<CrmSearch> {
  const term = searchTerm(q);
  if (term.length < 2) return { startups: [], investors: [], deals: [] };
  const [startups, investors, deals] = await Promise.all([
    crmStartups(db, { view: "all", search: term, page: 1, pageSize: 10 }),
    crmInvestors(db, { view: "all", search: term, page: 1, pageSize: 10 }),
    db.rpc("deal_board", { owner: null, only_active: false })
      .or(`startup_name.ilike.*${term}*,investor_name.ilike.*${term}*,deal_code.ilike.*${term}*`)
      .order("is_active", { ascending: false }).order("last_contact_at", { ascending: false, nullsFirst: false }).limit(15),
  ]);
  if (deals.error) throw fail("deals", deals.error);
  return { startups: startups.rows, investors: investors.rows, deals: (deals.data ?? []) as DealBoardRow[] };
}
