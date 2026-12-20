import { rampAt, RAMP } from "@/shared/lib/chart-colors";
import type { AreaSpec, BarsSpec, ChartSpec, DonutSpec, Fmt, FlowSpec, FunnelSpec, HeatSpec, ScatterSpec } from "./types";

/**
 * The hand-written SVG graphs of the admin panel. Each one fills its box at the box's real width, has a
 * tooltip, and can be reached with the keyboard. Every text goes through esc() before it reaches the page.
 */

const ENT: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ENT[c]);

const FMT: Record<Fmt, (_n: number) => string> = {
  num: (n) => n.toLocaleString("en-IN", { maximumFractionDigits: 1 }),
  inr: (n) =>
    n >= 1e7 ? `₹${(n / 1e7).toLocaleString("en-IN", { maximumFractionDigits: 1 })}Cr`
    : n >= 1e5 ? `₹${(n / 1e5).toLocaleString("en-IN", { maximumFractionDigits: 1 })}L`
    : n >= 1e3 ? `₹${(n / 1e3).toLocaleString("en-IN", { maximumFractionDigits: 1 })}K`
    : `₹${Math.round(n)}`,
  cr: (n) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 1 })} Cr`,
};
const num = FMT.num;

type Margins = { l: number; r: number; t: number; b: number };
type Row = [label: string, value: string, color?: string];

const INK = "#16233b";
const SOFT = "#43536c";
const AXIS = "#5b6b84";
const AXIS_DARK = "#a9b8d3";

/** The one tooltip, made the first time it is needed inside the admin frame. */
export const tip = {
  el(): HTMLElement {
    let t = document.querySelector<HTMLElement>(".ctip");
    if (!t) {
      t = document.createElement("div");
      t.className = "ctip";
      t.setAttribute("role", "status");
      t.hidden = true;
      (document.querySelector(".adm") ?? document.body).append(t);
    }
    return t;
  },
  show(x: number, y: number, title: string, rows: Row[]) {
    const t = tip.el();
    const h = document.createElement("b");
    h.textContent = title;
    t.replaceChildren(h);
    rows.forEach(([label, value, color]) => {
      const row = document.createElement("div");
      const key = document.createElement("i");
      const v = document.createElement("strong");
      const l = document.createElement("span");
      if (color) key.style.background = color;
      else key.hidden = true;
      v.textContent = value;
      l.textContent = label;
      row.append(key, v, l);
      t.append(row);
    });
    t.hidden = false;
    const w = t.offsetWidth;
    const hh = t.offsetHeight;
    t.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, x + 14))}px`;
    t.style.top = `${y + hh + 20 > innerHeight ? y - hh - 12 : y + 14}px`;
  },
  hide() {
    const t = document.querySelector<HTMLElement>(".ctip");
    if (t) t.hidden = true;
  },
};

/** A round axis top and how many steps reach it. */
function nice(m: number): [max: number, steps: number] {
  if (m <= 5) return [Math.max(1, Math.ceil(m)), Math.max(1, Math.ceil(m))];
  const p = 10 ** Math.floor(Math.log10(m / 4));
  const s = [1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k * 4 >= m && Number.isInteger(k)) ?? 10 * p;
  return [Math.ceil(m / s) * s, Math.ceil(m / s)];
}

const roundedTop = (x: number, y: number, w: number, h: number, r0: number) => {
  const r = Math.min(r0, w / 2, Math.max(0, h));
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
};

function axes(W: number, H: number, m: Margins, max: number, n: number, dark: boolean, fmt: (_n: number) => string) {
  let o = "";
  for (let i = 0; i <= n; i++) {
    const y = H - m.b - ((H - m.b - m.t) * i) / n;
    o += `<line x1="${m.l}" x2="${W - m.r}" y1="${y}" y2="${y}" stroke="${dark ? "#2c3c5c" : "#e6ebf2"}"/><text x="${m.l - 8}" y="${y + 4}" text-anchor="end" fill="${dark ? AXIS_DARK : AXIS}">${esc(fmt((max * i) / n))}</text>`;
  }
  return o;
}

