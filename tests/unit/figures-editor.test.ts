import { describe, expect, it } from "vitest";
import { editorPeriods } from "@/shared/lib/figures-due";
import { parseFiguresEdit } from "@/server/validators/financials-upload";

const NOW = new Date("2026-11-05T06:30:00Z"); // FY 2026-27, November 2026 in IST

describe("editorPeriods (what the Financials page lets founders type)", () => {
  it("the last four finished months, three past years, four projections", () => {
    const p = editorPeriods({ years: [] }, NOW);
    expect(p.months).toEqual(["2026-10", "2026-09", "2026-08", "2026-07"]);
    expect(p.pastFys).toEqual([2025, 2024, 2023]);
    expect(p.projectionFys).toEqual([2026, 2027, 2028, 2029]);
  });
  it("crosses the year end", () => {
    expect(editorPeriods({ years: [] }, new Date("2027-02-10T06:30:00Z")).months).toEqual(["2027-01", "2026-12", "2026-11", "2026-10"]);
  });
  it("keeps older or later years a founder already has figures for", () => {
    const p = editorPeriods({ years: [{ fy_start: 2019, kind: "actual" }, { fy_start: 2031, kind: "projected" }] }, NOW);
    expect(p.pastFys).toContain(2019);
    expect(p.projectionFys.at(-1)).toBe(2031);
  });
});

describe("parseFiguresEdit", () => {
  it("saves filled rows and removes emptied ones", () => {
    const r = parseFiguresEdit(
      {
        months: [
          { month: "2026-09", revenue: "12.5", mrr: "", expenses: "1,200" },
          { month: "2026-08", revenue: "", mrr: " ", expenses: "" },
        ],
        years: [
          { fy: 2025, kind: "actual", revenue: "₹ 450" },
          { fy: 2027, kind: "projected", revenue: "" },
        ],
      },
      NOW,
    );
    expect(r).toEqual({
      ok: true,
      save: { months: [{ month: "2026-09", revenue_inr_l: 12.5, mrr_inr_l: null, expenses_inr_l: 1200 }], years: [{ fy_start: 2025, kind: "actual", revenue_inr_l: 450 }] },
      remove: { months: ["2026-08"], years: [{ fy_start: 2027, kind: "projected" }] },
    });
  });
  it("refuses unfinished months, wrong kinds of year and bad numbers", () => {
    const r = parseFiguresEdit(
      {
        months: [
          { month: "2026-11", revenue: "5" },
          { month: "2026-07", revenue: "-3", mrr: "abc" },
          { month: "garbage", revenue: "1" },
        ],
        years: [
          { fy: 2026, kind: "actual", revenue: "10" },
          { fy: 2024, kind: "projected", revenue: "10" },
          { fy: 2025, kind: "actual", revenue: "lots" },
        ],
      },
      NOW,
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors).toEqual([
      "November 2026 hasn't finished yet.",
      "July 2026: Revenue, MRR must be a number in ₹ lakh, like 12.5.",
      "One of the months isn't valid. Reload the page and try again.",
      "FY 2026-27 isn't over yet. Add it as a projection.",
      "FY 2024-25 is already over. Add it as an actual year.",
      "FY 2025-26: revenue must be a number in ₹ lakh, like 450.",
    ]);
  });
  it("nothing sent is not a save", () => {
    expect(parseFiguresEdit({ months: [], years: [] }, NOW)).toEqual({ ok: false, errors: ["Nothing has changed."] });
  });
});
