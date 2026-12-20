"use client";

import { useState, useTransition } from "react";
import {
  canChangeSetting,
  inputToSetting,
  settingToInput,
  type CrmEditAccess,
  type CrmEditResult,
  type CrmHistoryEntry,
  type CrmSettingRow,
} from "@/shared/lib/crm-edit";
import { createStartupLogin, saveCrmDeal, saveCrmInvestor, saveCrmSetting, saveCrmStartup } from "./actions";

/**
 * The CRM's edit screens (shown only once editing is switched on). Every save goes through a server
 * action and a database function that checks permission and version; after a save the page reloads
 * (a full load: Next.js client navigation can drop clicks in the CRM, see the tab links).
 */

const INPUT = "w-full rounded-lg border border-navy-200 px-3 py-2 text-sm outline-none focus:border-navy-500 disabled:bg-navy-50";
const BUTTON = "rounded-lg bg-navy-800 px-3 py-2 text-sm font-medium text-white hover:bg-navy-700 disabled:opacity-50";

function useSave() {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const run = (save: () => Promise<CrmEditResult>) =>
    start(async () => {
      setError(null);
      const r = await save();
      if (r.ok) {
        if (r.notice) setNotice(r.notice); // the person reads it, then reloads
        else window.location.reload();
        return;
      }
      setError(r.error);
      setConflict(!!r.conflict);
    });
  return { pending, error, conflict, notice, run, setError };
}

function Problem({ error, conflict }: { error: string | null; conflict: boolean }) {
  if (!error) return null;
  return (
    <p role="alert" data-edit-error className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
      {error}
      {conflict ? (
        <button type="button" className="ml-2 underline" onClick={() => window.location.reload()}>
          Reload
        </button>
      ) : null}
    </p>
  );
}

function Notice({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <p role="status" data-edit-notice className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
      {text}
      <button type="button" className="ml-2 underline" onClick={() => window.location.reload()}>
        OK
      </button>
    </p>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-navy-600">{label}</span>
      {children}
    </label>
  );
}

// ---------------------------------------------------------------- Settings

function SettingInput({ row, access }: { row: CrmSettingRow; access: CrmEditAccess }) {
  const initial = settingToInput(row.kind, row.value);
  const [v, setV] = useState(initial);
  const { pending, error, conflict, run, setError } = useSave();
  const allowed = canChangeSetting(access, row.permission);
  const changed = v !== initial;
  const save = () => {
    const parsed = inputToSetting(row.kind, v);
    if (!parsed.ok) return setError(parsed.error);
    if (row.key === "global_pause" && !window.confirm(parsed.value ? "Pause all deal sharing now?" : "Resume deal sharing now?")) return;
    run(() => saveCrmSetting({ key: row.key, value: parsed.value, expected: row.updatedAt }));
  };
  return (
    <div className="space-y-1.5" data-setting={row.key}>
      <div className="flex items-start gap-2">
        {row.kind === "switch" ? (
          <select className={INPUT} value={v} onChange={(e) => setV(e.target.value)} disabled={!allowed || pending} aria-label={row.label}>
            <option value="off">{row.key === "global_pause" ? "Sharing on" : "Off"}</option>
            <option value="on">{row.key === "global_pause" ? "Paused" : "On"}</option>
          </select>
        ) : row.kind === "list" ? (
          <textarea className={`${INPUT} min-h-[64px]`} value={v} onChange={(e) => setV(e.target.value)} disabled={!allowed || pending}
            aria-label={row.label} placeholder="Names, separated by commas" />
        ) : (
          <input className={INPUT} value={v} onChange={(e) => setV(e.target.value)} disabled={!allowed || pending} aria-label={row.label}
            inputMode={row.kind === "int" ? "numeric" : undefined} placeholder={row.kind === "gaps" ? "2, 6, 10" : undefined} />
        )}
        {allowed ? (
          <button type="button" className={BUTTON} disabled={!changed || pending} onClick={save}>
            {pending ? "Saving…" : "Save"}
          </button>
        ) : null}
      </div>
      <Problem error={error} conflict={conflict} />
    </div>
  );
}

