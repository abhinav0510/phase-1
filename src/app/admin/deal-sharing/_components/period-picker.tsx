"use client";

import { useRef } from "react";
import type { PeriodKind } from "@/shared/lib/deal-sharing";

const PAGE = "/admin/deal-sharing";
const PERIODS: { kind: PeriodKind; label: string; href: string }[] = [
  { kind: "today", label: "Today", href: PAGE },
  { kind: "week", label: "This week", href: `${PAGE}?period=week` },
  { kind: "month", label: "This month", href: `${PAGE}?period=month` },
];
/** Typing a date changes it digit by digit, so wait for a pause before loading it. */
const TYPING_MS = 900;

/** Opens an address of this page, staying on the tab that is open (Deals or Graphs). */
function go(href: string) {
  const url = new URL(href, window.location.origin);
  const tab = new URLSearchParams(window.location.search).get("tab");
  if (tab) url.searchParams.set("tab", tab);
  window.location.assign(url);
}

/**
 * Today / this week / this month, or any past day or month. Plain links and GET forms, so
 * the choice is in the URL (bookmarkable, shareable). Picking a date or a month loads it.
 */
export function PeriodPicker({ kind, day, month, today }: { kind: PeriodKind; day: string; month: string; today: string }) {
  return (
    <div className="filters" data-period-picker>
      <nav aria-label="Period" className="seg">
        {PERIODS.map((t) => (
          <a
            key={t.kind}
            href={t.href}
            aria-current={kind === t.kind ? "page" : undefined}
            className={kind === t.kind ? "seg-a on" : "seg-a"}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey) return;
              e.preventDefault();
              go(t.href);
            }}
          >
            {t.label}
          </a>
        ))}
      </nav>
      <PickForm period="day" label="Pick a day" type="date" name="date" max={today} value={day} />
      <PickForm period="pickmonth" label="Pick a month" type="month" name="month" max={today.slice(0, 7)} value={month} />
    </div>
  );
}

function PickForm({ period, label, type, name, max, value }: { period: string; label: string; type: "date" | "month"; name: string; max: string; value: string }) {
  const typing = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  return (
    <form
      action={PAGE}
      method="get"
      onSubmit={(e) => {
        e.preventDefault();
        window.clearTimeout(timer.current);
        const picked = String(new FormData(e.currentTarget).get(name) ?? "");
        go(`${PAGE}?${new URLSearchParams({ period, [name]: picked })}`);
      }}
    >
      <input type="hidden" name="period" value={period} />
      <label className="row">
        {label}
        <input
          type={type}
          name={name}
          required
          min={type === "date" ? "2020-01-01" : "2020-01"}
          max={max}
          defaultValue={value}
          onKeyDown={(e) => {
            typing.current = e.key !== "Enter";
          }}
          onPointerDown={() => {
            typing.current = false;
          }}
          onChange={(e) => {
            const input = e.currentTarget;
            window.clearTimeout(timer.current);
            const load = () => {
              if (input.value !== value && input.validity.valid) input.form?.requestSubmit();
            };
            if (typing.current) timer.current = window.setTimeout(load, TYPING_MS);
            else load();
          }}
        />
      </label>
    </form>
  );
}
