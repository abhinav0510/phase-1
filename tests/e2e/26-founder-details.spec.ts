import { asTeam, expect, ID, MOCK, state, test } from "./helpers";

// The team edits what a founder entered: profile answers and monthly/yearly figures.
const ist = new Date(Date.now() + 5.5 * 3600 * 1000);
const monthsAgo = (n: number) => {
  const d = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() - n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

test.describe("Edit founder details (team)", () => {
  const reset = async () => {
    await fetch(`${MOCK}/__reset`, { method: "POST" });
  };
  test.beforeEach(reset);
  test.afterEach(reset);

  test("the team changes a founder's answers; the review status stays", async ({ page }) => {
    await asTeam(page);
    await page.goto(`/admin/startups/${ID.epsilon}`);
    await page.locator("[data-founder-details-link]").click();
    await expect(page.getByRole("heading", { name: "Edit founder details" })).toBeVisible();
    const save = page.locator("[data-save-founder-profile]");
    await expect(save).toBeDisabled();
    await expect(page.locator("#fd-one_liner")).toHaveValue("Demo fintech one-liner");
    await page.locator("#fd-one_liner").fill("Payments for kirana stores");
    await page.locator("#fd-website").fill("https://epsilon.example.test");
    await expect(page.locator("[data-founder-unsaved]")).toContainText("2 changed");
    await save.click();
    await expect(page.getByRole("status")).toContainText("Saved 2 answers");
    const row = (await state("startup_profiles")).find((p) => p.startup_id === ID.epsilon);
    expect(row.answers.one_liner).toBe("Payments for kirana stores");
    expect(row.answers.website).toBe("https://epsilon.example.test");
    // Untouched answers stay, even one from before today's options.
    expect(row.answers.sector).toBe("FinTech");
    expect(row.status).toBe("submitted");
    await expect(page.locator("#fd-one_liner")).toHaveValue("Payments for kirana stores");
  });

  test("a wrong answer is refused", async ({ page }) => {
    await asTeam(page);
    await page.goto(`/admin/startups/${ID.epsilon}/founder-details`);
    await page.locator("#fd-website").fill("not a link");
    await page.locator("[data-save-founder-profile]").click();
    await expect(page.locator("[data-edit-error]")).toContainText("must be a full link");
    expect((await state("startup_profiles")).find((p) => p.startup_id === ID.epsilon).answers.website).toBeUndefined();
  });

  test("the team corrects figures, further back than the founder is asked", async ({ page }) => {
    const old = monthsAgo(9);
    await asTeam(page);
    await page.goto(`/admin/startups/${ID.epsilon}/founder-details?tab=figures`);
    const editor = page.locator("[data-figures-editor]");
    await expect(editor).toContainText("The last 24 months.");
    await editor.locator(`[data-figure="${old}-revenue"]`).fill("33");
    await editor.locator("[data-figures-save]").click();
    await expect(page.getByRole("status")).toContainText("1 period saved");
    const months = (await state("startup_financial_months")).filter((m) => m.startup_id === ID.epsilon);
    expect(months.map((m) => [m.month, m.revenue_inr_l])).toContainEqual([old, 33]);
  });
});
