import "server-only";

import { readXlsxSheets } from "./xlsx-reader.mjs";

/**
 * Reads the financials template founders download from the Financials page
 * (built per download by ./financials-template.ts) and checks every row. Amounts are in ₹ lakh.
 */

export interface MonthRow {
  month: string; // YYYY-MM
  revenue_inr_l: number | null;
  mrr_inr_l: number | null;
  expenses_inr_l: number | null;
}

export interface YearRow {
  fy_start: number; // 2025 for FY 2025-26
  kind: "actual" | "projected";
  revenue_inr_l: number;
}

export type FinancialsParse =
  | { ok: true; months: MonthRow[]; years: YearRow[] }
  | { ok: false; errors: string[] };

const MAX_ROWS = 240;
const MAX_LAKH = 10_000_000;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** The Indian financial year (April to March) a date falls in, by its start year, in IST. */
export function fyStartOf(now = new Date()): number {
  const ist = new Date(now.getTime() + 5.5 * 3600 * 1000);
  return ist.getUTCMonth() >= 3 ? ist.getUTCFullYear() : ist.getUTCFullYear() - 1;
}

export function currentMonth(now = new Date()): string {
  const ist = new Date(now.getTime() + 5.5 * 3600 * 1000);
  return `${ist.getUTCFullYear()}-${String(ist.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** "2026-04", "Apr 2026", "April 2026", "04/2026", "2026-04-01", or an Excel date number. */
export function parseMonth(raw: string): string | null {
  const s = raw.trim();
  let y: number | undefined;
  let m: number | undefined;
  let hit: RegExpExecArray | null;
  if ((hit = /^(\d{4})[-/.](\d{1,2})(?:[-/.]\d{1,2})?$/.exec(s))) [y, m] = [Number(hit[1]), Number(hit[2])];
  else if ((hit = /^(\d{1,2})[-/.](\d{4})$/.exec(s))) [m, y] = [Number(hit[1]), Number(hit[2])];
  else if ((hit = /^([a-z]{3,9})\.?[\s,'-]*(\d{2}|\d{4})$/i.exec(s))) {
    const idx = MONTHS.indexOf(hit[1].slice(0, 3).toLowerCase());
    if (idx >= 0) [m, y] = [idx + 1, hit[2].length === 2 ? 2000 + Number(hit[2]) : Number(hit[2])];
  } else if (/^\d{5}(\.\d+)?$/.test(s)) {
    // Excel stores a typed date as days since 30 Dec 1899.
    const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(s)) * 86400000);
    [y, m] = [d.getUTCFullYear(), d.getUTCMonth() + 1];
  }
  if (!y || !m || m < 1 || m > 12 || y < 2000 || y > 2100) return null;
  return `${y}-${String(m).padStart(2, "0")}`;
}

/** "FY 2025-26", "2025-26", "FY25-26" or "2025-2026" -> 2025. */
export function parseFy(raw: string): number | null {
  const s = raw.trim().replace(/^fy\s*/i, "");
  const hit = /^(\d{2}|\d{4})\s*[-–/]\s*(\d{2}|\d{4})$/.exec(s);
  if (!hit) return null;
  const start = hit[1].length === 2 ? 2000 + Number(hit[1]) : Number(hit[1]);
  const end = hit[2].length === 2 ? Math.floor(start / 100) * 100 + Number(hit[2]) : Number(hit[2]);
  if (end !== start + 1 || start < 2000 || start > 2100) return null;
  return start;
}

const fyLabel = (start: number) => `FY ${start}-${String(start + 1).slice(2)}`;

/** A blank cell is null; anything else must be a number from 0 up. */
function amount(raw: string): number | null | "bad" {
  const s = raw.trim().replace(/,/g, "").replace(/^₹\s*/, "");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 && n <= MAX_LAKH ? Math.round(n * 100) / 100 : "bad";
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
const tabOf = (sheets: Map<string, string[][]>, name: string) =>
  [...sheets.entries()].find(([k]) => norm(k) === norm(name))?.[1];

/** Which column each heading is in, or the headings that are missing. */
function columns(header: string[] | undefined, wanted: Record<string, string>): Record<string, number> | string[] {
  const at: Record<string, number> = {};
  const missing: string[] = [];
  for (const [key, label] of Object.entries(wanted)) {
    const i = (header ?? []).findIndex((h) => norm(h).startsWith(norm(label)));
    if (i < 0) missing.push(label);
    else at[key] = i;
  }
  return missing.length ? missing : at;
}

export function parseFinancialsWorkbook(bytes: Uint8Array, now = new Date()): FinancialsParse {
  let sheets: Map<string, string[][]>;
  try {
    sheets = readXlsxSheets(Buffer.from(bytes));
  } catch {
    return { ok: false, errors: ["This isn't an Excel file we can read. Download the template and fill it in."] };
  }
  const errors: string[] = [];
  const add = (msg: string) => {
    if (errors.length < 20) errors.push(msg);
  };
  const thisMonth = currentMonth(now);
  const thisFy = fyStartOf(now);
  const months: MonthRow[] = [];
  const years: YearRow[] = [];

  const monthly = tabOf(sheets, "Monthly");
  const yearly = tabOf(sheets, "Yearly");
  const projections = tabOf(sheets, "Projections");
  if (!monthly && !yearly && !projections) {
    return { ok: false, errors: ['The file has no "Monthly", "Yearly" or "Projections" tab. Download the template and fill it in.'] };
  }

  if (monthly) {
    const at = columns(monthly[0], { month: "Month", revenue: "Revenue", mrr: "MRR", expenses: "Expenses" });
    if (Array.isArray(at)) add(`Monthly tab: missing the ${at.join(", ")} heading. Don't rename the template's headings.`);
    else {
      const seen = new Set<string>();
      monthly.slice(1, MAX_ROWS + 1).forEach((row, i) => {
        const cell = (k: string) => String(row[at[k]] ?? "");
        const label = `Monthly tab, row ${i + 2}`;
        // The template comes with the months filled in, so a month with no amounts is skipped.
        if (![cell("revenue"), cell("mrr"), cell("expenses")].some((v) => v.trim())) return;
        const month = parseMonth(cell("month"));
        if (!month) return add(`${label}: write the month like 2026-04.`);
        if (month > thisMonth) return add(`${label}: ${month} is in the future. Put expected revenue in the Projections tab.`);
        if (seen.has(month)) return add(`${label}: ${month} appears twice.`);
        seen.add(month);
        const values = { revenue: amount(cell("revenue")), mrr: amount(cell("mrr")), expenses: amount(cell("expenses")) };
        const bad = Object.entries(values).filter(([, v]) => v === "bad").map(([k]) => (k === "mrr" ? "MRR" : k[0].toUpperCase() + k.slice(1)));
        if (bad.length) return add(`${label}: ${bad.join(", ")} must be a number in ₹ lakh, like 12.5.`);
        months.push({ month, revenue_inr_l: values.revenue as number | null, mrr_inr_l: values.mrr as number | null, expenses_inr_l: values.expenses as number | null });
      });
    }
  }

  for (const [tab, rows, kind] of [["Yearly", yearly, "actual"], ["Projections", projections, "projected"]] as const) {
    if (!rows) continue;
    const at = columns(rows[0], { fy: "Financial year", revenue: kind === "actual" ? "Revenue" : "Projected revenue" });
    if (Array.isArray(at)) {
      add(`${tab} tab: missing the ${at.join(", ")} heading. Don't rename the template's headings.`);
      continue;
    }
    const seen = new Set<number>();
    rows.slice(1, MAX_ROWS + 1).forEach((row, i) => {
      const fyCell = String(row[at.fy] ?? "");
      const revCell = String(row[at.revenue] ?? "");
      const label = `${tab} tab, row ${i + 2}`;
      // The template comes with the years filled in, so a year with no amount is skipped.
      if (!revCell.trim()) return;
      const fy = parseFy(fyCell);
      if (fy === null) return add(`${label}: write the year like FY 2025-26.`);
      if (kind === "actual" && fy >= thisFy) return add(`${label}: ${fyLabel(fy)} isn't over yet. Put it in the Projections tab.`);
      if (kind === "projected" && fy < thisFy) return add(`${label}: ${fyLabel(fy)} is already over. Put it in the Yearly tab.`);
      if (seen.has(fy)) return add(`${label}: ${fyLabel(fy)} appears twice.`);
      seen.add(fy);
      const rev = amount(revCell);
      if (rev === "bad" || rev === null) return add(`${label}: revenue must be a number in ₹ lakh, like 450.`);
      years.push({ fy_start: fy, kind, revenue_inr_l: rev });
    });
  }

  if (errors.length) return { ok: false, errors };
  if (!months.length && !years.length) return { ok: false, errors: ["The file has no figures yet. Fill in at least one tab, then upload it again."] };
  months.sort((a, b) => a.month.localeCompare(b.month));
  years.sort((a, b) => a.fy_start - b.fy_start);
  return { ok: true, months, years };
}