function xlabels(W: number, H: number, m: Margins, xs: string[], pos: (_i: number) => number, dark = false) {
  const longest = Math.max(1, ...xs.map((x) => x.length));
  const step = Math.max(1, Math.ceil((xs.length * Math.max(58, longest * 7 + 10)) / (W - m.l - m.r)));
  return xs
    .map((x, i) =>
      (xs.length - 1 - i) % step
        ? ""
        : `<text x="${Math.min(W - 18, Math.max(m.l, pos(i)))}" y="${H - 6}" text-anchor="middle" fill="${dark ? AXIS_DARK : AXIS}">${esc(x)}</text>`,
    )
    .join("");
}

/** A smooth line through the points. */
export function curve(p: [number, number][]) {
  return p
    .map(([x, y], i) => {
      if (!i) return `M${x},${y}`;
      const [a, b] = p[i - 1];
      const c = (x - a) / 2.6;
      return `C${a + c},${b} ${x - c},${y} ${x},${y}`;
    })
    .join("");
}

const each = (el: Element, sel: string, f: (_n: SVGElement, _i: number) => void) =>
  el.querySelectorAll<SVGElement>(sel).forEach((n, i) => f(n, i));

const open = (href: string) => window.location.assign(href);

/** Tooltip on hover and on keyboard focus; opens the link on click or Enter. */
function hover(n: SVGElement, show: (_x: number, _y: number) => void, href?: string | null) {
  n.addEventListener("pointermove", (ev) => show(ev.clientX, ev.clientY));
  n.addEventListener("pointerleave", tip.hide);
  n.addEventListener("focus", () => {
    const r = n.getBoundingClientRect();
    show(r.left + r.width / 2, r.top);
  });
  n.addEventListener("blur", tip.hide);
  if (!href) return;
  n.addEventListener("click", () => open(href));
  n.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" || ev.key === " ") {
      ev.preventDefault();
      open(href);
    }
  });
}

const svg = (el: HTMLElement, W: number, H: number, body: string) => {
  el.innerHTML = `<svg width="${W}" height="${H}">${body}</svg>`;
};

let ids = 0;

function area(el: HTMLElement, s: AreaSpec, W: number) {
  const f = FMT[s.fmt ?? "num"];
  const H = s.h ?? 240;
  const m = { l: s.fmt && s.fmt !== "num" ? 62 : 38, r: 14, t: 12, b: 26 };
  const [max, n] = nice(Math.max(1, ...s.series.flatMap((k) => k.v.map((v) => v ?? 0))));
  const N = s.x.length;
  const X = (i: number) => (N === 1 ? (W - m.r + m.l) / 2 : m.l + ((W - m.l - m.r) * i) / (N - 1));
  const Y = (v: number) => H - m.b - ((H - m.b - m.t) * v) / max;
  const bg = s.dark ? "#14213c" : "#fff";
  const id = `g${++ids}`;
  let o =
    "<defs>" +
    s.series
      .map(
        (k, j) =>
          `<linearGradient id="${id}_${j}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${k.color}" stop-opacity="${s.dark ? 0.45 : 0.22}"/><stop offset="1" stop-color="${k.color}" stop-opacity="0"/></linearGradient>`,
      )
      .join("") +
    "</defs>" +
    axes(W, H, m, max, n, !!s.dark, f) +
    xlabels(W, H, m, s.x, X, s.dark);
  s.series.forEach((k, j) => {
    const p = k.v.flatMap((v, i): [number, number][] => (v === null ? [] : [[X(i), Y(v)]]));
    if (!p.length) return;
    const line = curve(p);
    const last = p[p.length - 1];
    o += `<path class="fade" d="${line}L${last[0]},${Y(0)}L${p[0][0]},${Y(0)}Z" fill="url(#${id}_${j})"/><path class="line" pathLength="1" d="${line}" fill="none" stroke="${k.color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${last[0]}" cy="${last[1]}" r="4.5" fill="${k.color}" stroke="${bg}" stroke-width="2"/>`;
  });
  o += `<g class="cross" visibility="hidden"><line y1="${m.t}" y2="${H - m.b}" stroke="${s.dark ? "#7f93b8" : "#98a6bb"}"/>${s.series.map((k) => `<circle r="4.5" fill="${k.color}" stroke="${bg}" stroke-width="2"/>`).join("")}</g><rect class="hit" x="${m.l - 8}" y="0" width="${W - m.l - m.r + 16}" height="${H}" fill="transparent" tabindex="0" role="img" aria-label="${esc(s.label ?? s.series.map((k) => k.name).join(" and "))}"/>`;
  svg(el, W, H, o);
  const cross = el.querySelector(".cross")!;
  const hit = el.querySelector<SVGElement>(".hit")!;
  let cur = N - 1;
  const at = (i: number, x: number, y: number) => {
    cur = i;
    cross.setAttribute("visibility", "visible");
    const l = cross.querySelector("line")!;
    l.setAttribute("x1", String(X(i)));
    l.setAttribute("x2", String(X(i)));
    each(cross, "circle", (d, j) => {
      const v = s.series[j].v[i];
      d.setAttribute("cx", String(X(i)));
      d.setAttribute("cy", String(Y(v ?? 0)));
      d.setAttribute("opacity", v === null ? "0" : "1");
    });
    tip.show(x, y, (s.titles ?? s.x)[i], s.series.map((k): Row => {
      const v = k.v[i];
      return [k.name, v === null ? "—" : f(v), k.color];
    }));
  };
  const off = () => {
    cross.setAttribute("visibility", "hidden");
    tip.hide();
  };
  const clamp = (i: number) => Math.max(0, Math.min(N - 1, i));
  hit.addEventListener("pointermove", (ev) => {
    const r = el.getBoundingClientRect();
    at(clamp(Math.round(((ev.clientX - r.left - m.l) / (W - m.l - m.r)) * (N - 1))), ev.clientX, ev.clientY);
  });
  hit.addEventListener("pointerleave", off);
  hit.addEventListener("blur", off);
  hit.addEventListener("keydown", (ev) => {
    const d = ({ ArrowLeft: -1, ArrowRight: 1 } as Record<string, number>)[ev.key];
    if (!d) return;
    ev.preventDefault();
    const r = el.getBoundingClientRect();
    const i = clamp(cur + d);
    at(i, r.left + X(i), r.top + 20);
  });
}

