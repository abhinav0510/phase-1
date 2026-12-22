import { asFounder, expect, ID, MOCK, state, test } from "./helpers";

// Typing figures on the Financials page, in place of the Excel template.
const ist = new Date(Date.now() + 5.5 * 3600 * 1000);
const monthsAgo = (n: number) => {
  const d = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() - n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};
const FY = ist.getUTCMonth() >= 3 ? ist.getUTCFullYear() : ist.getUTCFullYear() - 1;
const months = async () => (await state("startup_financial_months")).filter((m) => m.startup_id === ID.zeta);
const years = async () => (await state("startup_financial_years")).filter((y) => y.startup_id === ID.zeta);

test.describe("typing figures on the Financials page", () => {
  // Start and end clean: other tests leave figures behind for the same founder.
  const reset = async () => {
    await fetch(`${MOCK}/__reset`, { method: "POST" });
  };
  test.beforeEach(reset);
  test.afterEach(reset);

  test("months, past years and projections are saved, and a cleared month is removed", async ({ page }) => {
    const last = monthsAgo(1);
    const before = monthsAgo(2);
    await asFounder(page, ID.zeta);
    await page.goto("/financials");
    const editor = page.locator("[data-figures-editor]");
    await expect(editor).toBeVisible();
    await expect(editor.locator("[data-figures-save]")).toBeDisabled();
    // Only the last four finished months are asked for.
    await expect(editor.locator("[data-figures-month]")).toHaveCount(4);
    await expect(editor.locator("[data-figures-month]").first()).toHaveAttribute("data-figures-month", last);
    await expect(editor.locator(`[data-figures-month="${monthsAgo(0)}"]`)).toHaveCount(0);
    await expect(editor.locator(`[data-figures-month="${monthsAgo(5)}"]`)).toHaveCount(0);
    await editor.locator(`[data-figure="${last}-revenue"]`).fill("12.5");
    await editor.locator(`[data-figure="${last}-mrr"]`).fill("10");
    await editor.locator(`[data-figure="${last}-expenses"]`).fill("1,400");
    await editor.locator(`[data-figure="${before}-revenue"]`).fill("11");
    await editor.getByRole("tab", { name: "Past years" }).click();
    await editor.locator(`[data-figure="fy-${FY - 1}-actual"]`).fill("140");
    await editor.getByRole("tab", { name: "Projections" }).click();
    await editor.locator(`[data-figure="fy-${FY}-projected"]`).fill("300");
    await expect(editor.locator("[data-figures-unsaved]")).toHaveText("4 unsaved changes");
    await editor.locator("[data-figures-save]").click();

    await expect(page.getByRole("status")).toContainText("Figures updated: 4 periods saved.");
    expect((await months()).map((m) => [m.month, m.revenue_inr_l, m.mrr_inr_l, m.expenses_inr_l]).sort()).toEqual(
      [[before, 11, null, null], [last, 12.5, 10, 1400]].sort(),
    );
    expect((await years()).map((y) => [y.fy_start, y.kind, y.revenue_inr_l]).sort()).toEqual([[FY - 1, "actual", 140], [FY, "projected", 300]]);
    // Saved values come back in the boxes, and the yearly table shows them.
    await expect(page.locator(`[data-figure="${last}-revenue"]`)).toHaveValue("12.5");
    await expect(page.getByRole("cell", { name: `FY ${FY - 1}-${String(FY).slice(2)}` }).first()).toBeVisible();

    // Clearing a month removes it; the other month stays.
    await page.locator(`[data-figure="${before}-revenue"]`).fill("");
    await page.locator("[data-figures-save]").click();
    await expect(page.getByRole("status")).toContainText("1 removed");
    expect((await months()).map((m) => m.month)).toEqual([last]);
  });

  test("a wrong number is refused and nothing is saved", async ({ page }) => {
    const last = monthsAgo(1);
    await asFounder(page, ID.zeta);
    await page.goto("/financials");
    const editor = page.locator("[data-figures-editor]");
    await editor.locator(`[data-figure="${last}-revenue"]`).fill("about 5");
    await editor.locator("[data-figures-save]").click();
    await expect(editor.locator("[data-figures-errors]")).toContainText("Revenue must be a number in ₹ lakh");
    expect(await months()).toEqual([]);
  });
});
