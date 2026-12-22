"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { Loader2, PencilLine, RotateCcw, Save } from "lucide-react";
import { cn } from "@/shared/lib/utils";
import { buttonClass } from "@/client/components/founder/ui";
import { PillTabs } from "@/client/components/founder/pill-tabs";
import { reloadWithNotice, takeNotice } from "@/client/lib/notice-after-reload";
import type { EditorPeriods } from "@/shared/lib/figures-due";
import { saveFinancialFigures, type FiguresEditResult } from "../actions";
import { fyLabel, monthLabel, type Month, type Year } from "./financials-model";

type Values = Record<string, string>;
const M_FIELDS = ["revenue", "mrr", "expenses"] as const;
const COLUMN: Record<(typeof M_FIELDS)[number], keyof Month> = { revenue: "revenue_inr_l", mrr: "mrr_inr_l", expenses: "expenses_inr_l" };
const mKey = (month: string, f: string) => `m:${month}:${f}`;
const yKey = (fy: number, kind: string) => `y:${fy}:${kind}`;
const show = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));
const tidy = (s: string | undefined) => (s ?? "").trim().replace(/,/g, "");

/** A number box in ₹ lakh. */
function Amount({ id, value, onChange, label, changed }: { id: string; value: string; onChange: (_v: string) => void; label: string; changed: boolean }) {
  return (
    <input
      id={id}
      inputMode="decimal"
      autoComplete="off"
      aria-label={label}
      placeholder="—"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      data-figure={id}
      className={cn(
        "w-full min-w-[84px] rounded-lg border bg-white px-2.5 py-1.5 text-right text-sm tabular-nums text-tide outline-none transition placeholder:text-navy-200 focus:border-ocean-600 focus:ring-4 focus:ring-ocean-600/15",
        changed ? "border-amber-300 bg-amber-50/60" : "border-navy-200",
      )}
    />
  );
}

/**
 * Type the monthly and yearly figures straight into the portal, in place of the Excel
 * template: revenue, MRR and expenses for each finished month, revenue for past years, and
 * projected revenue from this year. Only what was changed is saved; clearing a row removes it.
 */
