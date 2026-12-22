// The email Sidana sends investors: the full templates in CRM Settings, and each founder's own
// email on the founder portal. Seed: tests/mock/seed.mjs (email_templates, sheet_startups).
import { asFounder, asTeam, expect, ID, MOCK, state, test } from "./helpers";

test.describe("CRM email templates", () => {
  test("a template's name opens its full text", async ({ page }) => {
    await asTeam(page);
    await page.goto("/admin/crm/settings?tab=templates");
    await page.waitForLoadState("networkidle");
    const popup = page.getByRole("button", { name: /^(Got it|Next)$/ }).first();
    if (await popup.waitFor({ state: "visible", timeout: 1500 }).then(() => true, () => false)) {
      await page.getByRole("button", { name: "Dismiss all" }).or(popup).first().click();
    }
    await expect(page.locator('[data-template-link="COLD_INITIAL"]')).toBeVisible();
    await expect(page.locator("main")).toContainText("Anonymous first email to a new investor");
    await expect(page.locator("main")).toContainText("No text · inactive in the sheet");

    await page.locator('[data-template-link="INITIAL"]').click();
    await expect(page).toHaveURL(/open=INITIAL/);
    const panel = page.locator('[data-template-panel="INITIAL"]');
    await expect(panel.locator("[data-template-subject]")).toContainText("{{StartupName}} | {{Sector}} | Raising {{FundraiseAmount}}");
    await expect(panel.locator("[data-template-body]")).toContainText("Happy to set up a short call with the founder.");
    await expect(panel.locator('[data-template-body] mark[data-field="MemoBody"]')).toHaveText("{{MemoBody}}");
    await expect(panel).toContainText("the startup's write-up");
    await expect(panel).toContainText("investor's first name");
  });

  test("an HTML template is shown cleaned, without running anything", async ({ page }) => {
    await asTeam(page);
    await page.goto("/admin/crm/settings?tab=templates&open=ONBOARDING_INTRO");
    const body = page.locator('[data-template-panel="ONBOARDING_INTRO"] [data-template-body]');
    await expect(body).toContainText("Hi {{FirstName}},");
    await expect(body.locator("script")).toHaveCount(0);
    await expect(body.locator("[onclick]")).toHaveCount(0);
    await expect(body.locator("a")).not.toHaveAttribute("href", /.+/);
    expect(await page.evaluate(() => (window as unknown as { __tplRan?: number }).__tplRan)).toBeUndefined();
  });
});

test.describe("founder investor email", () => {
  test("shows the founder what investors receive", async ({ page }) => {
    await asFounder(page, ID.alpha);
    await page.locator('nav[aria-label="Portal sections"] a[href="/investor-email"]').click();
    await expect(page).toHaveURL(/\/investor-email/);
    await expect(page.getByRole("heading", { level: 1, name: "Investor Email" })).toBeVisible();

    const named = page.locator('[data-email="named"]');
    await expect(named.locator("[data-email-subject]")).toHaveText("Demo Alpha Foods | Food & Beverage | Raising 5 Cr");
    await expect(named.locator("[data-writeup]")).toContainText("makes ready meals for offices.");
    await expect(named.locator("[data-slot]").first()).toHaveText("Investor's first name");
    await expect(named.locator("img")).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as { __briefRan?: number }).__briefRan)).toBeUndefined();

    await page.getByRole("tab", { name: "Without the raise amount" }).click();
    await expect(page.locator('[data-email="named-noraise"] [data-email-subject]')).toHaveText("Demo Alpha Foods | Food & Beverage");
    await expect(page.locator('[data-email="named-noraise"]')).toContainText("(no raise shown)");

    await page.getByRole("tab", { name: "New investors (anonymous)" }).click();
    const anon = page.locator('[data-email="anonymous"]');
    await expect(anon.locator("[data-email-subject]")).toHaveText("An office ready-meals company | Raising 5 Cr");
    await expect(anon).toContainText("An office ready-meals company growing fast.");
    await expect(anon).not.toContainText("Demo Alpha Foods");
    await expect(page.locator("[data-email-note]")).toContainText("without your company name");

    await expect(page.locator('[data-followups="named"]')).toContainText("Did you get a chance to look at Demo Alpha Foods?");
    await expect(page.locator('[data-followups="anonymous"]')).toContainText("Following up on the office ready-meals company.");
    await expect(page.locator("[data-deck]")).toHaveAttribute("href", "https://bit.ly/demo-alpha");
  });

  test("a startup without a write-up sees a plain note", async ({ page }) => {
    await asFounder(page, ID.beta);
    await page.goto("/investor-email");
    await expect(page.getByText("Your investor email isn't ready to show yet")).toBeVisible();
  });
});

test.describe("editing a template", () => {
  const editing = (on: boolean) => fetch(`${MOCK}/__config?key=crm_editing&value=${on}`);
  test.afterEach(async () => {
    await editing(false);
    await fetch(`${MOCK}/__reset`, { method: "POST" });
  });

  test("read-only while editing is off", async ({ page }) => {
    await asTeam(page);
    await page.goto("/admin/crm/settings?tab=templates&open=FU1");
    await expect(page.locator('[data-template-panel="FU1"]')).toContainText("Read-only for you");
    await expect(page.locator("[data-template-body-input]")).toHaveCount(0);
  });

  test("change a template, with the sender's rules checked as you type", async ({ page }) => {
    await editing(true);
    await asTeam(page);
    await page.goto("/admin/crm/settings?tab=templates&open=INITIAL");
    const body = page.locator("[data-template-body-input]");
    const save = page.locator("[data-save-template]");
    await expect(save).toBeDisabled();

    // Taking out the write-up is refused before saving.
    await body.fill("Hi {{ContactPerson}}, have a look.");
    await expect(page.locator("[data-template-problem]")).toContainText("must keep {{MemoBody}}");
    await expect(save).toBeDisabled();
    // A field the sender doesn't fill.
    await body.fill("Hi {{Contact}},\n{{MemoBody}}");
    await expect(page.locator("[data-template-problem]")).toContainText("{{Contact}} is not a field the sender fills");

    // A good change, with a field inserted from the buttons.
    await body.fill("Hi ,\n\n{{MemoBody}}\nThanks for reading.");
    await body.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(3, 3));
    await page.locator('[data-insert-field="ContactPerson"]').click();
    await expect(body).toHaveValue("Hi {{ContactPerson}},\n\n{{MemoBody}}\nThanks for reading.");
    await expect(page.locator("[data-template-problem]")).toHaveCount(0);
    await save.click();
    await expect(page.locator('[data-template-panel="INITIAL"] [data-template-body]')).toContainText("Thanks for reading.");
    const rows = (await state("email_templates")) as { key: string; body_html: string; version: number }[];
    const row = rows.find((r) => r.key === "INITIAL")!;
    expect(row.body_html).toBe("Hi {{ContactPerson}},\n\n{{MemoBody}}\nThanks for reading.");
    expect(row.version).toBe(4);
  });

  test("an anonymous template keeps its subject and can't name the startup", async ({ page }) => {
    await editing(true);
    await asTeam(page);
    await page.goto("/admin/crm/settings?tab=templates&open=COLD_INITIAL");
    await expect(page.locator("[data-template-subject-input]")).toBeDisabled();
    await expect(page.locator('[data-insert-field="StartupName"]')).toHaveCount(0);
    await page.locator("[data-template-body-input]").fill("About {{StartupName}}\n{{MemoBody}}");
    await expect(page.locator("[data-template-problem]")).toContainText("cannot use {{StartupName}}");
    await expect(page.locator("[data-save-template]")).toBeDisabled();
  });
});