export type MonthEntry =
  | { ok: true; month: MonthRow | null; year: YearRow | null }
  | { ok: false; errors: string[] };

/**
 * Check one month (and optionally one closed year's total) typed into the monthly prompt.
 * Same rules as the template: ₹ lakh, numbers from 0 up, no future month, no open year.
 */
export function parseMonthEntry(
  input: { month?: string; revenue?: string; mrr?: string; expenses?: string; fy?: string; fyRevenue?: string },
  now = new Date(),
): MonthEntry {
  const errors: string[] = [];
  let monthRow: MonthRow | null = null;
  let yearRow: YearRow | null = null;

  if (input.month) {
    const month = parseMonth(input.month);
    if (!month) errors.push("That month isn't valid.");
    else if (month >= currentMonth(now)) errors.push(`${month} hasn't finished yet.`);
    else {
      const v = { revenue: amount(input.revenue ?? ""), mrr: amount(input.mrr ?? ""), expenses: amount(input.expenses ?? "") };
      const bad = Object.entries(v).filter(([, x]) => x === "bad").map(([k]) => (k === "mrr" ? "MRR" : k[0].toUpperCase() + k.slice(1)));
      if (bad.length) errors.push(`${bad.join(", ")} must be a number in ₹ lakh, like 12.5.`);
      else if (v.revenue === null && v.mrr === null && v.expenses === null) errors.push("Add at least one amount for the month.");
      else monthRow = { month, revenue_inr_l: v.revenue as number | null, mrr_inr_l: v.mrr as number | null, expenses_inr_l: v.expenses as number | null };
    }
  }
  if (input.fy && (input.fyRevenue ?? "").trim()) {
    const start = Number(input.fy);
    const rev = amount(input.fyRevenue ?? "");
    if (!Number.isInteger(start) || start >= fyStartOf(now)) errors.push("That financial year hasn't finished yet.");
    else if (rev === "bad" || rev === null) errors.push(`${fyLabel(start)} revenue must be a number in ₹ lakh, like 180.`);
    else yearRow = { fy_start: start, kind: "actual", revenue_inr_l: rev };
  }
  if (errors.length) return { ok: false, errors };
  if (!monthRow && !yearRow) return { ok: false, errors: ["Add your figures, then save."] };
  return { ok: true, month: monthRow, year: yearRow };
}