export function SettingsEditor({ rows, access }: { rows: CrmSettingRow[]; access: CrmEditAccess }) {
  const groups = [...new Set(rows.map((r) => r.group))];
  return (
    <div className="divide-y divide-navy-100" data-settings-editor>
      {groups.map((g) => (
        <section key={g} className="space-y-3 p-5">
          <h3 className="text-sm font-semibold text-navy-800">{g}</h3>
          {rows
            .filter((r) => r.group === g)
            .map((r) => (
              <div key={r.key} className="grid gap-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                <div>
                  <div className="text-sm font-medium text-navy-800">{r.label}</div>
                  {r.help ? <div className="text-xs text-navy-500">{r.help}</div> : null}
                  <div className="mt-0.5 text-[11px] text-navy-400">
                    Used by {r.usedBy}
                    {r.sheetKey ? ` · sheet CONFIG ${r.sheetKey}` : " · set in the workflow today"}
                    {r.min !== null && r.max !== null && r.kind !== "gaps" ? ` · ${r.min}–${r.max}` : ""}
                  </div>
                </div>
                <SettingInput row={r} access={access} />
              </div>
            ))}
        </section>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- History

export function History({ entries, rowLabels }: { entries: CrmHistoryEntry[]; rowLabels?: Record<string, string> }) {
  if (entries.length === 0) return <p className="text-sm text-navy-500">No changes recorded yet.</p>;
  const fmt = (at: string) => new Date(at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
  return (
    <ul className="space-y-2 text-sm" data-history>
      {entries.map((e, i) => (
        <li key={i} className="rounded-lg border border-navy-100 px-3 py-2">
          <div className="text-xs text-navy-500">
            {fmt(e.at)} IST · {e.by}
            {rowLabels ? ` · ${rowLabels[e.rowId] ?? e.rowId}` : ""}
          </div>
          {e.changes.map((c, j) => (
            <div key={j} className="text-navy-700">
              <span className="font-medium">{c.field}</span>: <span className="text-navy-400 line-through">{c.from}</span> → {c.to}
            </div>
          ))}
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------- Records

/** Only the fields that differ from what was loaded are sent, so two people editing different fields don't clash. */
function diff<T extends Record<string, unknown>>(before: T, after: T): Partial<T> {
  const out: Partial<T> = {};
  for (const k of Object.keys(after) as (keyof T)[]) if (after[k] !== before[k]) out[k] = after[k];
  return out;
}

function EditBox({ title, children, footer }: { title: string; children: React.ReactNode; footer: React.ReactNode }) {
  return (
    <details className="rounded-xl border border-navy-200 bg-white" data-edit-box>
      <summary className="cursor-pointer select-none px-4 py-2.5 text-sm font-medium text-navy-800">{title}</summary>
      <div className="space-y-3 border-t border-navy-100 p-4">
        {children}
        {footer}
      </div>
    </details>
  );
}

export function StartupEdit(props: {
  id: number;
  version: number;
  current: { lifecycle_status: string | null; pause_reason: string | null; bucket: string | null; owner_id: number | null; notes: string | null; deck_link: string | null };
  team: { id: number; name: string }[];
}) {
  const start = {
    lifecycle_status: props.current.lifecycle_status ?? "active",
    pause_reason: props.current.pause_reason ?? "",
    bucket: props.current.bucket ?? "UNASSIGNED",
    owner_id: props.current.owner_id ?? 0,
    notes: props.current.notes ?? "",
    deck_link: props.current.deck_link ?? "",
  };
  const [f, setF] = useState(start);
  const { pending, error, conflict, notice, run } = useSave();
  const changes = diff(start, f);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF({ ...f, [k]: v });
  return (
    <EditBox
      title="Edit this startup"
      footer={
        <>
          <Problem error={error} conflict={conflict} />
          <Notice text={notice} />
          <button type="button" className={BUTTON} disabled={pending || !!notice || Object.keys(changes).length === 0}
            onClick={() => run(() => saveCrmStartup({ id: props.id, version: props.version, changes: { ...changes, ...(changes.owner_id === 0 ? { owner_id: undefined } : {}) } }))}>
            {pending ? "Saving…" : "Save changes"}
          </button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Row label="Status">
          <select className={INPUT} value={f.lifecycle_status} onChange={(e) => set("lifecycle_status", e.target.value)}>
            <option value="active">Active (shared with investors)</option>
            <option value="paused">Paused</option>
            <option value="onboarding">Onboarding</option>
            <option value="closed">Closed</option>
          </select>
        </Row>
        <Row label="Owner">
          <select className={INPUT} value={f.owner_id} onChange={(e) => set("owner_id", Number(e.target.value))}>
            {f.owner_id === 0 ? <option value={0}>Not set</option> : null}
            {props.team.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        </Row>
        <Row label="Bucket">
          <select className={INPUT} value={f.bucket} onChange={(e) => set("bucket", e.target.value)}>
            {["HOT10", "A", "B", "C", "UNASSIGNED"].map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </Row>
        {f.lifecycle_status === "paused" ? (
          <Row label="Why it is paused (required)">
            <input className={INPUT} value={f.pause_reason} onChange={(e) => set("pause_reason", e.target.value)} />
          </Row>
        ) : null}
      </div>
      <div>
        <Row label="Pitch deck link">
          <input type="url" className={INPUT} value={f.deck_link} onChange={(e) => set("deck_link", e.target.value)} placeholder="https://" />
        </Row>
        <p className="mt-1 text-xs text-navy-500">
          Investors get this link in new emails and in the portal. In Google Drive, set the file to &quot;Anyone with the link&quot;, or they will be asked to sign in.
        </p>
      </div>
      <Row label="Notes (team only)">
        <textarea className={`${INPUT} min-h-[72px]`} value={f.notes} onChange={(e) => set("notes", e.target.value)} />
      </Row>
    </EditBox>
  );
}

export function InvestorEdit(props: {
  id: number;
  version: number;
  current: { status: string; do_not_contact: boolean; contact_person: string | null; notes: string | null };
}) {
  const start = {
    status: props.current.status,
    do_not_contact: props.current.do_not_contact,
    contact_person: props.current.contact_person ?? "",
    notes: props.current.notes ?? "",
  };
  const [f, setF] = useState(start);
  const { pending, error, conflict, run } = useSave();
  const changes = diff(start, f);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF({ ...f, [k]: v });
  return (
    <EditBox
      title="Edit this investor"
      footer={
        <>
          <Problem error={error} conflict={conflict} />
          <button type="button" className={BUTTON} disabled={pending || Object.keys(changes).length === 0}
            onClick={() => run(() => saveCrmInvestor({ id: props.id, version: props.version, changes }))}>
            {pending ? "Saving…" : "Save changes"}
          </button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Row label="Status">
          <select className={INPUT} value={f.status} onChange={(e) => set("status", e.target.value)}>
            {["active", "engaged", "pending", "paused", "passed_all", "do_not_contact"].map((s) => (
              <option key={s} value={s}>{s.replace(/_/g, " ")}</option>
            ))}
          </select>
        </Row>
        <Row label="Contact person">
          <input className={INPUT} value={f.contact_person} onChange={(e) => set("contact_person", e.target.value)} />
        </Row>
      </div>
      <label className="flex items-center gap-2 text-sm text-navy-700">
        <input type="checkbox" checked={f.do_not_contact} onChange={(e) => set("do_not_contact", e.target.checked)} />
        Do not contact (no emails from any workflow)
      </label>
      <Row label="Notes (team only)">
        <textarea className={`${INPUT} min-h-[72px]`} value={f.notes} onChange={(e) => set("notes", e.target.value)} />
      </Row>
    </EditBox>
  );
}

export function DealEdit(props: {
  code: string;
  version: number;
  current: { next_action: string | null; next_due: string | null; notes: string | null; is_paused: boolean; pause_reason: string | null };
}) {
  const start = {
    next_action: props.current.next_action ?? "",
    next_due: (props.current.next_due ?? "").slice(0, 10),
    notes: props.current.notes ?? "",
    is_paused: props.current.is_paused,
    pause_reason: props.current.pause_reason ?? "",
  };
  const [f, setF] = useState(start);
  const { pending, error, conflict, run } = useSave();
  const changes = diff(start, f);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF({ ...f, [k]: v });
  return (
    <EditBox
      title="Edit this deal"
      footer={
        <>
          <Problem error={error} conflict={conflict} />
          <button type="button" className={BUTTON} disabled={pending || Object.keys(changes).length === 0}
            onClick={() => run(() => saveCrmDeal({ code: props.code, version: props.version, changes }))}>
            {pending ? "Saving…" : "Save changes"}
          </button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Row label="Next action">
          <input className={INPUT} value={f.next_action} onChange={(e) => set("next_action", e.target.value)} list="crm-next-actions" />
          <datalist id="crm-next-actions">
            {["Initial", "Follow-up 1", "Follow-up 2", "Follow-up 3", "Await investor revert"].map((a) => <option key={a} value={a} />)}
          </datalist>
        </Row>
        <Row label="Next due">
          <input type="date" className={INPUT} value={f.next_due} onChange={(e) => set("next_due", e.target.value)} />
        </Row>
      </div>
      <label className="flex items-center gap-2 text-sm text-navy-700">
        <input type="checkbox" checked={f.is_paused} onChange={(e) => set("is_paused", e.target.checked)} />
        Paused (no emails on this deal)
      </label>
      {f.is_paused ? (
        <Row label="Why it is paused (required)">
          <input className={INPUT} value={f.pause_reason} onChange={(e) => set("pause_reason", e.target.value)} />
        </Row>
      ) : null}
      <Row label="Notes (the workflows read markers like PRIORITY here; keep them)">
        <textarea className={`${INPUT} min-h-[72px]`} value={f.notes} onChange={(e) => set("notes", e.target.value)} />
      </Row>
    </EditBox>
  );
}

/** For a startup with no founder login (e.g. the login step failed during onboarding). Shows the password once. */
export function CreateLoginButton({ startupId }: { startupId: number }) {
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ ok: true; password: string } | { ok: false; error: string } | null>(null);
  if (result?.ok) {
    return (
      <div className="space-y-1 rounded-lg border border-navy-200 p-3 text-sm" data-new-login>
        <div>Login ID <span className="font-mono">{startupId}</span> · one-time password <span className="font-mono">{result.password}</span></div>
        <div className="text-xs text-amber-700">Shown only once. Share it with the founder now; they set their own at first sign-in.</div>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <button type="button" className={BUTTON} disabled={pending} onClick={() => start(async () => setResult(await createStartupLogin(startupId)))}>
        {pending ? "Creating…" : "Create founder login"}
      </button>
      {result && !result.ok ? <p className="text-sm text-red-700">{result.error}</p> : null}
    </div>
  );
}