export function FiguresEditor({
  months,
  years,
  periods,
  ready,
  save: saveAction = saveFinancialFigures,
  team = false,
}: {
  months: Month[];
  years: Year[];
  periods: EditorPeriods;
  ready: boolean;
  /** Where to save: the founder's own action by default; the team passes one bound to the startup. */
  save?: (_payload: unknown) => Promise<FiguresEditResult>;
  /** Shown to the Sidana team (Edit founder details): wording for someone else's figures. */
  team?: boolean;
}) {
  const initial = useMemo(() => {
    const v: Values = {};
    for (const m of months) for (const f of M_FIELDS) v[mKey(m.month, f)] = show(m[COLUMN[f]] as number | null);
    for (const y of years) v[yKey(y.fy_start, y.kind)] = show(y.revenue_inr_l);
    return v;
  }, [months, years]);
  const [values, setValues] = useState<Values>(initial);
  const [tab, setTab] = useState("monthly");
  const [result, setResult] = useState<{ ok: true; text: string } | { ok: false; errors: string[] } | null>(null);
  const [pending, startTransition] = useTransition();
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    const saved = takeNotice("figures");
    if (saved) setResult({ ok: true, text: saved });
  }, []);

  const set = (key: string) => (v: string) => {
    setResult(null);
    setValues((old) => ({ ...old, [key]: v }));
  };
  const isChanged = (key: string) => tidy(values[key]) !== tidy(initial[key]);
  const changedKeys = Object.keys(values).filter(isChanged);
  const changedMonths = [...new Set(changedKeys.filter((k) => k.startsWith("m:")).map((k) => k.split(":")[1]))];
  const changedYears = changedKeys.filter((k) => k.startsWith("y:"));
  const count = changedMonths.length + changedYears.length;

  function save() {
    const payload = {
      months: changedMonths.map((m) => ({ month: m, revenue: values[mKey(m, "revenue")] ?? "", mrr: values[mKey(m, "mrr")] ?? "", expenses: values[mKey(m, "expenses")] ?? "" })),
      years: changedYears.map((k) => {
        const [, f, kind] = k.split(":");
        return { fy: Number(f), kind, revenue: values[k] ?? "" };
      }),
    };
    startTransition(async () => {
      const r = await saveAction(payload);
      if (!r.ok) return setResult({ ok: false, errors: r.errors });
      const parts = [r.saved ? `${r.saved} period${r.saved === 1 ? "" : "s"} saved` : null, r.removed ? `${r.removed} removed` : null].filter(Boolean);
      // A full reload redraws the charts reliably; refreshing in place can stall (see notice-after-reload).
      const text = `Figures updated: ${parts.join(", ")}. The charts are up to date.`;
      reloadWithNotice("figures", text);
      await new Promise((done) => setTimeout(done, 10_000));
      setResult({ ok: true, text: `${text.replace(" The charts are up to date.", "")} Reload the page to see your updated charts.` });
    });
  }

  const off = pending || !ready || !mounted;
  const yearTable = (fys: number[], kind: "actual" | "projected") => (
    <table className="w-full max-w-xl text-sm">
      <thead>
        <tr className="text-left text-xs font-semibold uppercase tracking-wider text-navy-400">
          <th className="py-2 pr-4 font-semibold">Financial year</th>
          <th className="py-2 text-right font-semibold">{kind === "actual" ? "Revenue" : "Expected revenue"} (₹ lakh)</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-navy-100/70">
        {fys.map((f) => {
          const key = yKey(f, kind);
          return (
            <tr key={key}>
              <td className="py-2 pr-4 font-medium text-tide">
                {fyLabel(f)}
                <span className="ml-2 text-xs font-normal text-navy-400">April {f} to March {f + 1}</span>
              </td>
              <td className="w-44 py-2">
                <Amount id={`fy-${f}-${kind}`} label={`${fyLabel(f)} ${kind === "actual" ? "revenue" : "expected revenue"}`} value={values[key] ?? ""} onChange={set(key)} changed={isChanged(key)} />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  return (
    <div id="figures-editor" className="rounded-[20px] border border-navy-100/70 bg-white p-5 shadow-soft" data-figures-editor>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-leaf-50 text-leaf-700">
            <PencilLine className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-tide">{team ? "Monthly and yearly figures" : "Your monthly and yearly figures"}</h2>
            <p className="mt-0.5 max-w-2xl text-sm text-navy-500">
              {team
                ? "The founder's figures in ₹ lakh. Saving changes them everywhere the founder's own save would: their charts, investors' view and the sheet. Clearing a month or year removes it."
                : "Type your figures here in ₹ lakh and save; your charts update straight away. Leave a box empty if you don't have that number. Clearing a month or year removes it."}
            </p>
          </div>
        </div>
        <PillTabs
          tabs={[
            { key: "monthly", label: "Monthly" },
            { key: "past", label: "Past years" },
            { key: "projections", label: "Projections" },
          ]}
          value={tab}
          onChange={setTab}
        />
      </div>

      <div className="mt-5">
        {tab === "monthly" ? (
          <div data-figures-tab="monthly">
            <p className="text-xs text-navy-400">
              {team ? `The last ${periods.months.length} months.` : "Your last four months."} Revenue is everything you earned that month; MRR is the recurring part (leave it
              empty if you have none); Expenses is everything you spent.
            </p>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[520px] text-sm">
                <thead>
                  <tr className="text-left text-xs font-semibold uppercase tracking-wider text-navy-400">
                    <th className="py-2 pr-4 font-semibold">Month</th>
                    <th className="py-2 pr-3 text-right font-semibold">Revenue</th>
                    <th className="py-2 pr-3 text-right font-semibold">MRR</th>
                    <th className="py-2 text-right font-semibold">Expenses</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-navy-100/70">
                  {periods.months.map((m) => (
                    <tr key={m} data-figures-month={m}>
                      <td className="py-2 pr-4 font-medium text-tide">{monthLabel(m)}</td>
                      {M_FIELDS.map((f, i) => (
                        <td key={f} className={cn("py-2", i < 2 ? "pr-3" : "")}>
                          <Amount
                            id={`${m}-${f}`}
                            label={`${monthLabel(m)} ${f === "mrr" ? "MRR" : f} in lakh`}
                            value={values[mKey(m, f)] ?? ""}
                            onChange={set(mKey(m, f))}
                            changed={isChanged(mKey(m, f))}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : tab === "past" ? (
          <div data-figures-tab="past">
            <p className="mb-2 text-xs text-navy-400">Your actual revenue for each full year, April to March. Investors expect at least last year&apos;s.</p>
            {yearTable(periods.pastFys, "actual")}
          </div>
        ) : (
          <div data-figures-tab="projections">
            <p className="mb-2 text-xs text-navy-400">The revenue you expect for this year, in full, and the years after it.</p>
            {yearTable(periods.projectionFys, "projected")}
          </div>
        )}
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-navy-100/70 pt-4">
        <button type="button" onClick={save} disabled={off || count === 0} className={buttonClass("primary", "sm")} data-figures-save>
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
          {pending ? "Saving…" : "Save figures"}
        </button>
        {count > 0 && !pending ? (
          <>
            <button type="button" onClick={() => { setValues(initial); setResult(null); }} className={buttonClass("ghost", "sm")}>
              <RotateCcw className="h-4 w-4" /> Undo changes
            </button>
            <span className="text-xs text-amber-700" data-figures-unsaved>
              {count} unsaved change{count === 1 ? "" : "s"}
            </span>
          </>
        ) : null}
      </div>
      {!ready ? <p className="mt-3 text-xs text-navy-400">Saving figures isn&apos;t switched on yet.</p> : null}
      {result?.ok ? (
        <p role="status" className="mt-3 text-sm text-emerald-700">{result.text}</p>
      ) : result ? (
        <div role="status" className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" data-figures-errors>
          <p className="font-semibold">Nothing was saved. Please fix these and save again:</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {result.errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