function bars(el: HTMLElement, s: BarsSpec, W: number) {
  const f = FMT[s.fmt ?? "num"];
  const H = s.h ?? 240;
  const m = { l: s.fmt && s.fmt !== "num" ? 62 : 38, r: 8, t: 18, b: 26 };
  const N = s.x.length;
  const K = s.series.length;
  const tot = s.x.map((_, i) => s.series.reduce((a, k) => a + k.v[i], 0));
  const [max, n] = nice(Math.max(1, ...(s.group ? s.series.flatMap((k) => k.v) : tot)));
  const band = (W - m.l - m.r) / N;
  const bw = Math.min(24, Math.max(3, s.group ? (band * 0.7 - 2 * (K - 1)) / K : band * 0.66));
  const hOf = (v: number) => ((H - m.b - m.t) * v) / max;
  const X = (i: number) => m.l + band * (i + 0.5);
  const base = H - m.b;
  let o = axes(W, H, m, max, n, false, f) + xlabels(W, H, m, s.x, X);
  s.x.forEach((_, i) => {
    const href = s.hrefs?.[i];
    const title = (s.titles ?? s.x)[i];
    o += `<g class="col${s.on === i ? " on" : ""}${href ? " link" : ""}" tabindex="0" role="${href ? "link" : "img"}" aria-label="${esc(title)}: ${s.series.map((k) => `${esc(k.name)} ${esc(f(k.v[i]))}`).join(", ")}"><rect x="${m.l + band * i}" y="${m.t}" width="${band}" height="${base - m.t}" class="slot"/><g class="grow" style="animation-delay:${Math.min(400, i * 12)}ms">`;
    if (s.group) {
      s.series.forEach((k, j) => {
        const h = hOf(k.v[i]);
        if (h) o += `<path d="${roundedTop(X(i) - (K * bw + 2 * (K - 1)) / 2 + j * (bw + 2), base - h, bw, h, 4)}" fill="${k.color}"${k.ghost?.[i] ? ' opacity=".45"' : ""}/>`;
      });
    } else {
      let y = base;
      const last = s.series.reduce((a, k, j) => (k.v[i] ? j : a), 0);
      s.series.forEach((k, j) => {
        const h = hOf(k.v[i]);
        if (!h) return;
        y -= h;
        const top = j < last ? y + 2 : y;
        const hh = Math.max(1, h - (j < last ? 2 : 0));
        o += j === last
          ? `<path d="${roundedTop(X(i) - bw / 2, top, bw, hh, 4)}" fill="${k.color}"/>`
          : `<rect x="${X(i) - bw / 2}" y="${top}" width="${bw}" height="${hh}" fill="${k.color}"/>`;
      });
    }
    o += `</g>${N <= 14 && !s.group && tot[i] ? `<text x="${X(i)}" y="${base - hOf(tot[i]) - 6}" text-anchor="middle" fill="${INK}" font-weight="600">${esc(f(tot[i]))}</text>` : ""}</g>`;
  });
  svg(el, W, H, o);
  each(el, ".col", (g, i) =>
    hover(
      g,
      (x, y) =>
        tip.show(x, y, (s.titles ?? s.x)[i], [
          ...s.series.filter((k) => k.v[i] || K < 4).map((k): Row => [k.name, f(k.v[i]), k.color]),
          ...(K > 1 && !s.group ? [["in all", f(tot[i])] as Row] : []),
        ]),
      s.hrefs?.[i],
    ),
  );
}

