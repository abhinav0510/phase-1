import { curve } from "./draw";
import { COL, inkOn, rampAt } from "@/shared/lib/chart-colors";
import type { Slice } from "./types";

/** Small graphs made of plain elements. They need no client code, so a server page can use them directly. */

const n = (v: number) => v.toLocaleString("en-IN");

export function Legend({ items, className = "legend" }: { items: { label: string; color: string; value?: number; href?: string }[]; className?: string }) {
  return (
    <ul className={className}>
      {items.map((i) => {
        const body = (
          <>
            <i style={{ background: i.color }} />
            {i.label}
            {i.value !== undefined ? <b>{n(i.value)}</b> : null}
          </>
        );
        return <li key={i.label}>{i.href ? <a href={i.href}>{body}</a> : body}</li>;
      })}
    </ul>
  );
}

/** One bar split into parts, with a legend. A part with a link filters the list below it. */
export function Strip({ rows, legend = true }: { rows: Slice[]; legend?: boolean }) {
  const total = rows.reduce((a, r) => a + r.value, 0) || 1;
  return (
    <>
      <div className="strip">
        {rows
          .filter((r) => r.value)
          .map((r) => {
            const props = {
              style: { flex: r.value, background: r.color },
              title: `${r.label}: ${n(r.value)} (${Math.round((r.value / total) * 100)}%)`,
              "aria-label": `${r.label}: ${n(r.value)}`,
            };
            return r.href ? <a key={r.label} href={r.href} {...props} /> : <span key={r.label} role="img" {...props} />;
          })}
      </div>
      {legend ? <Legend items={rows} /> : null}
    </>
  );
}

/** Bars lying down: a name, a bar, a number. */
export function HBars({ rows, max }: { rows: { label: string; value: number; color?: string; href?: string; note?: string }[]; max?: number }) {
  const top = max ?? Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="hb">
      {rows.map((r) => {
        const title = `${r.label}: ${n(r.value)}${r.note ? ` · ${r.note}` : ""}`;
        const body = (
          <>
            <span>{r.label}</span>
            <span className="trk">
              <i style={{ width: `${(r.value / top) * 100}%`, background: r.color ?? COL[0], ...(r.value ? {} : { minWidth: 0 }) }} />
            </span>
            <b>{n(r.value)}</b>
          </>
        );
        return r.href ? (
          <a key={r.label} className="hbr" href={r.href} title={title}>
            {body}
          </a>
        ) : (
          <div key={r.label} className="hbr" title={title}>
            {body}
          </div>
        );
      })}
    </div>
  );
}

/** A grid of counts, darker for more (e.g. sector by stage). `cells[r][c]` follows `rows` and `cols`. */
export function Matrix({ rows, cols, cells, href }: { rows: string[]; cols: string[]; cells: number[][]; href?: (_row: string, _col: string) => string }) {
  const max = Math.max(1, ...cells.flat());
  return (
    <div className="scroll">
      <table className="mx">
        <thead>
          <tr>
            <th />
            {cols.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r}>
              <th>{r}</th>
              {cols.map((c, j) => {
                const v = cells[i][j];
                return (
                  <td key={c} style={{ background: rampAt(v, max), color: inkOn(v, max) }} title={`${r} · ${c}: ${v}`}>
                    {v ? href ? <a href={href(r, c)}>{v}</a> : v : ""}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A tiny line for a tile. */
export function Spark({ values, color = COL[0], w = 96, h = 32, label }: { values: number[]; color?: string; w?: number; h?: number; /** What the line counts, shown on hover. */ label?: string }) {
  if (values.length < 2) return null;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const p = values.map((y, i): [number, number] => [2 + ((w - 8) * i) / (values.length - 1), h - 4 - ((h - 8) * (y - min)) / (max - min || 1)]);
  const last = p[p.length - 1];
  return (
    <svg className="spark" width={w} height={h} viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}>
      {label ? <title>{label}</title> : null}
      <path d={`${curve(p)}L${last[0]},${h}L${p[0][0]},${h}Z`} fill={color} opacity=".1" />
      <path d={curve(p)} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** A ring that fills up to `pct`. */
export function Ring({ pct, text, size = 64, color = "#3c8f2d" }: { pct: number; text: string; size?: number; color?: string }) {
  const r = size / 2 - 5;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} role="img" aria-label={`${pct}%`}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#dfeadb" strokeWidth="7" />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth="7" strokeLinecap="round" strokeDasharray={`${(c * pct) / 100} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      <text x="50%" y="50%" dy="5" textAnchor="middle" fontWeight="650" fill="#16233b">
        {text}
      </text>
    </svg>
  );
}
