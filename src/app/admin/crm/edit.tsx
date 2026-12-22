"use client";

import { useRef, useState, useTransition } from "react";
import { Kv, Note, Panel } from "@/client/components/admin/ui/kit";
import { NamePicker } from "@/client/components/admin/ui/name-picker";
import { Tabs } from "@/client/components/admin/ui/tabs";
import {
  canChangeSetting,
  fitsNameList,
  inputToSetting,
  NAME_LISTS,
  settingToInput,
  type CrmEditAccess,
  type CrmEditResult,
  type CrmHistoryEntry,
  type CrmSettingRow,
  type NameKind,
  type NameRow,
} from "@/shared/lib/crm-edit";
import { allowedFields, isAnonymousTemplate, TEMPLATE_FIELD, templateProblem } from "@/shared/lib/email-html";
import { createStartupLogin, saveCrmDeal, saveCrmInvestor, saveCrmSetting, saveCrmStartup, saveCrmTemplate } from "./actions";

/**
 * The CRM's edit screens (shown only once editing is switched on). Every save goes through a server
 * action and a database function that checks permission and version; after a save the page reloads
 * (a full load: Next.js client navigation can drop clicks in the CRM, see the tab links).
 */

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
    <Note tone="bad" role="alert" data-edit-error>
      {error}
      {conflict ? (
        <>
          {" "}
          <button type="button" className="underline" onClick={() => window.location.reload()}>
            Reload
          </button>
        </>
      ) : null}
    </Note>
  );
}

function Notice({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <Note tone="warn" role="status" data-edit-notice>
      {text}{" "}
      <button type="button" className="underline" onClick={() => window.location.reload()}>
        OK
      </button>
    </Note>
  );
}

function Row({ label, hint, wide, children }: { label: string; hint?: React.ReactNode; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className={wide ? "w" : undefined}>
      <label className="f">
        <span>{label}</span>
        {children}
      </label>
      {hint ? <p className="sub" style={{ marginTop: 3 }}>{hint}</p> : null}
    </div>
  );
}