function donut(el: HTMLElement, s: DonutSpec, W: number) {
  const H = s.h ?? 200;
  const R = Math.min(W, H) / 2 - 4;
  const r = R * 0.68;
  const cx = W / 2;
  const cy = H / 2;
  const rows = s.rows.filter((x) => x.value > 0);
  const T = rows.reduce((a, x) => a + x.value, 0) || 1;
  const P = (q: number, rad: number) => `${cx + Math.cos(q) * rad},${cy + Math.sin(q) * rad}`;
  let a = -Math.PI / 2;
  let o = rows.length ? "" : `<circle cx="${cx}" cy="${cy}" r="${(R + r) / 2}" fill="none" stroke="${RAMP[0]}" stroke-width="${R - r}"/>`;
  rows.forEach((x) => {
    const b = a + (x.value / T) * Math.PI * 2 * 0.99999;
    const big = b - a > Math.PI ? 1 : 0;
    o += `<path class="arc${x.href ? " link" : ""}" tabindex="0" role="${x.href ? "link" : "img"}" aria-label="${esc(x.label)}: ${x.value}" d="M${P(a, R)}A${R},${R} 0 ${big} 1 ${P(b, R)}L${P(b, r)}A${r},${r} 0 ${big} 0 ${P(a, r)}Z" fill="${x.color}" stroke="#fff" stroke-width="2"/>`;
    a = b;
  });
  svg(
    el,
    W,
    H,
    `${o}<text x="${cx}" y="${cy + 4}" text-anchor="middle" class="big">${esc(s.center[0])}</text><text x="${cx}" y="${cy + 24}" text-anchor="middle" fill="${AXIS}">${esc(s.center[1])}</text>`,
  );
  each(el, ".arc", (p, i) =>
    hover(p, (x, y) => tip.show(x, y, rows[i].label, [[`${Math.round((rows[i].value / T) * 100)}% of ${num(T)}`, num(rows[i].value), rows[i].color]]), rows[i].href),
  );
}

