// Which figures a founder should be asked for next, after their first template upload.
// Plain functions (no I/O) so they are unit-tested on their own. Dates are worked out in IST.

const NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const ist = (now: Date) => new Date(now.getTime() + 5.5 * 3600 * 1000);
const ym = (y: number, m0: number) => {
  const d = new Date(Date.UTC(y, m0, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

/** "2026-10" -> "October 2026". */
export function longMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${NAMES[m - 1]} ${y}`;
}
export const fyName = (start: number) => `FY ${start}-${String(start + 1).slice(2)}`;

export interface FiguresDue {
  /** The month to ask for (YYYY-MM), or null when the months are up to date. */
  month: string | null;
  /** Start year of the financial year whose total to ask for, or null. */
  fy: number | null;
}

/** How far back the prompt reaches when months are missing; older gaps are for a fresh upload. */
const LOOKBACK = 12;

/**
 * A month is due from the 2nd of the month after it, until it is filled. When several are
 * missing, the oldest within the last 12 months comes first. A closed financial year's
 * total is due from 2 April, but only for founders who have uploaded yearly figures before.
 * Founders who have never uploaded are not asked at all: they start with the template.
 */
export function figuresDue(
  months: { month: string }[],
  years: { fy_start: number; kind: string }[],
  now = new Date(),
): FiguresDue {
  if (months.length === 0 && years.length === 0) return { month: null, fy: null };
  const t = ist(now);
  const y = t.getUTCFullYear();
  const m0 = t.getUTCMonth();
  const day = t.getUTCDate();

  let month: string | null = null;
  if (months.length) {
    // The newest month that is due: last month from the 2nd, else the month before it.
    const latestDue = day >= 2 ? ym(y, m0 - 1) : ym(y, m0 - 2);
    const have = new Set(months.map((r) => r.month));
    const newest = [...have].sort().at(-1)!;
    for (let back = LOOKBACK - 1; back >= 0; back--) {
      const [ly, lm] = latestDue.split("-").map(Number);
      const candidate = ym(ly, lm - 1 - back);
      // Only gaps after what they already have; a month before their first upload isn't "missing".
      if (candidate > newest && !have.has(candidate)) {
        month = candidate;
        break;
      }
    }
  }

  let fy: number | null = null;
  if (years.length) {
    // FY runs April to March; the last closed one is due from 2 April.
    const thisFyStart = m0 >= 3 ? y : y - 1;
    const closed = m0 === 3 && day < 2 ? thisFyStart - 2 : thisFyStart - 1;
    if (!years.some((r) => r.kind === "actual" && r.fy_start === closed)) fy = closed;
  }
  return { month, fy };
}

export interface TemplatePeriods {
  /** Months to list on the Monthly tab (YYYY-MM), oldest first. */
  months: string[];
  /** The last closed financial year, for the Yearly tab. */
  previousFy: number;
  /** This financial year and the three after it, for the Projections tab. */
  projectionFys: number[];
}

/**
 * The months and years the downloaded template comes filled in with, so founders only type
 * numbers. Months run from April of the financial year of the newest due month (due from
 * the 2nd of the month after it, like the monthly prompt) up to that month. On 7 Nov 2026:
 * Apr–Oct 2026, FY 2025-26, and FY 2026-27 to FY 2029-30.
 */
export function templatePeriods(now = new Date()): TemplatePeriods {
  const t = ist(now);
  const y = t.getUTCFullYear();
  const m0 = t.getUTCMonth();
  const latestDue = t.getUTCDate() >= 2 ? ym(y, m0 - 1) : ym(y, m0 - 2);
  const [dy, dm] = latestDue.split("-").map(Number);
  const dueFy = dm >= 4 ? dy : dy - 1;
  const months: string[] = [];
  for (let i = 0; ; i++) {
    const m = ym(dueFy, 3 + i);
    months.push(m);
    if (m === latestDue) break;
  }
  const thisFy = m0 >= 3 ? y : y - 1;
  return { months, previousFy: thisFy - 1, projectionFys: [thisFy, thisFy + 1, thisFy + 2, thisFy + 3] };
}

const SHORT = NAMES.map((n) => n.slice(0, 3));
/** "2026-04" -> "Apr 2026", the way the template lists months. */
export const shortMonth = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return `${SHORT[m - 1]} ${y}`;
};

export interface EditorPeriods {
  /** The last finished months (YYYY-MM), newest first: four for founders, more for the team. */
  months: string[];
  /** Closed financial years for actual revenue, newest first. */
  pastFys: number[];
  /** This financial year and later, for projected revenue. */
  projectionFys: number[];
}

/** How many past months the Financials page asks for. */
export const EDITOR_MONTHS = 4;

/**
 * What the Financials page lets founders type, in place of the Excel template: the last four
 * finished months, the last three closed years, and this year plus three as projections.
 * Years they already have figures for are added, so no saved year is out of reach.
 */
export function editorPeriods(
  saved: { years: { fy_start: number; kind: string }[] },
  now = new Date(),
  monthCount = EDITOR_MONTHS,
): EditorPeriods {
  const t = ist(now);
  const y = t.getUTCFullYear();
  const m0 = t.getUTCMonth();
  const thisFy = m0 >= 3 ? y : y - 1;
  const months = Array.from({ length: monthCount }, (_, i) => ym(y, m0 - 1 - i));
  const past = new Set([thisFy - 1, thisFy - 2, thisFy - 3]);
  const ahead = new Set([thisFy, thisFy + 1, thisFy + 2, thisFy + 3]);
  for (const r of saved.years) {
    if (r.kind === "actual" && r.fy_start < thisFy) past.add(r.fy_start);
    if (r.kind === "projected" && r.fy_start >= thisFy) ahead.add(r.fy_start);
  }
  return { months, pastFys: [...past].sort((a, b) => b - a), projectionFys: [...ahead].sort((a, b) => a - b) };
}
