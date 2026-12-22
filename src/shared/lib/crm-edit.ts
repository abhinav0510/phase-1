/**
 * Editing in the CRM (FINAL-SHIFT-DESIGN.md §3): the rules the screens share with the server.
 * The database functions (crm_set_setting, crm_update_*) do the real checks; this turns their
 * answers into plain words and lists what an edit changed.
 */

export type CrmEditResult = { ok: true; notice?: string } | { ok: false; error: string; conflict?: boolean };

/** The database's answer as one plain sentence for the person who pressed Save. */
export function crmEditError(message: string | null | undefined): { error: string; conflict: boolean } {
  const m = (message ?? "").trim();
  const rest = (prefix: string) => m.slice(prefix.length).trim();
  if (m.startsWith("editing_off:")) {
    return { error: "Editing in the CRM is not switched on yet. Make the change in the Pilot sheet.", conflict: false };
  }
  if (m.startsWith("not_allowed:")) return { error: `Not allowed: ${rest("not_allowed:")}.`, conflict: false };
  if (m.startsWith("conflict:")) {
    return { error: `Someone else saved first: ${rest("conflict:").replace(/;\s*reload and try again$/, "")}. Reload to see their change, then try again.`, conflict: true };
  }
  if (m.startsWith("invalid:")) return { error: cap(rest("invalid:")) + ".", conflict: false };
  if (m.startsWith("not_in_sheet:")) return { error: cap(rest("not_in_sheet:")) + ". Nothing was saved.", conflict: false };
  if (m.startsWith("not_editable:")) return { error: cap(rest("not_editable:")) + ".", conflict: false };
  if (m.startsWith("not_found:")) return { error: "This record no longer exists. Reload the page.", conflict: false };
  if (m.startsWith("unknown_setting:")) return { error: cap(rest("unknown_setting:")) + ".", conflict: false };
  return { error: "Could not save. Nothing was changed; try again in a minute.", conflict: false };
}

function cap(s: string) {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

/** Fields people can change in the CRM, with their names on screen. Others never show in the history. */
export const FIELD_LABEL: Record<string, string> = {
  lifecycle_status: "Status",
  pause_reason: "Pause reason",
  bucket: "Bucket",
  owner_name: "Owner",
  notes: "Notes",
  status: "Status",
  do_not_contact: "Do not contact",
  contact_person: "Contact person",
  deck_link: "Pitch deck link",
  next_action: "Next action",
  next_due: "Next due",
  is_paused: "Paused",
  value: "Value",
};

export type HistoryChange = { field: string; from: string; to: string };

function text(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (Array.isArray(v)) return v.length ? v.join(", ") : "—";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

/** What an audit-log entry changed, limited to the fields people edit. */
export function changedFields(oldRow: Record<string, unknown> | null, newRow: Record<string, unknown> | null): HistoryChange[] {
  if (!oldRow || !newRow) return [];
  return Object.keys(FIELD_LABEL)
    .filter((k) => k in newRow && JSON.stringify(oldRow[k] ?? null) !== JSON.stringify(newRow[k] ?? null))
    .map((k) => ({ field: FIELD_LABEL[k], from: text(oldRow[k]), to: text(newRow[k]) }));
}

/** Who made a change, from the audit log's changed_by ("user:<id>", "sheet-loader", "n8n" ...). */
export function changedByLabel(changedBy: string | null | undefined, names: Record<string, string>): string {
  const c = changedBy ?? "";
  if (c.startsWith("user:")) return names[c.slice(5)] ?? "A team member";
  if (c === "sheet-loader") return "Sheet refresh";
  if (c.startsWith("crm:")) return changedByLabel(c.slice(4), names);
  if (c === "" || c.startsWith("db:")) return "System";
  return c;
}

/** A setting's value as an input shows it, and back. */
export type SettingKind = "switch" | "int" | "list" | "text" | "gaps";

export function settingToInput(kind: SettingKind, v: unknown): string {
  if (kind === "list" || kind === "gaps") return Array.isArray(v) ? v.join(", ") : "";
  if (kind === "switch") return v === true ? "on" : "off";
  return v === null || v === undefined ? "" : String(v);
}

export function inputToSetting(kind: SettingKind, raw: string): { ok: true; value: unknown } | { ok: false; error: string } {
  const s = raw.trim();
  if (kind === "switch") return { ok: true, value: s === "on" };
  if (kind === "int") {
    if (!/^\d+$/.test(s)) return { ok: false, error: "Enter a whole number." };
    return { ok: true, value: Number(s) };
  }
  if (kind === "list") return { ok: true, value: s ? s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean) : [] };
  if (kind === "gaps") {
    const parts = s.split(/[,\s]+/).filter(Boolean);
    if (parts.length !== 3 || parts.some((p) => !/^\d+$/.test(p))) {
      return { ok: false, error: "Enter three day counts from the first email, like 2, 6, 10." };
    }
    return { ok: true, value: parts.map(Number) };
  }
  return { ok: true, value: s };
}

/** The list settings that hold names. They are picked from the real records, never typed. */
export type NameKind = "startups" | "investors";
export interface NameRow {
  id: number;
  name: string;
  note?: string;
}
export const NAME_LISTS: Record<string, NameKind> = {
  manual_startups: "startups",
  digest_exclude_startups: "startups",
  blocked_investors: "investors",
  digest_investors: "investors",
  digest_no_fu: "investors",
};

/** The workflows read these lists as names separated by commas, so a name with a comma would be split in two. */
export const fitsNameList = (name: string) => !name.includes(",");

/** Why a list of names can't be saved, or null when every name is a real record. */
export function nameListProblem(kind: NameKind, names: string[], real: Iterable<string>): string | null {
  const known = new Set(real);
  const one = kind === "startups" ? "startup" : "investor";
  const wrong = names.filter((n) => !known.has(n));
  if (wrong.length) return `${wrong.join(", ")}: no ${one} has this exact name. Remove it, then pick the ${one} from the list.`;
  const comma = names.find((n) => !fitsNameList(n));
  return comma ? `${comma} has a comma in its name, so the workflows can't read it in this list.` : null;
}

/** What the signed-in person may change. `on` is app_config crm_editing (off until the shift day). */
export interface CrmEditAccess {
  on: boolean;
  records: boolean;
  caps: boolean;
  pause: boolean;
  aboveSafe: boolean;
  /** startups.onboard: add a new startup and create its founder login. */
  onboard: boolean;
  /** templates.edit: change the email templates the workflows send. */
  templates: boolean;
}

export interface CrmSettingRow {
  key: string;
  sheetKey: string | null;
  kind: SettingKind;
  min: number | null;
  max: number | null;
  isCap: boolean;
  permission: string;
  usedBy: string;
  group: string;
  label: string;
  help: string | null;
  value: unknown;
  updatedAt: string | null;
}

export interface CrmHistoryEntry {
  at: string;
  by: string;
  rowId: string;
  changes: HistoryChange[];
}

/** May this person change this setting? (The database checks again.) */
export function canChangeSetting(a: CrmEditAccess, permission: string): boolean {
  if (!a.on) return false;
  if (permission === "controls.pause") return a.pause;
  if (permission === "controls.caps") return a.caps;
  if (permission === "records.edit") return a.records;
  return false;
}
