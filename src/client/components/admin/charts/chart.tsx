"use client";

import { BarChart3, Table2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/shared/lib/utils";
import { draw, tip } from "./draw";
import { Legend } from "./marks";
import type { ChartSpec, Figures, Slice } from "./types";

/** One graph. It draws itself when its box gets a width (also when its tab is opened) and again on resize. */
export function Chart({ spec, ...rest }: { spec: ChartSpec } & React.HTMLAttributes<HTMLDivElement>) {
  const ref = useRef<HTMLDivElement>(null);
  const key = JSON.stringify(spec); // an inline spec is a new object on every render; redraw only when it changed
  useEffect(() => {
    const spec = JSON.parse(key) as ChartSpec;
    const el = ref.current;
    if (!el) return;
    let width = 0;
    const paint = () => {
      const w = el.clientWidth;
      if (w <= 40 || w === width) return;
      if (width) el.classList.add("still"); // animate the first drawing only
      width = w;
      draw(el, spec, w);
    };
    paint();
    const ro = new ResizeObserver(paint);
    ro.observe(el);
    return () => {
      ro.disconnect();
      tip.hide();
    };
  }, [key]);
  const h = "h" in spec ? spec.h : undefined;
  return <div ref={ref} {...rest} className={cn("chart", rest.className)} data-chart={spec.type} style={{ height: h ?? (spec.type === "donut" ? 200 : spec.type === "heat" ? 160 : 240) }} />;
}

export function FiguresTable({ head, rows }: Figures) {
  return (
    <div className="scroll figs">
      <table>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j}>{typeof c === "number" ? c.toLocaleString("en-IN") : c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A card with a graph, and a button in the corner that shows the same figures as a table. */
export function ChartCard({
  title,
  sub,
  right,
  figures,
  className,
  before,
  chart,
  spec,
  after,
  empty,
  ...rest
}: {
  title: string;
  sub?: React.ReactNode;
  right?: React.ReactNode;
  figures?: Figures;
  /** Above the graph, always shown. */
  before?: React.ReactNode;
  /** The graph itself: a spec, or ready-made content (strips, bars, grids). */
  spec?: ChartSpec;
  chart?: React.ReactNode;
  /** Under the graph, always shown (a legend). */
  after?: React.ReactNode;
  /** Shown instead of the graph when there is nothing to draw. */
  empty?: string | null;
} & Omit<React.HTMLAttributes<HTMLElement>, "title">) {
  const [table, setTable] = useState(false);
  const label = table ? "Show the graph" : "Show the figures as a table";
  return (
    <section className={cn("card", className)} {...rest}>
      <header>
        <div>
          <h2>{title}</h2>
          {sub ? <p>{sub}</p> : null}
        </div>
        {right}
        {figures && !empty ? (
          <button type="button" className="tb" title={label} aria-label={label} onClick={() => setTable(!table)}>
            {table ? <BarChart3 className="ic" aria-hidden /> : <Table2 className="ic" aria-hidden />}
          </button>
        ) : null}
      </header>
      {before}
      {empty ? <div className="empty">{empty}</div> : table && figures ? <FiguresTable {...figures} /> : (chart ?? (spec ? <Chart spec={spec} /> : null))}
      {after}
    </section>
  );
}

/** A ring of parts beside its legend. */
export function Donut({ rows, center, h = 190 }: { rows: Slice[]; center: [string, string]; h?: number }) {
  return (
    <div className="dn">
      <Chart spec={{ type: "donut", rows, center, h }} />
      <Legend items={rows} />
    </div>
  );
}