function flow(el: HTMLElement, s: FlowSpec, W: number) {
  const H = s.h ?? 320;
  const t = 8;
  const nw = 12;
  const cols = [...new Set(s.nodes.map((n) => n.col))];
  const lw = W < 560 ? 104 : 150;
  const gap = 12;
  const T = s.nodes[0]?.v || 1;
  const most = Math.max(...cols.map((c) => s.nodes.filter((n) => n.col === c).length));
  const sc = (H - 2 * t - gap * (most - 1) - 14) / T;
  const pos: Record<string, { n: FlowSpec["nodes"][number]; x: number; y: number; h: number; out: number; in: number }> = {};
  cols.forEach((c) => {
    const ns = s.nodes.filter((n) => n.col === c);
    const hs = ns.map((n) => Math.max(3, n.v * sc));
    const total = hs.reduce((a, b) => a + b, 0);
    const g = ns.length > 1 ? Math.min(34, (H - 2 * t - total) / (ns.length - 1)) : 0;
    let y = (H - total - g * (ns.length - 1)) / 2;
    ns.forEach((n, i) => {
      pos[n.k] = { n, x: ((W - nw - lw) * c) / Math.max(1, cols.length - 1), y, h: hs[i], out: y, in: y };
      y += hs[i] + g;
    });
  });
  let o = "";
  s.links.forEach(([a, b, v]) => {
    const A = pos[a];
    const B = pos[b];
    const h = Math.max(1.5, v * sc);
    const x1 = A.x + nw;
    const mx = (x1 + B.x) / 2;
    const y1 = A.out;
    const y2 = B.in;
    A.out += h;
    B.in += h;
    o += `<path class="rib" tabindex="0" role="img" aria-label="${esc(A.n.label)} to ${esc(B.n.label)}: ${v}" d="M${x1},${y1}C${mx},${y1} ${mx},${y2} ${B.x},${y2}V${y2 + h}C${mx},${y2 + h} ${mx},${y1 + h} ${x1},${y1 + h}Z" fill="${B.n.color}"/>`;
  });
  Object.values(pos).forEach(({ n, x, y, h }) => {
    o += `<rect x="${x}" y="${y}" width="${nw}" height="${h}" rx="3" fill="${n.color}"/>`;
  });
  // Names last, so a long one on a phone is not cut by the next column's bar.
  Object.values(pos).forEach(({ n, x, y, h }) => {
    o += `<text x="${x + nw + 8}" y="${y + h / 2 - 2}" class="halo" fill="${INK}" font-weight="650">${num(n.v)}</text><text x="${x + nw + 8}" y="${y + h / 2 + 13}" class="halo" fill="${SOFT}">${esc(n.label)}</text>`;
  });
  svg(el, W, H, o);
  each(el, ".rib", (p, i) => {
    const [a, b, v] = s.links[i];
    hover(p, (x, y) =>
      tip.show(x, y, `${pos[a].n.label} → ${pos[b].n.label}`, [[`${((v / T) * 100).toFixed(1)}% ${s.of ?? "of all shared"}`, num(v), pos[b].n.color]]),
    );
  });
}

