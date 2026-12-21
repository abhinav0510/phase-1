"use client";

import { Copy, Save, Trash2 } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { flushSync } from "react-dom";
import { SheetTag } from "@/client/components/admin/crm/ui";
import { Kv, Note, Panel } from "@/client/components/admin/ui/kit";
import { EMPTY_STARTUP_FORM as EMPTY, hasContent, leftInStep, ONBOARD_STEPS as STEPS, type StartupDraftRow, type StartupForm } from "@/shared/lib/startup-draft";
import { cn, formatDateTime } from "@/shared/lib/utils";
import { discardStartupDraft, onboardStartup, saveStartupDraft, type OnboardResult } from "../../actions";

type Option = { code: string; label: string };

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="f">
      <span>{label}</span>
      {children}
      {hint ? <small>{hint}</small> : null}
    </label>
  );
}

/** One step. A closed step stays in the form, only hidden, so nothing typed is lost. */
function Step({ title, sheet, open, children }: { title: string; sheet: string; open: boolean; children: React.ReactNode }) {
  return (
    <div data-step hidden={!open}>
      <Panel title={title} right={<SheetTag>{sheet}</SheetTag>}>
        <div className="form">{children}</div>
      </Panel>
    </div>
  );
}

const LAST = STEPS.length - 1;
/** Plain links: a full load, so "Add another startup" starts with an empty form. */
const LIST = "/admin/crm/startups";
const NEW = `${LIST}/new`;

