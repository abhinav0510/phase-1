import { CATEGORY_COLOR } from "@/shared/lib/chart-colors";
import { CATEGORY_LABEL, isResponse, type DealCategory, type DealPair } from "@/shared/lib/deal-sharing";
import { STAGES } from "@/shared/lib/sector-taxonomy";
import type { Figures, FlowSpec } from "./types";

/** Turns lists of records into what a graph needs (plain functions, no reads). */

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
/** "18 Dec" */
export const shortDay = (day: string) => `${Number(day.slice(8, 10))} ${MON[Number(day.slice(5, 7)) - 1]}`;
/** "Fri, 18 Dec 2026" */
export const fullDay = (day: string) => `${WDAY[new Date(`${day}T00:00:00Z`).getUTCDay()]}, ${shortDay(day)} ${day.slice(0, 4)}`;

/** A stored code as words: "term_sheet" → "term sheet". */
export const words = (code: string) => code.replace(/_/g, " ");

export const tally = <T>(xs: T[], f: (_x: T) => string | null | undefined) => {
  const m: Record<string, number> = {};
  for (const x of xs) {
    const k = f(x);
    if (k) m[k] = (m[k] ?? 0) + 1;
  }
  return m;
};

/** Weekdays (Mon to Fri) of the last `days` days up to `today`, oldest first. `keep` adds back a weekend day. */
export function weekdaysBack(days: number, today: string, keep?: (_day: string) => boolean): string[] {
  const out: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = addDays(today, -i);
    const w = new Date(`${d}T00:00:00Z`).getUTCDay();
    if ((w && w < 6) || keep?.(d)) out.push(d);
  }
  return out;
}

/** Counts per week (Monday first) for the last `weeks` weeks, the current one last. */
export function perWeek(days: (string | null | undefined)[], weeks: number, today: string): { from: string; label: string; count: number }[] {
  const dow = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  const monday = addDays(today, -dow);
  return Array.from({ length: weeks }, (_, i) => {
    const from = addDays(monday, -7 * (weeks - 1 - i));
    const to = addDays(from, 7);
    return { from, label: shortDay(from), count: days.filter((d) => d && d.slice(0, 10) >= from && d.slice(0, 10) < to).length };
  });
}

/** How many existed at the end of each of the last `months` months (and now). */
export function growth(created: (string | null | undefined)[], months: number, today: string): { label: string; count: number }[] {
  const [y, m] = today.split("-").map(Number);
  return Array.from({ length: months }, (_, i) => {
    const end = new Date(Date.UTC(y, m - 1 - (months - 1 - i) + 1, 1)).toISOString().slice(0, 10);
    const label = new Date(Date.UTC(y, m - 1 - (months - 1 - i), 1));
    return { label: `${MON[label.getUTCMonth()]} ${String(label.getUTCFullYear()).slice(2)}`, count: created.filter((c) => c && c.slice(0, 10) < end).length };
  });
}

const NOT_SET = "Not set";

/** Counts in a grid. Rows and columns are the biggest groups, with "Not set" last; what is left goes to "Other" (rows) or is dropped (columns). */
export function grid<T>(
  items: T[],
  row: (_x: T) => (string | null | undefined)[] | string | null | undefined,
  col: (_x: T) => (string | null | undefined)[] | string | null | undefined,
  opts: { rows?: number; cols?: number; order?: string[] } = {},
): { rows: string[]; cols: string[]; cells: number[][]; figures: Figures } {
  const asList = (v: ReturnType<typeof row>) => (Array.isArray(v) ? v : [v]).filter((x): x is string => !!x?.trim()).map((x) => x.trim());
  const pairs = items.flatMap((x) => asList(row(x)).flatMap((r) => asList(col(x)).map((c): [string, string] => [r, c])));
  const top = (i: 0 | 1, n: number) =>
    Object.entries(tally(pairs, (p) => p[i]))
      .sort((a, b) => Number(a[0] === NOT_SET) - Number(b[0] === NOT_SET) || b[1] - a[1])
      .slice(0, n)
      .map(([k]) => k);
  const allRows = new Set(pairs.map((p) => p[0])).size;
  const rows = top(0, opts.rows ?? 8);
  const known = new Set(rows);
  if (allRows > rows.length) rows.push("Other");
  const order = opts.order ?? [];
  const rank = (c: string) => (order.indexOf(c) < 0 ? 99 : order.indexOf(c));
  const cols = top(1, opts.cols ?? 6).sort((a, b) => rank(a) - rank(b));
  const cells = rows.map(() => cols.map(() => 0));
  for (const [r, c] of pairs) {
    const j = cols.indexOf(c);
    const i = rows.indexOf(known.has(r) ? r : "Other");
    if (i >= 0 && j >= 0) cells[i][j]++;
  }
  return { rows, cols, cells, figures: { head: ["", ...cols], rows: rows.map((r, i) => [r, ...cells[i]]) } };
}

/** Startups per main sector and stage. Every startup is counted once; one without a sector or stage goes to "Not set". */
export const sectorStage = (startups: { sector: string | null; stage: string | null }[]) =>
  grid(startups, (s) => s.sector ?? NOT_SET, (s) => s.stage ?? NOT_SET, { rows: 10, cols: 8, order: STAGES.map((s) => s.label) });

/** Where every shared deal ended up: shared → replied or not → kind of reply. */
export function dealFlow(pairs: DealPair[], h = 340): { spec: FlowSpec; figures: Figures } {
  const t = tally(pairs, (p) => p.category) as Partial<Record<DealCategory, number>>;
  const n = (c: DealCategory) => t[c] ?? 0;
  const CATS = Object.keys(CATEGORY_LABEL) as DealCategory[];
  const kinds = CATS.filter((c) => isResponse(c) && n(c));
  const replied = kinds.reduce((a, c) => a + n(c), 0);
  const node = (k: DealCategory, col: number) => ({ k: k as string, label: CATEGORY_LABEL[k], v: n(k), color: CATEGORY_COLOR[k], col });
  return {
    spec: {
      type: "flow",
      h,
      nodes: [
        { k: "all", label: "Deals shared", v: pairs.length, color: "#14213c", col: 0 },
        ...(replied ? [{ k: "rep", label: "Investor replied", v: replied, color: "#0a6ab0", col: 1 }] : []),
        ...(n("none") ? [node("none", 1)] : []),
        ...(n("bounced") ? [node("bounced", 1)] : []),
        ...kinds.map((c) => node(c, 2)),
      ],
      links: [
        ...(replied ? [["all", "rep", replied] as [string, string, number]] : []),
        ...(["none", "bounced"] as const).filter(n).map((c): [string, string, number] => ["all", c, n(c)]),
        ...kinds.map((c): [string, string, number] => ["rep", c, n(c)]),
      ],
    },
    figures: {
      head: ["Outcome", "Deals", "Share"],
      rows: CATS.map((c) => [CATEGORY_LABEL[c], n(c), `${Math.round((n(c) / (pairs.length || 1)) * 100)}%`]),
    },
  };
}