function Tick({ checked, onChange, children }: { checked: boolean; onChange: (_on: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="w row" style={{ fontWeight: 500 }}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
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
    <div data-setting={row.key}>
      <div className="row" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
        {row.kind === "switch" ? (
          <select value={v} onChange={(e) => setV(e.target.value)} disabled={!allowed || pending} aria-label={row.label}>
            <option value="off">{row.key === "global_pause" ? "Sharing on" : "Off"}</option>
            <option value="on">{row.key === "global_pause" ? "Paused" : "On"}</option>
          </select>
        ) : row.kind === "list" ? (
          <textarea style={{ minHeight: 64 }} value={v} onChange={(e) => setV(e.target.value)} disabled={!allowed || pending}
            aria-label={row.label} placeholder="Names, separated by commas" />
        ) : (
          <input value={v} onChange={(e) => setV(e.target.value)} disabled={!allowed || pending} aria-label={row.label}
            inputMode={row.kind === "int" ? "numeric" : undefined} placeholder={row.kind === "gaps" ? "2, 6, 10" : undefined} />
        )}
        {allowed ? (
          <button type="button" className="btn p" style={{ minHeight: 40 }} disabled={!changed || pending} onClick={save}>
            {pending ? "Saving…" : "Save"}
          </button>
        ) : null}
      </div>
      <Problem error={error} conflict={conflict} />
    </div>
  );
}

/** A setting that holds startup or investor names: picked from the real records, so none can be misspelt. */
function NameListInput({ row, access, kind, names }: { row: CrmSettingRow; access: CrmEditAccess; kind: NameKind; names: NameRow[] | null }) {
  const initial = Array.isArray(row.value) ? row.value.map(String) : [];
  const [picked, setPicked] = useState(initial);
  const { pending, error, conflict, run } = useSave();
  const allowed = canChangeSetting(access, row.permission);
  const changed = JSON.stringify(picked) !== JSON.stringify(initial);
  return (
    <div data-setting={row.key}>
      <NamePicker
        label={row.label}
        noun={kind}
        options={names?.map((n) => ({ key: n.name, name: n.name, note: n.note, blocked: fitsNameList(n.name) ? undefined : "has a comma, can't be used here" })) ?? null}
        picked={picked}
        onChange={setPicked}
        disabled={!allowed || pending}
        action={
          allowed ? (
            <button type="button" className="btn p" style={{ minHeight: 40 }} disabled={!changed || pending || !names}
              onClick={() => run(() => saveCrmSetting({ key: row.key, value: picked, expected: row.updatedAt }))}>
              {pending ? "Saving…" : "Save"}
            </button>
          ) : null
        }
      />
      <Problem error={error} conflict={conflict} />
    </div>
  );
}

/** One inner tab per group. Every group stays on the page, so a half-typed value survives a look at another tab. */
export function SettingsEditor({ rows, access, names }: {
  rows: CrmSettingRow[];
  access: CrmEditAccess;
  names: Record<NameKind, NameRow[] | null>;
}) {
  const groups = [...new Set(rows.map((r) => r.group))];
  return (
    <div data-settings-editor>
      <Tabs
        name="group"
        look="inner"
        label="Setting groups"
        items={groups.map((g) => ({
          key: g,
          label: g,
          content: rows
            .filter((r) => r.group === g)
            .map((r) => (
              <div key={r.key} className="set crm-set">
                <div>
                  <b>{r.label}</b>
                  {r.help ? <small>{r.help}</small> : null}
                  <small>
                    Used by {r.usedBy}
                    {r.sheetKey ? ` · sheet CONFIG ${r.sheetKey}` : " · set in the workflow today"}
                    {r.min !== null && r.max !== null && r.kind !== "gaps" ? ` · ${r.min}–${r.max}` : ""}
                  </small>
                </div>
                {NAME_LISTS[r.key] ? (
                  <NameListInput row={r} access={access} kind={NAME_LISTS[r.key]} names={names[NAME_LISTS[r.key]]} />
                ) : (
                  <SettingInput row={r} access={access} />
                )}
              </div>
            )),
        }))}
      />
    </div>
  );
}

// ---------------------------------------------------------------- History

export function History({ entries, rowLabels }: { entries: CrmHistoryEntry[]; rowLabels?: Record<string, string> }) {
  if (entries.length === 0) return <p className="sub">No changes recorded yet.</p>;
  const fmt = (at: string) => new Date(at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
  return (
    <ul data-history>
      {entries.map((e, i) => (
        <li key={i} className="li">
          <div style={{ overflowWrap: "anywhere" }}>
            {e.changes.map((c, j) => (
              <p key={j}>
                <b>{c.field}</b>: <s className="sub">{c.from}</s> → {c.to}
              </p>
            ))}
            <small>
              {fmt(e.at)} IST · {e.by}
              {rowLabels ? ` · ${rowLabels[e.rowId] ?? e.rowId}` : ""}
            </small>
          </div>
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
    <Panel title={title} data-edit-box>
      <div className="form">{children}</div>
      <div style={{ marginTop: 14 }}>{footer}</div>
    </Panel>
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
          <button type="button" className="btn p" disabled={pending || !!notice || Object.keys(changes).length === 0}
            onClick={() => run(() => saveCrmStartup({ id: props.id, version: props.version, changes: { ...changes, ...(changes.owner_id === 0 ? { owner_id: undefined } : {}) } }))}>
            {pending ? "Saving…" : "Save changes"}
          </button>
        </>
      }
    >
        <Row label="Status">
          <select value={f.lifecycle_status} onChange={(e) => set("lifecycle_status", e.target.value)}>
            <option value="active">Active (shared with investors)</option>
            <option value="paused">Paused</option>
            <option value="onboarding">Onboarding</option>
            <option value="closed">Closed</option>
          </select>
        </Row>
        <Row label="Owner">
          <select value={f.owner_id} onChange={(e) => set("owner_id", Number(e.target.value))}>
            {f.owner_id === 0 ? <option value={0}>Not set</option> : null}
            {props.team.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        </Row>
        <Row label="Bucket">
          <select value={f.bucket} onChange={(e) => set("bucket", e.target.value)}>
            {["HOT10", "A", "B", "C", "UNASSIGNED"].map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </Row>
        {f.lifecycle_status === "paused" ? (
          <Row label="Why it is paused (required)">
            <input value={f.pause_reason} onChange={(e) => set("pause_reason", e.target.value)} />
          </Row>
        ) : null}
        <Row
          wide
          label="Pitch deck link"
          hint={<>Investors get this link in new emails and in the portal. In Google Drive, set the file to &quot;Anyone with the link&quot;, or they will be asked to sign in.</>}
        >
          <input type="url" value={f.deck_link} onChange={(e) => set("deck_link", e.target.value)} placeholder="https://" />
        </Row>
        <Row wide label="Notes (team only)">
          <textarea value={f.notes} onChange={(e) => set("notes", e.target.value)} />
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
          <button type="button" className="btn p" disabled={pending || Object.keys(changes).length === 0}
            onClick={() => run(() => saveCrmInvestor({ id: props.id, version: props.version, changes }))}>
            {pending ? "Saving…" : "Save changes"}
          </button>
        </>
      }
    >
        <Row label="Status">
          <select value={f.status} onChange={(e) => set("status", e.target.value)}>
            {["active", "engaged", "pending", "paused", "passed_all", "do_not_contact"].map((s) => (
              <option key={s} value={s}>{s.replace(/_/g, " ")}</option>
            ))}
          </select>
        </Row>
        <Row label="Contact person">
          <input value={f.contact_person} onChange={(e) => set("contact_person", e.target.value)} />
        </Row>
        <Tick checked={f.do_not_contact} onChange={(on) => set("do_not_contact", on)}>
          Do not contact (no emails from any workflow)
        </Tick>
        <Row wide label="Notes (team only)">
          <textarea value={f.notes} onChange={(e) => set("notes", e.target.value)} />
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
          <button type="button" className="btn p" disabled={pending || Object.keys(changes).length === 0}
            onClick={() => run(() => saveCrmDeal({ code: props.code, version: props.version, changes }))}>
            {pending ? "Saving…" : "Save changes"}
          </button>
        </>
      }
    >
        <Row label="Next action">
          <input value={f.next_action} onChange={(e) => set("next_action", e.target.value)} list="crm-next-actions" />
          <datalist id="crm-next-actions">
            {["Initial", "Follow-up 1", "Follow-up 2", "Follow-up 3", "Await investor revert"].map((a) => <option key={a} value={a} />)}
          </datalist>
        </Row>
        <Row label="Next due">
          <input type="date" value={f.next_due} onChange={(e) => set("next_due", e.target.value)} />
        </Row>
        <Tick checked={f.is_paused} onChange={(on) => set("is_paused", on)}>
          Paused (no emails on this deal)
        </Tick>
        {f.is_paused ? (
          <Row wide label="Why it is paused (required)">
            <input value={f.pause_reason} onChange={(e) => set("pause_reason", e.target.value)} />
          </Row>
        ) : null}
        <Row wide label="Notes (the workflows read markers like PRIORITY here; keep them)">
          <textarea value={f.notes} onChange={(e) => set("notes", e.target.value)} />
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
      <div data-new-login className="crm-login">
        <Kv items={[["Login ID", <span key="id" className="code">{startupId}</span>], ["one-time password", <span key="pw" className="code">{result.password}</span>]]} />
        <Note tone="warn">Shown only once. Share it with the founder now; they set their own at first sign-in.</Note>
      </div>
    );
  }
  return (
    <div>
      <button type="button" className="btn p" disabled={pending} onClick={() => start(async () => setResult(await createStartupLogin(startupId)))}>
        {pending ? "Creating…" : "Create founder login"}
      </button>
      {result && !result.ok ? <Note tone="bad">{result.error}</Note> : null}
    </div>
  );
}

/**
 * Edit one email template (CRM Settings → Email templates). The fields the sender fills are buttons
 * that insert {{Field}} where the cursor is; the same checks as the database run as you type.
 */
export function TemplateEdit(props: { templateKey: string; version: number; subject: string | null; body: string | null }) {
  const current = { subject: props.subject, body: props.body };
  const anon = isAnonymousTemplate(props.templateKey);
  const [subject, setSubject] = useState(props.subject ?? "");
  const [body, setBody] = useState(props.body ?? "");
  const box = useRef<HTMLTextAreaElement>(null);
  const { pending, error, conflict, notice, run } = useSave();
  const changed = subject !== (props.subject ?? "") || body !== (props.body ?? "");
  const problem = changed ? templateProblem(props.templateKey, current, subject, body) : null;
  const insert = (field: string) => {
    const el = box.current;
    const token = `{{${field}}}`;
    const at = el ? el.selectionStart : body.length;
    const end = el ? el.selectionEnd : body.length;
    setBody(body.slice(0, at) + token + body.slice(end));
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(at + token.length, at + token.length);
    });
  };
  return (
    <EditBox
      title="Edit this template"
      footer={
        <>
          {problem ? <Note tone="warn" data-template-problem>{problem}</Note> : null}
          <Problem error={error} conflict={conflict} />
          <Notice text={notice} />
          <div className="row" style={{ gap: 8, marginTop: 8 }}>
            <button type="button" className="btn p" data-save-template disabled={pending || !changed || !!problem}
              onClick={() => run(() => saveCrmTemplate({ key: props.templateKey, version: props.version, subject, body }))}>
              {pending ? "Saving…" : "Save template"}
            </button>
            {changed ? (
              <button type="button" className="btn" disabled={pending} onClick={() => { setSubject(props.subject ?? ""); setBody(props.body ?? ""); }}>
                Undo my changes
              </button>
            ) : null}
          </div>
          <p className="sub" style={{ marginTop: 8 }}>The workflows use the saved text from the next email they send.</p>
        </>
      }
    >
      <Row
        wide
        label="Subject"
        hint={anon ? "Anonymous emails always use each startup's own anonymous subject line, so this one can't be changed here." : undefined}
      >
        <input value={subject} onChange={(e) => setSubject(e.target.value)} disabled={anon} data-template-subject-input />
      </Row>
      <Row wide label="Email text">
        <textarea ref={box} value={body} onChange={(e) => setBody(e.target.value)} rows={14} style={{ fontFamily: "inherit", lineHeight: 1.55 }} data-template-body-input />
      </Row>
      <div className="w">
        <p className="sub" style={{ marginBottom: 6 }}>Insert a field where the cursor is:</p>
        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
          {allowedFields(props.templateKey, current).map((f) => (
            <button key={f} type="button" className="btn" style={{ minHeight: 30, padding: "0 10px", fontWeight: 500 }} title={TEMPLATE_FIELD[f]} onClick={() => insert(f)} data-insert-field={f}>
              {`{{${f}}}`}
            </button>
          ))}
        </div>
      </div>
    </EditBox>
  );
}