/** The form, then the one-time screen with the founder's login. */
export function OnboardForm(props: {
  /** A saved draft to continue, or null for a new startup. */
  draft: StartupDraftRow | null;
  /** The address names a draft that is no longer open, or could not be read. */
  missing?: "gone" | "failed" | null;
  team: { id: number; name: string }[];
  sectors: (Option & { group: string })[];
  stages: Option[];
  models: Option[];
}) {
  const [f, setF] = useState<StartupForm>(props.draft?.form ?? EMPTY);
  const [step, setStep] = useState(props.draft?.step ?? 0);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // The draft this form saves into: none until the first "Save as draft".
  const [draft, setDraft] = useState(props.draft ? { id: props.draft.id, version: props.draft.version } : null);
  const [saved, setSaved] = useState<{ at: string; form: StartupForm } | null>(props.draft ? { at: props.draft.updatedAt, form: props.draft.form } : null);
  const [saving, startSave] = useTransition();
  const [done, setDone] = useState<Extract<OnboardResult, { ok: true }> | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const set = (k: keyof StartupForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF({ ...f, [k]: e.target.value });
  const toggleCode = (code: string) =>
    setF({ ...f, sector_codes: f.sector_codes.includes(code) ? f.sector_codes.filter((c) => c !== code) : [...f.sector_codes, code] });

  /**
   * The browser's own field checks, for the steps up to `upTo`. The form is noValidate because the browser
   * can't point at a field in a closed step and would refuse to submit without a word: here the step with
   * the first problem opens first, then the browser shows its message on the field.
   */
  const valid = (upTo: number) => {
    const steps = [...(form.current?.querySelectorAll<HTMLElement>("[data-step]") ?? [])].slice(0, upTo + 1);
    for (const [i, el] of steps.entries()) {
      const bad = [...el.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input,select")].find((x) => !x.validity.valid);
      if (!bad) continue;
      flushSync(() => setStep(i));
      bad.reportValidity();
      return false;
    }
    return true;
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (pending || !valid(step)) return;
    if (step < LAST) return setStep(step + 1);
    setError(null);
    start(async () => {
      const num = (v: string) => (v.trim() === "" ? NaN : Number(v));
      const r = await onboardStartup(
        {
          ...f,
          owner_id: Number(f.owner_id) || 0,
          raise_cr: num(f.raise_cr),
          arr_cr: f.arr_cr.trim() === "" ? null : num(f.arr_cr),
          location: f.location || undefined,
        },
        draft?.id ?? null,
      );
      if (r.ok) {
        setDone(r);
        window.scrollTo({ top: 0 });
      } else {
        setError(r.error);
        // Most specific first: "Pick at least one sector code" also has words the first step looks for.
        const at = [3, 2, 1, 0].find((i) => STEPS[i].about.test(r.error));
        if (at !== undefined) setStep(at);
      }
    });
  };

  /** Save what is typed so far, with no checks, so anyone on the team can finish it later. */
  const saveDraft = () => {
    if (saving || pending) return;
    if (!hasContent(f)) return setError("Fill in at least one field before saving a draft.");
    setError(null);
    startSave(async () => {
      const r = await saveStartupDraft({ id: draft?.id ?? null, version: draft?.version ?? null, step, data: f });
      if (!r.ok) return setError(r.error);
      setDraft({ id: r.id, version: r.version });
      setSaved({ at: r.savedAt, form: f });
      // The address now opens this draft, so a reload or a shared link continues it.
      window.history.replaceState(null, "", `${NEW}?draft=${r.id}`);
    });
  };

  const discard = () => {
    if (!draft || saving || pending) return;
    if (!window.confirm("Discard this draft? It leaves the drafts list for everyone.")) return;
    startSave(async () => {
      const r = await discardStartupDraft(draft.id, draft.version);
      if (!r.ok) return setError(r.error);
      window.location.href = LIST;
    });
  };

  if (done) return <Handover r={done} />;
  if (props.missing) {
    return (
      <Panel title="Continue a draft">
        <p data-draft-missing>
          {props.missing === "gone"
            ? "This draft is no longer open: it was used to create the startup, or someone discarded it."
            : "Couldn't open this draft. Reload to try again."}
        </p>
      </Panel>
    );
  }

  const left = (i: number) => leftInStep(f, i);
  const unsaved = saved ? JSON.stringify(saved.form) !== JSON.stringify(f) : false;
  const groups = [...new Set(props.sectors.map((s) => s.group))];
  return (
    <form ref={form} onSubmit={submit} noValidate data-onboard-form>
      <div className="ph">
        <div>
          <h2>{props.draft ? `Continue the draft${props.draft.form.name.trim() ? `: ${props.draft.form.name.trim()}` : ""}` : "Add a startup"}</h2>
          <p>
            Everything the workflows need to match and share it. It starts as <b>Onboarding</b>: nothing is shared until you set it
            Active on its panel. The founder&apos;s login is created at the end. You can save it as a draft at any step, and anyone on
            the team can finish it from the startups list.
          </p>
          {props.draft ? (
            <p className="sub" data-draft-by>
              Started by {props.draft.createdBy} on {formatDateTime(props.draft.createdAt)}. Last saved by {props.draft.updatedBy}.
            </p>
          ) : null}
        </div>
      </div>
      <div className="steps">
        {STEPS.map((s, i) => (
          <button key={s.title} type="button" aria-current={i === step ? "step" : undefined} className={cn(i === step && "on", !left(i) && "ok")} onClick={() => setStep(i)}>
            {s.title}
            <small>{left(i) ? `${left(i)} left to fill` : "Filled in"}</small>
          </button>
        ))}
      </div>

      <Step {...STEPS[0]} open={step === 0}>
        <Field label="Startup name" hint="Exactly as it should appear to investors">
          <input value={f.name} onChange={set("name")} required maxLength={120} />
        </Field>
        <Field label="Owner on the team">
          <select value={f.owner_id} onChange={set("owner_id")} required>
            <option value="">Pick…</option>
            {props.team.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </Field>
        <Field label="Sector" hint="As written, e.g. SaaS | HR tech">
          <input value={f.sector} onChange={set("sector")} required />
        </Field>
        <Field label="Stage" hint="As written, e.g. Seed">
          <input value={f.stage} onChange={set("stage")} required />
        </Field>
        <Field label="Founder name">
          <input value={f.founder_name} onChange={set("founder_name")} required />
        </Field>
        <Field label="Founder email" hint="The founder can sign in with this email">
          <input type="email" value={f.founder_email} onChange={set("founder_email")} required />
        </Field>
        <Field label="Founder phone">
          <input value={f.founder_phone} onChange={set("founder_phone")} required />
        </Field>
        <Field label="Founder location (optional)">
          <input value={f.location} onChange={set("location")} />
        </Field>
      </Step>

      <Step {...STEPS[1]} open={step === 1}>
        <Field label="Raising (INR crore)">
          <input value={f.raise_cr} onChange={set("raise_cr")} inputMode="decimal" required placeholder="5" />
        </Field>
        <Field label="Revenue / ARR as written" hint="e.g. INR 1.2 Cr ARR, or Pre-revenue">
          <input value={f.revenue} onChange={set("revenue")} required />
        </Field>
        <Field label="ARR (INR crore, optional)" hint="Used by matching for investors with an ARR minimum">
          <input value={f.arr_cr} onChange={set("arr_cr")} inputMode="decimal" placeholder="1.2" />
        </Field>
      </Step>

      <Step {...STEPS[2]} open={step === 2}>
        <Field label="Desk">
          <select value={f.desk} onChange={set("desk")} required>
            <option value="">Pick…</option>
            <option value="ANGEL">Angel</option>
            <option value="MIDDLE">Middle</option>
          </select>
        </Field>
        <Field label="Send day">
          <select value={f.send_day} onChange={set("send_day")} required>
            <option value="">Pick…</option>
            {["Mon", "Tue", "Wed", "Thu", "Fri"].map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        </Field>
        <Field label="Sending mailbox" hint="As in the sheet, e.g. dealflow@">
          <input value={f.mailbox} onChange={set("mailbox")} required />
        </Field>
        <Field label="Deck link">
          <input type="url" value={f.deck_link} onChange={set("deck_link")} required placeholder="https://" />
        </Field>
      </Step>

      <Step {...STEPS[3]} open={step === 3}>
        <Field label="Business model">
          <select value={f.business_model} onChange={set("business_model")} required>
            <option value="">Pick…</option>
            {props.models.map((m) => <option key={m.code} value={m.code}>{m.label}</option>)}
          </select>
        </Field>
        <Field label="Stage code">
          <select value={f.stage_code} onChange={set("stage_code")} required>
            <option value="">Pick…</option>
            {props.stages.map((s) => <option key={s.code} value={s.code}>{s.label}</option>)}
          </select>
        </Field>
        <Field label="Geography">
          <input value={f.geography} onChange={set("geography")} required />
        </Field>
        <div className="w">
          <h3 className="h3">Sector codes ({f.sector_codes.length} picked, up to 5): investors are matched on these</h3>
          <div data-sector-codes>
            {groups.map((g) => (
              <div key={g} style={{ marginTop: 10 }}>
                <p className="sub" style={{ marginBottom: 5 }}>{g}</p>
                <div className="chips">
                  {props.sectors.filter((s) => s.group === g).map((s) => {
                    const on = f.sector_codes.includes(s.code);
                    return (
                      <button type="button" key={s.code} onClick={() => toggleCode(s.code)} aria-pressed={on} className={on ? "chip on" : "chip"}>
                        {s.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </Step>

      {error ? <Note tone="bad" role="alert" data-onboard-error>{error}</Note> : null}
      {saved && !error ? (
        <Note tone={unsaved ? "warn" : "ok"} data-draft-saved>
          {unsaved
            ? `Draft saved at ${formatDateTime(saved.at)}. Changes since then are not saved yet.`
            : `Draft saved at ${formatDateTime(saved.at)}. Anyone on the team can finish it from Startups, under Drafts.`}
        </Note>
      ) : null}
      <div className="row sp" style={{ marginTop: 16 }}>
        <span className="row">
          <a href={LIST} className="btn">Cancel</a>
          {draft ? (
            <button type="button" className="btn" onClick={discard} disabled={saving || pending} data-discard-draft>
              <Trash2 className="ic" aria-hidden />
              Discard draft
            </button>
          ) : null}
        </span>
        <span className="row">
          <button type="button" className="btn" onClick={saveDraft} disabled={saving || pending} data-save-draft>
            <Save className="ic" aria-hidden />
            {saving ? "Saving…" : "Save as draft"}
          </button>
          {step > 0 ? (
            <button type="button" className="btn" onClick={() => setStep(step - 1)}>
              Back
            </button>
          ) : null}
          {/* The second click of a double click on Next must not press Create. */}
          <button type="submit" className="btn p" disabled={pending} onClick={(e) => e.detail > 1 && e.preventDefault()}>
            {step < LAST ? "Next" : pending ? "Creating…" : "Create startup and founder login"}
          </button>
        </span>
      </div>
    </form>
  );
}

/** Shown once: the details to give the founder. The password is not stored anywhere readable. */
function Handover({ r }: { r: Extract<OnboardResult, { ok: true }> }) {
  const [copied, setCopied] = useState(false);
  const message = r.login.ok
    ? `Your SV Dealflow login\n\nSign in at https://svdealflow.io/login\nLogin ID: ${r.startupId} (or your email: ${r.founderEmail})\nOne-time password: ${r.login.password}\n\nYou'll be asked to set your own password the first time you sign in.`
    : "";
  return (
    <div style={{ maxWidth: 680 }} className="crm-login" data-onboard-done>
      <Note tone="ok" style={{ marginBottom: 16 }}>
        <h2 style={{ fontSize: 19, fontWeight: 700 }}>{r.name} is added</h2>
        Status: Onboarding. Nothing is shared until you set it Active on its panel.
      </Note>
      {r.login.ok ? (
        <Panel title="Founder login: share this with the founder now">
          <Kv
            items={[
              ["Login ID", <span key="id" className="code" data-login-id>{r.startupId}</span>],
              ["Or sign in with", r.founderEmail],
              ["One-time password", <span key="pw" className="code" data-login-password>{r.login.password}</span>],
            ]}
          />
          <Note tone="warn">
            This password is shown only once. The founder must set their own at first sign-in. If it is lost, use Reset password on the Users page.
          </Note>
          <button type="button" className="btn p" onClick={() => navigator.clipboard.writeText(message).then(() => setCopied(true))}>
            <Copy className="ic" aria-hidden />
            {copied ? "Copied" : "Copy message for the founder"}
          </button>
        </Panel>
      ) : (
        <Note tone="bad" role="alert" data-login-error>
          The startup was added, but its login was not: {r.login.error}
        </Note>
      )}
      <div className="row" style={{ marginTop: 14 }}>
        <a className="btn" href={`/admin/crm/startups?view=all&open=${r.startupId}`}>
          Open its panel
        </a>
        <a className="btn" href={NEW}>
          Add another startup
        </a>
      </div>
    </div>
  );
}
