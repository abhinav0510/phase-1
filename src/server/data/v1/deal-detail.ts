import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { DealBoardRow } from "./numbers";

/**
 * One deal for the CRM deal page, read-only (DELIVERY-PHASES Phase 3). The headline numbers come
 * from the shared deal_board function, so they match the Deals board exactly; the rest is the deal's
 * own rows: its emails (scheduled and sent), its timeline, the actual Gmail thread as the mail log
 * recorded it, and any meetings between the startup and the investor. Team only.
 */
export interface DealRecord {
  match_type: string | null;
  channel: string | null;
  current_stage: string | null;
  response_kind: string | null;
  response_text: string | null;
  pass_reason: string | null;
  committed_cr: number | null;
  pause_reason: string | null;
  notes: string | null;
  updated_at: string;
  version?: number;
}

export interface DealContact {
  name: string | null;
  email: string;
  cc_emails: string[];
  linkedin_url: string | null;
  is_primary: boolean;
  status: string;
}

export interface DealMessage {
  id: number;
  step: string;
  status: string;
  scheduled_for: string | null;
  sent_at: string | null;
  thread_id: string | null;
  hold_reason: string | null;
  error: string | null;
}

export interface DealEvent {
  id: number;
  at: string;
  kind: string;
  actor: string;
  payload: Record<string, unknown>;
}

export interface DealMail {
  thread_id: string;
  sent_at: string;
  mailbox: string | null;
  from_email: string | null;
  subject: string | null;
  snippet: string | null;
  reply_kind: string | null;
  reply_gist: string | null;
}

export interface DealMeeting {
  id: number;
  scheduled_at: string | null;
  held: boolean | null;
  status: string | null;
  duration_min: number | null;
  meet_link: string | null;
  notes: string | null;
  investor_name: string | null;
}

export interface DealDetail {
  board: DealBoardRow;
  record: DealRecord;
  contacts: DealContact[];
  messages: DealMessage[];
  events: DealEvent[];
  mail: DealMail[];
  meetings: DealMeeting[];
}

/** How many mail-log rows to show; a deal's thread is normally 1–8 emails. */
const MAIL_LIMIT = 100;

const fail = (what: string, e: { code?: string; message?: string }) =>
  new Error(`Could not read the deal's ${what}: ${e.code || e.message}`);

/** The deal with this code (e.g. "D10338"), or null when there is none. */
export async function dealDetail(db: SupabaseClient, dealCode: string): Promise<DealDetail | null> {
  const code = dealCode.trim().toUpperCase();
  if (!/^D\d{1,7}$/.test(code)) return null;

  const boardRes = await db.rpc("deal_board", { owner: null, only_active: false }).eq("deal_code", code).maybeSingle();
  if (boardRes.error) throw fail("summary", boardRes.error);
  const board = boardRes.data as DealBoardRow | null;
  if (!board) return null;

  const [recordRes, contactsRes, messagesRes, eventsRes, meetingsRes] = await Promise.all([
    db.from("deals")
      .select("match_type,channel,current_stage,response_kind,response_text,pass_reason,committed_cr,pause_reason,notes,updated_at,version")
      .eq("id", board.deal_id).single(),
    db.from("investor_contacts")
      .select("name,email,cc_emails,linkedin_url,is_primary,status")
      .eq("investor_id", board.investor_id)
      .order("is_primary", { ascending: false }).order("id").limit(5),
    db.from("deal_messages")
      .select("id,step,status,scheduled_for,sent_at,thread_id,hold_reason,error")
      .eq("deal_id", board.deal_id)
      .order("sent_at", { ascending: true, nullsFirst: false }).order("scheduled_for", { ascending: true }),
    db.from("deal_events")
      .select("id,at,kind,actor,payload")
      .eq("deal_id", board.deal_id)
      .order("at", { ascending: true }).order("id", { ascending: true }),
    db.from("meetings")
      .select("id,scheduled_at,held,status,duration_min,meet_link,notes,investor_name")
      .eq("startup_id", board.startup_id).eq("investor_id", board.investor_id)
      .order("scheduled_at", { ascending: false }).limit(20),
  ]);
  if (recordRes.error) throw fail("record", recordRes.error);
  if (contactsRes.error) throw fail("contacts", contactsRes.error);
  if (messagesRes.error) throw fail("emails", messagesRes.error);
  if (eventsRes.error) throw fail("timeline", eventsRes.error);
  if (meetingsRes.error) throw fail("meetings", meetingsRes.error);

  const messages = (messagesRes.data ?? []) as DealMessage[];
  const threads = [...new Set(messages.map((m) => m.thread_id).filter((t): t is string => !!t))];
  let mail: DealMail[] = [];
  if (threads.length) {
    const mailRes = await db.from("mail_log")
      .select("thread_id,sent_at,mailbox,from_email,subject,snippet,reply_kind,reply_gist")
      .in("thread_id", threads)
      .order("sent_at", { ascending: true }).limit(MAIL_LIMIT);
    if (mailRes.error) throw fail("mail log", mailRes.error);
    mail = (mailRes.data ?? []) as DealMail[];
  }

  return {
    board,
    record: recordRes.data as DealRecord,
    contacts: (contactsRes.data ?? []) as DealContact[],
    messages,
    events: (eventsRes.data ?? []) as DealEvent[],
    mail,
    meetings: (meetingsRes.data ?? []) as DealMeeting[],
  };
}
