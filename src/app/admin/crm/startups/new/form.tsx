"use client";

import { useState, useTransition } from "react";
import { onboardStartup, type OnboardResult } from "../../actions";

type Option = { code: string; label: string };

const INPUT = "w-full rounded-lg border border-navy-200 px-3 py-2 text-sm outline-none focus:border-navy-500";
const BUTTON = "rounded-lg bg-navy-800 px-4 py-2 text-sm font-medium text-white hover:bg-navy-700 disabled:opacity-50";

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-navy-600">{label}</span>
      {children}
      {hint ? <span className="mt-0.5 block text-[11px] text-navy-400">{hint}</span> : null}
    </label>
  );
}

function Group({ title, sheet, children }: { title: string; sheet: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 rounded-2xl border border-navy-100 bg-white p-5">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-navy-900">{title}</h3>
        <span className="rounded border border-navy-100 px-1.5 py-0.5 font-mono text-[10px] text-navy-400">sheet: {sheet}</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">{children}</div>
    </section>
  );
}

const EMPTY = {
  name: "", sector: "", stage: "", owner_id: "", founder_name: "", founder_email: "", founder_phone: "", location: "",
  raise_cr: "", arr_cr: "", revenue: "", desk: "", send_day: "", mailbox: "", deck_link: "",
  sector_codes: [] as string[], business_model: "", stage_code: "", geography: "India",
};

