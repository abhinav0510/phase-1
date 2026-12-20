"use client";

import { BarChart3, Table2 } from "lucide-react";
import { useState } from "react";
import { fullDay, shortDay } from "@/client/components/admin/charts/build";
import { Chart, FiguresTable } from "@/client/components/admin/charts/chart";
import { Legend } from "@/client/components/admin/charts/marks";
import { HERO } from "@/shared/lib/chart-colors";

/** Weekdays per range: 30, 60 and 90 days back. */
const RANGES = [30, 60, 90] as const;

/** The navy card that leads the dashboard: deals shared today, and shares and replies per weekday. */
export function ShareHero({
  days,
  shared,
  replies,
  children,
}: {
  /** Weekdays of the last 90 days, oldest first, with how many of them fall in each range. */
  days: { day: string; age: number }[];
  shared: number[];
  /** Null when the replies could not be read. */
  replies: number[] | null;
  children: React.ReactNode;
}) {
  const [range, setRange] = useState<number>(30);
  const [table, setTable] = useState(false);
  const from = days.findIndex((d) => d.age < range);
  const d = days.slice(from).map((x) => x.day);
  const series = [
    { name: "Deals shared", color: HERO.shared, v: shared.slice(from) },
    ...(replies ? [{ name: "Replies", color: HERO.replies, v: replies.slice(from) }] : []),
  ];
  const label = table ? "Show the graph" : "Show the figures as a table";
  return (
    <section className="card navy c8">
      <header>
        <div>
          <h2>{replies ? "Deals shared and replies" : "Deals shared"}</h2>
          <p>Weekdays only. Move over the graph to read a day.</p>
        </div>
        <div className="seg">
          {RANGES.map((n) => (
            <button key={n} type="button" className={range === n ? "on" : ""} aria-pressed={range === n} onClick={() => setRange(n)}>
              {n} days
            </button>
          ))}
        </div>
        <button type="button" className="tb" title={label} aria-label={label} onClick={() => setTable(!table)}>
          {table ? <BarChart3 className="ic" aria-hidden /> : <Table2 className="ic" aria-hidden />}
        </button>
      </header>
      {children}
      {table ? (
        <FiguresTable
          head={["Day", ...series.map((s) => s.name)]}
          rows={d.map((k, i) => [fullDay(k), ...series.map((s) => s.v[i])]).reverse()}
        />
      ) : (
        <Chart spec={{ type: "area", h: 206, dark: true, label: "Deals shared and replies per day", x: d.map(shortDay), titles: d.map(fullDay), series }} />
      )}
      <Legend items={series.map((s) => ({ label: s.name, color: s.color }))} />
    </section>
  );
}
