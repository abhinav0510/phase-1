import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  changedByLabel,
  changedFields,
  type CrmEditAccess,
  type CrmHistoryEntry,
  type CrmSettingRow,
  type SettingKind,
} from "@/shared/lib/crm-edit";
import { draftToForm, type StartupDraftRow } from "@/shared/lib/startup-draft";

export type { CrmEditAccess, CrmHistoryEntry, CrmSettingRow };

/**
 * Reads for editing in the CRM: who may change what, the settings with their rules, and the change
 * history. The writes themselves go through the database functions (crm_set_setting, crm_update_*),
 * called from the CRM server actions.
 */

const fail = (what: string, e: { code?: string; message: string }) => new Error(`Could not read ${what}: ${e.code || e.message}`);

export const NO_EDITING: CrmEditAccess = { on: false, records: false, caps: false, pause: false, aboveSafe: false, onboard: false, templates: false };

export async function crmEditAccess(db: SupabaseClient, authId: string): Promise<CrmEditAccess> {
  const [flag, member] = await Promise.all([
    db.from("app_config").select("value").eq("key", "crm_editing").maybeSingle(),
    db.from("team_members").select("id,is_super_admin,active").eq("user_id", authId).maybeSingle(),
  ]);
  if (flag.error) throw fail("the editing switch", flag.error);
  if (member.error) throw fail("your team record", member.error);
  const on = (flag.data as { value: unknown } | null)?.value === true;
  const m = member.data as { id: number; is_super_admin: boolean; active: boolean } | null;
  if (!m || m.active === false) return { ...NO_EDITING, on };
  if (m.is_super_admin) return { on, records: true, caps: true, pause: true, aboveSafe: true, onboard: true, templates: true };
  const perms = await db.from("team_permissions").select("permission_key").eq("member_id", m.id);
  if (perms.error) throw fail("your permissions", perms.error);
  const has = new Set(((perms.data ?? []) as { permission_key: string }[]).map((p) => p.permission_key));
  return { on, records: has.has("records.edit"), caps: has.has("controls.caps"), pause: has.has("controls.pause"), aboveSafe: has.has("controls.caps_above_safe"), onboard: has.has("startups.onboard"), templates: has.has("templates.edit") };
}

/** Every setting the CRM can change, in screen order, with its current value. */
export async function crmSettingRows(db: SupabaseClient): Promise<CrmSettingRow[]> {
  const [rules, config] = await Promise.all([
    db.from("setting_rules").select("key,sheet_key,kind,min_value,max_value,is_cap,permission,used_by,grp,sort,label,help").order("sort"),
    db.from("app_config").select("key,value,updated_at"),
  ]);
  if (rules.error) throw fail("the setting rules", rules.error);
  if (config.error) throw fail("settings", config.error);
  const byKey = new Map(((config.data ?? []) as { key: string; value: unknown; updated_at: string | null }[]).map((c) => [c.key, c]));
  type Rule = {
    key: string; sheet_key: string | null; kind: SettingKind; min_value: number | null; max_value: number | null; is_cap: boolean;
    permission: string; used_by: string; grp: string; label: string; help: string | null;
  };
  return ((rules.data ?? []) as Rule[]).map((r) => ({
    key: r.key, sheetKey: r.sheet_key, kind: r.kind, min: r.min_value, max: r.max_value, isCap: r.is_cap,
    permission: r.permission, usedBy: r.used_by, group: r.grp, label: r.label, help: r.help,
    value: byKey.get(r.key)?.value ?? null, updatedAt: byKey.get(r.key)?.updated_at ?? null,
  }));
}