export interface FiguresEdit {
  /** Months to save; a month with all three amounts empty is removed. */
  months: { month: string; revenue?: string; mrr?: string; expenses?: string }[];
  /** Years to save; an empty revenue removes that year. */
  years: { fy: number; kind: "actual" | "projected"; revenue?: string }[];
}

export type FiguresEditParse =
  | { ok: true; save: { months: MonthRow[]; years: YearRow[] }; remove: { months: string[]; years: { fy_start: number; kind: "actual" | "projected" }[] } }
  | { ok: false; errors: string[] };

/**
 * Check the figures typed on the Financials page. Same rules as the template: ₹ lakh,
 * numbers from 0 up, only finished months, past years as actuals and this year onwards as
 * projections. Only the rows sent change; every other month and year stays.
 */
export function parseFiguresEdit(input: FiguresEdit, now = new Date()): FiguresEditParse {
  const errors: string[] = [];
  const add = (msg: string) => {
    if (errors.length < 20) errors.push(msg);
  };
  const thisMonth = currentMonth(now);
  const thisFy = fyStartOf(now);
  const save = { months: [] as MonthRow[], years: [] as YearRow[] };
  const remove = { months: [] as string[], years: [] as { fy_start: number; kind: "actual" | "projected" }[] };

  const seenM = new Set<string>();
  for (const row of input.months.slice(0, MAX_ROWS)) {
    const month = parseMonth(row.month ?? "");
    if (!month) {
      add("One of the months isn't valid. Reload the page and try again.");
      continue;
    }
    const name = monthName(month);
    if (month >= thisMonth) {
      add(`${name} hasn't finished yet.`);
      continue;
    }
    if (seenM.has(month)) continue;
    seenM.add(month);
    const v = { revenue: amount(row.revenue ?? ""), mrr: amount(row.mrr ?? ""), expenses: amount(row.expenses ?? "") };
    const bad = Object.entries(v).filter(([, x]) => x === "bad").map(([k]) => (k === "mrr" ? "MRR" : k[0].toUpperCase() + k.slice(1)));
    if (bad.length) {
      add(`${name}: ${bad.join(", ")} must be a number in ₹ lakh, like 12.5.`);
      continue;
    }
    if (v.revenue === null && v.mrr === null && v.expenses === null) remove.months.push(month);
    else save.months.push({ month, revenue_inr_l: v.revenue as number | null, mrr_inr_l: v.mrr as number | null, expenses_inr_l: v.expenses as number | null });
  }

  const seenY = new Set<string>();
  for (const row of input.years.slice(0, 40)) {
    const fy = Number(row.fy);
    if (!Number.isInteger(fy) || fy < 2000 || fy > 2100 || (row.kind !== "actual" && row.kind !== "projected")) {
      add("One of the years isn't valid. Reload the page and try again.");
      continue;
    }
    if (row.kind === "actual" && fy >= thisFy) {
      add(`${fyLabel(fy)} isn't over yet. Add it as a projection.`);
      continue;
    }
    if (row.kind === "projected" && fy < thisFy) {
      add(`${fyLabel(fy)} is already over. Add it as an actual year.`);
      continue;
    }
    const key = `${fy}:${row.kind}`;
    if (seenY.has(key)) continue;
    seenY.add(key);
    const rev = amount(row.revenue ?? "");
    if (rev === "bad") add(`${fyLabel(fy)}: revenue must be a number in ₹ lakh, like 450.`);
    else if (rev === null) remove.years.push({ fy_start: fy, kind: row.kind });
    else save.years.push({ fy_start: fy, kind: row.kind, revenue_inr_l: rev });
  }

  if (errors.length) return { ok: false, errors };
  if (!save.months.length && !save.years.length && !remove.months.length && !remove.years.length) {
    return { ok: false, errors: ["Nothing has changed."] };
  }
  return { ok: true, save, remove };
}

const LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthName = (m: string) => `${LONG[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
