"use client";

import { useEffect, useState, useTransition } from "react";
import { Note, Panel } from "@/client/components/admin/ui/kit";
import { reloadWithNotice, takeNotice } from "@/client/lib/notice-after-reload";
import { PROFILE_FIELDS, SECTIONS, type Answers, type ProfileField } from "@/shared/lib/profile-fields";
import { teamSaveProfile } from "./actions";

const asText = (v: string | string[] | undefined) => (Array.isArray(v) ? v.join(", ") : (v ?? ""));
const same = (a: string | string[] | undefined, b: string | string[] | undefined) =>
  JSON.stringify(Array.isArray(a) ? [...a].sort() : (a ?? "").trim()) === JSON.stringify(Array.isArray(b) ? [...b].sort() : (b ?? "").trim());

function Field({ f, value, onChange, disabled }: { f: ProfileField; value: string | string[] | undefined; onChange: (_v: string | string[]) => void; disabled: boolean }) {
  const id = `fd-${f.key}`;
  const wide = f.type === "textarea" || f.type === "multi";
  const label = (
    <span>
      {f.label}
      {f.required ? <span style={{ color: "var(--mute)" }}> · required to submit</span> : null}
    </span>
  );
  if (f.type === "multi") {
    const picked = Array.isArray(value) ? value : [];
    return (
      <div className="w" data-founder-field={f.key}>
        <span className="f" style={{ display: "block", fontWeight: 500, marginBottom: 6 }}>{label}</span>
        <div className="ticks">
          {(f.options ?? []).map((o) => (
            <label key={o}>
              <input
                type="checkbox"
                disabled={disabled}
                checked={picked.includes(o)}
                onChange={(e) => onChange(e.target.checked ? [...picked, o] : picked.filter((x) => x !== o))}
              />
              {o}
            </label>
          ))}
        </div>
      </div>
    );
  }
  const text = asText(value);
  return (
    <div className={wide ? "w" : undefined} data-founder-field={f.key}>
      <label className="f" htmlFor={id}>
        {label}
        {f.type === "textarea" ? (
          <textarea id={id} rows={4} value={text} disabled={disabled} onChange={(e) => onChange(e.target.value)} placeholder={f.placeholder} />
        ) : f.type === "select" ? (
          <select id={id} value={text} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
            <option value="">Not answered</option>
            {f.groups
              ? f.groups.map((g) => (
                  <optgroup key={g.label} label={g.label}>
                    {g.options.map((o) => (
                      <option key={o}>{o}</option>
                    ))}
                  </optgroup>
                ))
              : (f.options ?? []).map((o) => <option key={o}>{o}</option>)}
            {/* An old answer no longer in the list stays visible rather than being wiped. */}
            {text && !(f.options ?? []).includes(text) ? <option value={text}>{text} (no longer an option)</option> : null}
          </select>
        ) : (
          <input
            id={id}
            value={text}
            disabled={disabled}
            inputMode={f.type === "number" ? "decimal" : undefined}
            type={f.type === "url" ? "url" : "text"}
            placeholder={f.placeholder}
            onChange={(e) => onChange(e.target.value)}
          />
        )}
        {f.help ? <small>{f.help}</small> : null}
      </label>
    </div>
  );
}

/**
 * Every question the founder answers on My Profile, for the team to correct. Saves the same
 * way as the founder's own save; the review status is left as it is.
 */
export function FounderProfileEdit({ startupId, initial, updatedAt, canEdit }: { startupId: number; initial: Answers; updatedAt: string | null; canEdit: boolean }) {
  const [values, setValues] = useState<Answers>(initial);
  const [error, setError] = useState<{ text: string; conflict: boolean } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  useEffect(() => setNotice(takeNotice("founder-profile")), []);

  const changed = PROFILE_FIELDS.filter((f) => !same(values[f.key], initial[f.key]));
  const set = (key: string) => (v: string | string[]) => {
    setError(null);
    setNotice(null);
    setValues((old) => ({ ...old, [key]: v }));
  };
  const save = () =>
    startTransition(async () => {
      const r = await teamSaveProfile({ startupId, answers: values, updatedAt });
      if (!r.ok) return setError({ text: r.error, conflict: !!r.conflict });
      reloadWithNotice("founder-profile", `Saved ${changed.length} answer${changed.length === 1 ? "" : "s"}. The founder, investors and the sheet see the change.`);
    });

  return (
    <div data-founder-profile-edit>
      {notice ? <Note tone="ok" role="status">{notice}</Note> : null}
      {!canEdit ? <Note>You can view these answers but not change them. The super admin can give you the &quot;Edit records&quot; permission.</Note> : null}
      {SECTIONS.map((s) => (
        <Panel key={s.key} title={s.title} sub={s.blurb}>
          <div className="form">
            {PROFILE_FIELDS.filter((f) => f.section === s.key).map((f) => (
              <Field key={f.key} f={f} value={values[f.key]} onChange={set(f.key)} disabled={!canEdit || pending} />
            ))}
          </div>
        </Panel>
      ))}
      {canEdit ? (
        <div className="card" style={{ position: "sticky", bottom: 12, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", zIndex: 5 }}>
          <button type="button" className="btn p" disabled={pending || changed.length === 0} onClick={save} data-save-founder-profile>
            {pending ? "Saving…" : "Save the founder's answers"}
          </button>
          {changed.length ? (
            <>
              <button type="button" className="btn" disabled={pending} onClick={() => setValues(initial)}>
                Undo my changes
              </button>
              <span className="sub" data-founder-unsaved>
                {changed.length} changed: {changed.slice(0, 4).map((f) => f.label).join(", ")}
                {changed.length > 4 ? "…" : ""}
              </span>
            </>
          ) : (
            <span className="sub">Change any answer, then save. The founder&apos;s review status stays as it is.</span>
          )}
          {error ? (
            <div style={{ flexBasis: "100%" }}>
              <Note tone="bad" role="alert" data-edit-error>
                {error.text}{" "}
                {error.conflict ? (
                  <button type="button" className="underline" onClick={() => window.location.reload()}>
                    Reload
                  </button>
                ) : null}
              </Note>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