/** The form, then the one-time screen with the founder's login. */
export function OnboardForm(props: {
  team: { id: number; name: string }[];
  sectors: (Option & { group: string })[];
  stages: Option[];
  models: Option[];
}) {
  const [f, setF] = useState(EMPTY);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Extract<OnboardResult, { ok: true }> | null>(null);
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF({ ...f, [k]: e.target.value });
  const toggleCode = (code: string) =>
    setF({ ...f, sector_codes: f.sector_codes.includes(code) ? f.sector_codes.filter((c) => c !== code) : [...f.sector_codes, code] });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    start(async () => {
      const num = (v: string) => (v.trim() === "" ? NaN : Number(v));
      const r = await onboardStartup({
        ...f,
        owner_id: Number(f.owner_id) || 0,
        raise_cr: num(f.raise_cr),
        arr_cr: f.arr_cr.trim() === "" ? null : num(f.arr_cr),
        location: f.location || undefined,
      });
      if (r.ok) {
        setDone(r);
        window.scrollTo({ top: 0 });
      } else setError(r.error);
    });
  };

  if (done) return <Handover r={done} />;

  const groups = [...new Set(props.sectors.map((s) => s.group))];
  return (
    <form onSubmit={submit} className="space-y-4" data-onboard-form>
      <div>
        <h2 className="text-lg font-semibold text-navy-900">Add a startup</h2>
        <p className="text-sm text-navy-500">
          Everything the workflows need to match and share it. It starts as <b>Onboarding</b>: nothing is shared until you set it
          Active on its panel. The founder&apos;s login is created at the end.
        </p>
      </div>

      <Group title="Company and founder" sheet="STARTUPS + Founders Info">
        <Field label="Startup name" hint="Exactly as it should appear to investors">
          <input className={INPUT} value={f.name} onChange={set("name")} required maxLength={120} />
        </Field>
        <Field label="Owner on the team">
          <select className={INPUT} value={f.owner_id} onChange={set("owner_id")} required>
            <option value="">Pick…</option>
            {props.team.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </Field>
        <Field label="Sector" hint="As written, e.g. SaaS | HR tech">
          <input className={INPUT} value={f.sector} onChange={set("sector")} required />
        </Field>
        <Field label="Stage" hint="As written, e.g. Seed">
          <input className={INPUT} value={f.stage} onChange={set("stage")} required />
        </Field>
        <Field label="Founder name">
          <input className={INPUT} value={f.founder_name} onChange={set("founder_name")} required />
        </Field>
        <Field label="Founder email" hint="The founder can sign in with this email">
          <input type="email" className={INPUT} value={f.founder_email} onChange={set("founder_email")} required />
        </Field>
        <Field label="Founder phone">
          <input className={INPUT} value={f.founder_phone} onChange={set("founder_phone")} required />
        </Field>
        <Field label="Founder location (optional)">
          <input className={INPUT} value={f.location} onChange={set("location")} />
        </Field>
      </Group>

      <Group title="Fundraise" sheet="STARTUPS">
        <Field label="Raising (INR crore)">
          <input className={INPUT} value={f.raise_cr} onChange={set("raise_cr")} inputMode="decimal" required placeholder="5" />
        </Field>
        <Field label="Revenue / ARR as written" hint="e.g. INR 1.2 Cr ARR, or Pre-revenue">
          <input className={INPUT} value={f.revenue} onChange={set("revenue")} required />
        </Field>
        <Field label="ARR (INR crore, optional)" hint="Used by matching for investors with an ARR minimum">
          <input className={INPUT} value={f.arr_cr} onChange={set("arr_cr")} inputMode="decimal" placeholder="1.2" />
        </Field>
      </Group>

      <Group title="Sharing setup" sheet="STARTUPS">
        <Field label="Desk">
          <select className={INPUT} value={f.desk} onChange={set("desk")} required>
            <option value="">Pick…</option>
            <option value="ANGEL">Angel</option>
            <option value="MIDDLE">Middle</option>
          </select>
        </Field>
        <Field label="Send day">
          <select className={INPUT} value={f.send_day} onChange={set("send_day")} required>
            <option value="">Pick…</option>
            {["Mon", "Tue", "Wed", "Thu", "Fri"].map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        </Field>
        <Field label="Sending mailbox" hint="As in the sheet, e.g. dealflow@">
          <input className={INPUT} value={f.mailbox} onChange={set("mailbox")} required />
        </Field>
        <Field label="Deck link">
          <input type="url" className={INPUT} value={f.deck_link} onChange={set("deck_link")} required placeholder="https://" />
        </Field>
      </Group>

      <Group title="Matching profile" sheet="STARTUP_PROFILE">
        <Field label="Business model">
          <select className={INPUT} value={f.business_model} onChange={set("business_model")} required>
            <option value="">Pick…</option>
            {props.models.map((m) => <option key={m.code} value={m.code}>{m.label}</option>)}
          </select>
        </Field>
        <Field label="Stage code">
          <select className={INPUT} value={f.stage_code} onChange={set("stage_code")} required>
            <option value="">Pick…</option>
            {props.stages.map((s) => <option key={s.code} value={s.code}>{s.label}</option>)}
          </select>
        </Field>
        <Field label="Geography">
          <input className={INPUT} value={f.geography} onChange={set("geography")} required />
        </Field>
        <div className="sm:col-span-2">
          <span className="mb-1 block text-xs font-medium text-navy-600">
            Sector codes ({f.sector_codes.length} picked, up to 5): investors are matched on these
          </span>
          <div className="max-h-64 space-y-2 overflow-y-auto rounded-lg border border-navy-100 p-3" data-sector-codes>
            {groups.map((g) => (
              <div key={g}>
                <div className="text-[11px] font-semibold uppercase tracking-wide text-navy-400">{g}</div>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {props.sectors.filter((s) => s.group === g).map((s) => {
                    const on = f.sector_codes.includes(s.code);
                    return (
                      <button
                        type="button"
                        key={s.code}
                        onClick={() => toggleCode(s.code)}
                        aria-pressed={on}
                        className={`rounded-full border px-2.5 py-1 text-xs ${on ? "border-navy-700 bg-navy-800 text-white" : "border-navy-200 text-navy-700 hover:bg-navy-50"}`}
                      >
                        {s.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </Group>

      {error ? <p role="alert" data-onboard-error className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}
      <div className="flex items-center gap-3">
        <button type="submit" className={BUTTON} disabled={pending}>
          {pending ? "Creating…" : "Create startup and founder login"}
        </button>
        <a href="/admin/crm/startups" className="text-sm text-navy-500 hover:underline">Cancel</a>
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
    <div className="space-y-4" data-onboard-done>
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5">
        <h2 className="text-lg font-semibold text-emerald-900">{r.name} is added</h2>
        <p className="text-sm text-emerald-800">
          Status: Onboarding. Nothing is shared until you set it Active on its panel.
        </p>
      </div>
      {r.login.ok ? (
        <div className="space-y-3 rounded-2xl border border-navy-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-navy-900">Founder login: share this with the founder now</h3>
          <dl className="grid gap-2 text-sm sm:grid-cols-[160px_1fr]">
            <dt className="text-navy-500">Login ID</dt>
            <dd className="font-mono text-navy-900" data-login-id>{r.startupId}</dd>
            <dt className="text-navy-500">Or sign in with</dt>
            <dd className="text-navy-900">{r.founderEmail}</dd>
            <dt className="text-navy-500">One-time password</dt>
            <dd className="font-mono text-lg tracking-wide text-navy-900" data-login-password>{r.login.password}</dd>
          </dl>
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
            This password is shown only once. The founder must set their own at first sign-in. If it is lost, use Reset password on the Users page.
          </p>
          <button
            type="button"
            className={BUTTON}
            onClick={() => navigator.clipboard.writeText(message).then(() => setCopied(true))}
          >
            {copied ? "Copied" : "Copy message for the founder"}
          </button>
        </div>
      ) : (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" data-login-error>
          The startup was added, but its login was not: {r.login.error}
        </p>
      )}
      <div className="flex gap-3 text-sm">
        <a className="rounded-lg border border-navy-200 px-3 py-2 text-navy-700 hover:bg-navy-50" href={`/admin/crm/startups?view=all&open=${r.startupId}`}>
          Open its panel
        </a>
        <a className="rounded-lg border border-navy-200 px-3 py-2 text-navy-700 hover:bg-navy-50" href="/admin/crm/startups/new">
          Add another startup
        </a>
      </div>
    </div>
  );
}