function funnel(el: HTMLElement, s: FunnelSpec, W: number) {
  const H = s.h ?? 240;
  const N = s.rows.length;
  const g = 6;
  const bh = (H - g * (N - 1)) / N;
  const lab = Math.min(190, W * 0.42);
  const FW = W - lab - 12;
  const max = Math.max(1, ...s.rows.map((r) => r.value));
  const w = (v: number) => (v ? Math.max(10, (v / max) * FW) : 0);
  let o = "";
  s.rows.forEach(({ label, value, color }, i) => {
    const y = i * (bh + g);
    const a = w(value);
    const next = s.rows[i + 1];
    const b = next ? a - (a - w(next.value)) * 0.35 : a * 0.92;
    const cx = FW / 2;
    o += `<g class="fn" tabindex="0" role="img" aria-label="${esc(label)}: ${value}">${a ? `<path d="M${cx - a / 2},${y + 4}Q${cx - a / 2},${y} ${cx - a / 2 + 4},${y}H${cx + a / 2 - 4}Q${cx + a / 2},${y} ${cx + a / 2},${y + 4}L${cx + b / 2},${y + bh}H${cx - b / 2}Z" fill="${color}"/>` : ""}<line x1="${cx + a / 2 + 4}" x2="${FW + 4}" y1="${y + bh / 2}" y2="${y + bh / 2}" stroke="#d5ddea"/><text x="${FW + 12}" y="${y + bh / 2 - 2}" fill="${INK}" font-weight="650" font-size="16">${num(value)}</text><text x="${FW + 12}" y="${y + bh / 2 + 15}" fill="${SOFT}">${esc(label)}</text></g>`;
  });
  svg(el, W, H, o);
  each(el, ".fn", (n, i) => {
    const above = i ? s.rows[i - 1].value : 0;
    hover(n, (x, y) =>
      tip.show(x, y, s.rows[i].label, [[!i ? "start" : above ? `${Math.round((s.rows[i].value / above) * 100)}% of the step above` : "", num(s.rows[i].value), s.rows[i].color]]),
    );
  });
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function heat(el: HTMLElement, s: HeatSpec, W: number) {
  const weeks = Math.max(1, Math.ceil(s.days.length / 5));
  const lx = 34;
  const c = Math.max(4, Math.min(26, (W - lx) / weeks - 3));
  const H = 24 + 5 * (c + 3);
  const max = Math.max(1, ...s.days.map((d) => d.v));
  const unit = s.unit ?? "deals shared";
  let month = "";
  let o = ["Mon", "Tue", "Wed", "Thu", "Fri"]
    .map((d, i) => `<text x="0" y="${22 + i * (c + 3) + c / 2 + 4}" fill="${AXIS}">${d}</text>`)
    .join("");
  s.days.forEach((d, i) => {
    const w = Math.floor(i / 5);
    const r = i % 5;
    const x = lx + w * (c + 3);
    const name = MON[Number(d.k.slice(5, 7)) - 1];
    if (!r && name !== month) {
      // Skip a month name when the next one would start on top of it.
      const next = s.days.findIndex((e, j) => j > i && j % 5 === 0 && e.k.slice(5, 7) !== d.k.slice(5, 7));
      if (next < 0 || ((next - i) / 5) * (c + 3) >= 28) o += `<text x="${x}" y="12" fill="${AXIS}">${name}</text>`;
      month = name;
    }
    o += `<rect class="cell${s.on === d.k ? " on" : ""}" tabindex="0" role="${d.href ? "link" : "img"}" aria-label="${esc(d.label)}: ${d.v} ${esc(unit)}" x="${x}" y="${22 + r * (c + 3)}" width="${c}" height="${c}" rx="4" fill="${d.future ? "#fff" : rampAt(d.v, max)}"${d.future ? ' stroke="#dde4ef"' : ""}/>`;
  });
  el.style.height = `${H}px`;
  svg(el, W, H, o);
  each(el, ".cell", (n, i) => {
    const d = s.days[i];
    hover(n, (x, y) => tip.show(x, y, d.label, [[d.future ? "still to come" : unit, num(d.v), rampAt(d.v, max)]]), d.href);
  });
}

function scatter(el: HTMLElement, s: ScatterSpec, W: number) {
  const H = s.h ?? 300;
  const m = { l: 44, r: 16, t: 14, b: 40 };
  const [mx, nx] = nice(Math.max(1, ...s.pts.map((p) => p.x)));
  const [my, ny] = nice(Math.max(1, ...s.pts.map((p) => p.y)));
  const X = (v: number) => m.l + ((W - m.l - m.r) * v) / mx;
  const Y = (v: number) => H - m.b - ((H - m.b - m.t) * v) / my;
  let o = axes(W, H, m, my, ny, false, num);
  for (let i = 0; i <= nx; i++) o += `<text x="${X((mx * i) / nx)}" y="${H - 22}" text-anchor="middle" fill="${AXIS}">${num((mx * i) / nx)}</text>`;
  o += `<text x="${(W + m.l) / 2}" y="${H - 4}" text-anchor="middle" fill="${AXIS}">${esc(s.xl)}</text>`;
  s.pts.forEach((p) => {
    o += `<circle class="pt" cx="${X(p.x)}" cy="${Y(p.y)}" r="${p.r ?? 6}" fill="${p.c}" fill-opacity=".8" stroke="#fff" stroke-width="2"/>`;
  });
  svg(el, W, H, `${o}<rect class="hit" width="${W}" height="${H - 34}" fill="transparent"/>`);
  const hit = el.querySelector<SVGElement>(".hit")!;
  const dots = el.querySelectorAll(".pt");
  const near = (ev: MouseEvent) => {
    const r = el.getBoundingClientRect();
    let best = -1;
    let bd = 900;
    s.pts.forEach((p, i) => {
      const d = (X(p.x) - (ev.clientX - r.left)) ** 2 + (Y(p.y) - (ev.clientY - r.top)) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  };
  hit.addEventListener("pointermove", (ev) => {
    const i = near(ev);
    dots.forEach((c, j) => c.classList.toggle("on", i === j));
    hit.style.cursor = i >= 0 && s.pts[i].href ? "pointer" : "";
    if (i < 0) tip.hide();
    else tip.show(ev.clientX, ev.clientY, s.pts[i].t, s.pts[i].rows);
  });
  hit.addEventListener("pointerleave", () => {
    tip.hide();
    dots.forEach((c) => c.classList.remove("on"));
  });
  hit.addEventListener("click", (ev) => {
    const href = s.pts[near(ev)]?.href;
    if (href) open(href);
  });
}

export function draw(el: HTMLElement, spec: ChartSpec, W: number) {
  switch (spec.type) {
    case "area":
      return area(el, spec, W);
    case "bars":
      return bars(el, spec, W);
    case "donut":
      return donut(el, spec, W);
    case "flow":
      return flow(el, spec, W);
    case "funnel":
      return funnel(el, spec, W);
    case "heat":
      return heat(el, spec, W);
    case "scatter":
      return scatter(el, spec, W);
  }
}