/** The latest changes to one record (or, for app_config, to any setting), newest first. */
export async function crmHistory(db: SupabaseClient, table: "startups" | "investors" | "deals" | "app_config", rowId?: string, limit = 10): Promise<CrmHistoryEntry[]> {
  let req = db.from("audit_log").select("row_id,changed_by,changed_at,old_row,new_row").eq("table_name", table).eq("op", "update");
  if (rowId) req = req.eq("row_id", rowId);
  const res = await req.order("changed_at", { ascending: false }).limit(limit * 3);
  if (res.error) throw fail("the change history", res.error);
  type Row = { row_id: string; changed_by: string | null; changed_at: string; old_row: Record<string, unknown> | null; new_row: Record<string, unknown> | null };
  const rows = (res.data ?? []) as Row[];
  const ids = [...new Set(rows.map((r) => r.changed_by ?? "").map((c) => c.replace(/^crm:/, "")).filter((c) => c.startsWith("user:")).map((c) => c.slice(5)))];
  const names: Record<string, string> = {};
  if (ids.length) {
    const m = await db.from("team_members").select("user_id,display_name").in("user_id", ids);
    if (m.error) throw fail("team names", m.error);
    for (const t of (m.data ?? []) as { user_id: string; display_name: string }[]) names[t.user_id] = t.display_name;
  }
  return rows
    .map((r) => ({ at: r.changed_at, by: changedByLabel(r.changed_by, names), rowId: r.row_id, changes: changedFields(r.old_row, r.new_row) }))
    .filter((e) => e.changes.length > 0)
    .slice(0, limit);
}

/** Active team members who can own a startup (they have a sending mailbox), for the owner picker. */
export async function crmTeam(db: SupabaseClient): Promise<{ id: number; name: string }[]> {
  const res = await db.from("team_members").select("id,display_name,active").eq("owns_startups", true).order("display_name");
  if (res.error) throw fail("the team", res.error);
  return ((res.data ?? []) as { id: number; display_name: string; active: boolean }[]).filter((t) => t.active !== false).map((t) => ({ id: t.id, name: t.display_name }));
}

// ---------------------------------------------------------------- Drafts of a new startup (0021)

type DraftDbRow = { id: number; version: number; step: number; data: unknown; created_by: string; updated_by: string; created_at: string; updated_at: string };

async function draftRows(db: SupabaseClient, rows: DraftDbRow[]): Promise<StartupDraftRow[]> {
  const ids = [...new Set(rows.flatMap((r) => [r.created_by, r.updated_by]))];
  const names = new Map<string, string>();
  if (ids.length) {
    const tm = await db.from("team_members").select("user_id,display_name").in("user_id", ids);
    if (tm.error) throw fail("the team", tm.error);
    for (const t of (tm.data ?? []) as { user_id: string; display_name: string }[]) names.set(t.user_id, t.display_name);
  }
  const who = (id: string) => names.get(id) ?? "Someone on the team";
  return rows.map((r) => ({
    id: r.id, version: r.version, step: r.step, form: draftToForm(r.data),
    createdBy: who(r.created_by), updatedBy: who(r.updated_by), createdAt: r.created_at, updatedAt: r.updated_at,
  }));
}

const DRAFT_COLS = "id,version,step,data,created_by,updated_by,created_at,updated_at";

/** Drafts still open (not used to create a startup, not discarded), last saved first. */
export async function crmStartupDrafts(db: SupabaseClient): Promise<StartupDraftRow[]> {
  const res = await db.from("startup_drafts").select(DRAFT_COLS).is("finished_at", null).is("discarded_at", null).order("updated_at", { ascending: false }).limit(100);
  if (res.error) throw fail("the drafts", res.error);
  return draftRows(db, (res.data ?? []) as DraftDbRow[]);
}

/** One open draft, or null when it is gone, used or discarded. */
export async function crmStartupDraft(db: SupabaseClient, id: number): Promise<StartupDraftRow | null> {
  const res = await db.from("startup_drafts").select(DRAFT_COLS).eq("id", id).is("finished_at", null).is("discarded_at", null).maybeSingle();
  if (res.error) throw fail("the draft", res.error);
  return res.data ? (await draftRows(db, [res.data as DraftDbRow]))[0] : null;
}
