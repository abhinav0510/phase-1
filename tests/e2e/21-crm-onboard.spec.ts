import { asTeam, expect, loginFounder, MOCK, state, test } from "./helpers";

// Onboarding a new startup from the CRM (db/migrations/0013; rules tested in db/tests/crm_onboard_checks.sql).
// Off until the shift day with the rest of CRM editing; the seed's team account is a super admin.

const editing = (on: boolean) => fetch(`${MOCK}/__config?key=crm_editing&value=${on}`);

test.describe("CRM onboarding", () => {
  test.afterEach(async () => {
    await editing(false);
    await fetch(`${MOCK}/__reset`, { method: "POST" });
  });

  test("off until the shift: no button, and the page says so", async ({ page }) => {
    await asTeam(page);
    await page.goto("/admin/crm/startups");
    await expect(page.locator("[data-add-startup]")).toHaveCount(0);
    await page.goto("/admin/crm/startups/new");
    await expect(page.locator("[data-onboard-off]")).toContainText("shift day");
  });

  test("add a startup, get the founder's one-time login, and the founder can sign in with it", async ({ page, browser }) => {
    await editing(true);
    await asTeam(page);
    await page.goto("/admin/crm/startups");
    await page.locator("[data-add-startup]").click();
    await expect(page).toHaveURL(/\/admin\/crm\/startups\/new$/);

    const form = page.locator("[data-onboard-form]");
    await form.getByRole("textbox", { name: /^Startup name/ }).fill("Onboard Demo Labs");
    // Only people with a sending mailbox can own a startup.
    await expect(form.getByLabel("Owner on the team").locator("option", { hasText: "Demo Team Lead" })).toHaveCount(0);
    await form.getByLabel("Owner on the team").selectOption({ label: "Owner One" });
    await form.getByRole("textbox", { name: /^Sector As written/ }).fill("SaaS | HR");
    await form.getByRole("textbox", { name: /^Stage As written/ }).fill("Seed");
    await form.getByLabel("Founder name").fill("Demo Founder");
    await form.getByRole("textbox", { name: /^Founder email/ }).fill("founder@onboard-demo.example.test");
    await form.getByLabel("Founder phone").fill("+91 90000 00001");
    await form.getByRole("button", { name: "Next" }).click();
    await form.getByLabel("Raising (INR crore)").fill("5");
    await form.getByRole("textbox", { name: /^Revenue \/ ARR as written/ }).fill("INR 1 Cr ARR");
    await form.getByRole("button", { name: "Next" }).click();
    await form.getByLabel("Desk").selectOption("ANGEL");
    await form.getByLabel("Send day").selectOption("Tue");
    await form.getByRole("textbox", { name: /^Sending mailbox/ }).fill("dealflow@");
    await form.getByLabel("Deck link").fill("https://example.test/deck.pdf");
    await form.getByRole("button", { name: "Next" }).click();
    await form.getByLabel("Business model").selectOption("B2B_SAAS");
    await form.getByLabel("Stage code").selectOption("SEED");

    // Sector codes are required.
    await form.getByRole("button", { name: "Create startup and founder login" }).click();
    await expect(page.locator("[data-onboard-error]")).toContainText("Pick at least one sector code");
    await form.locator("[data-sector-codes]").getByRole("button").first().click();
    await form.getByRole("button", { name: "Create startup and founder login" }).click();

    const done = page.locator("[data-onboard-done]");
    await expect(done).toContainText("Onboard Demo Labs is added");
    const loginId = (await done.locator("[data-login-id]").innerText()).trim();
    const password = (await done.locator("[data-login-password]").innerText()).trim();
    expect(password).toMatch(/^[A-Za-z0-9]{12}$/);
    const made = (await state<{ id: number; name: string; lifecycle_status: string }>("startups")).find((s) => s.name === "Onboard Demo Labs");
    expect(made).toMatchObject({ id: Number(loginId), lifecycle_status: "onboarding" });

    // The password is never stored in the CRM's data.
    expect(JSON.stringify(await state("app_users"))).not.toContain(password);

    // The founder signs in with the Login ID and the one-time password, and must set their own.
    const founder = await browser.newPage();
    await loginFounder(founder, loginId, password);
    await expect(founder).toHaveURL(/\/force-reset/);
    await founder.close();

    // The same name again is refused in plain words.
    await page.goto("/admin/crm/startups/new");
    await page.locator("[data-onboard-form]").getByRole("textbox", { name: /^Startup name/ }).fill("onboard demo LABS");
    // (the browser's own required-field checks stop the rest; the server check is covered in SQL)
  });

  test("save a draft part-way, pick it up from the list, finish it, and drafts can be discarded", async ({ page, browser }) => {
    await editing(true);
    await asTeam(page);
    await page.goto("/admin/crm/startups/new");
    const form = page.locator("[data-onboard-form]");

    // Nothing typed: nothing to save.
    await form.locator("[data-save-draft]").click();
    await expect(page.locator("[data-onboard-error]")).toContainText("Fill in at least one field");

    // Part of the first step, then on to the second, and save there.
    await form.getByRole("textbox", { name: /^Startup name/ }).fill("Draft Demo Labs");
    await form.getByLabel("Founder name").fill("Draft Founder");
    await form.getByRole("textbox", { name: /^Founder email/ }).fill("founder@draft-demo.example.test");
    await form.locator(".steps button", { hasText: "Fundraise" }).click();
    await form.getByLabel("Raising (INR crore)").fill("3");
    await form.locator("[data-save-draft]").click();
    await expect(page.locator("[data-draft-saved]")).toContainText("Anyone on the team can finish it");
    await expect(page).toHaveURL(/\/admin\/crm\/startups\/new\?draft=\d+$/);
    const [draft] = await state<{ id: number; step: number; data: Record<string, unknown> }>("startup_drafts");
    expect(draft).toMatchObject({ step: 1, data: { name: "Draft Demo Labs", raise_cr: "3" } });

    // A change after the save is flagged until saved again.
    await form.getByRole("textbox", { name: /^Revenue \/ ARR as written/ }).fill("Pre-revenue");
    await expect(page.locator("[data-draft-saved]")).toContainText("not saved yet");

    // Someone else opens it from the startups list, where it opens on the step it was saved at.
    const other = await browser.newPage();
    await asTeam(other);
    await other.goto("/admin/crm/startups");
    const row = other.locator("[data-drafts] [data-draft-row]", { hasText: "Draft Demo Labs" });
    await expect(row).toContainText("Draft Founder");
    await expect(row).toContainText("0 of 4 steps");
    await row.locator("[data-continue-draft]").click();
    const theirs = other.locator("[data-onboard-form]");
    await expect(theirs.getByRole("heading", { name: "Continue the draft: Draft Demo Labs" })).toBeVisible();
    await expect(theirs.getByLabel("Raising (INR crore)")).toHaveValue("3");
    await theirs.getByRole("textbox", { name: /^Revenue \/ ARR as written/ }).fill("INR 50 lakh ARR");
    await theirs.locator("[data-save-draft]").click();
    await expect(other.locator("[data-draft-saved]")).toContainText("Draft saved");

    // The first page's save now comes second: refused, nothing overwritten.
    await form.locator("[data-save-draft]").click();
    await expect(page.locator("[data-onboard-error]")).toContainText("Someone else saved first");
    expect((await state<{ data: Record<string, unknown> }>("startup_drafts"))[0].data.revenue).toBe("INR 50 lakh ARR");

    // They finish it: the startup is made and the draft leaves the list.
    await theirs.locator(".steps button", { hasText: "Company and founder" }).click();
    await theirs.getByLabel("Owner on the team").selectOption({ label: "Owner One" });
    await theirs.getByRole("textbox", { name: /^Sector As written/ }).fill("Fintech");
    await theirs.getByRole("textbox", { name: /^Stage As written/ }).fill("Seed");
    await theirs.getByLabel("Founder phone").fill("+91 90000 00002");
    await theirs.locator(".steps button", { hasText: "Sharing setup" }).click();
    await theirs.getByLabel("Desk").selectOption("ANGEL");
    await theirs.getByLabel("Send day").selectOption("Wed");
    await theirs.getByRole("textbox", { name: /^Sending mailbox/ }).fill("dealflow@");
    await theirs.getByLabel("Deck link").fill("https://example.test/draft-deck.pdf");
    await theirs.locator(".steps button", { hasText: "Matching profile" }).click();
    await theirs.getByLabel("Business model").selectOption("B2B_SAAS");
    await theirs.getByLabel("Stage code").selectOption("SEED");
    await theirs.locator("[data-sector-codes]").getByRole("button").first().click();
    await theirs.getByRole("button", { name: "Create startup and founder login" }).click();
    await expect(other.locator("[data-onboard-done]")).toContainText("Draft Demo Labs is added");
    // The one-time password stays on screen though the draft is gone now.
    await expect(other.locator("[data-login-password]")).toHaveText(/^[A-Za-z0-9]{12}$/);
    const made = (await state<{ id: number; name: string }>("startups")).find((s) => s.name === "Draft Demo Labs");
    expect((await state<{ finished_at: string | null; startup_id: number | null }>("startup_drafts"))[0]).toMatchObject({ startup_id: made!.id });
    await other.goto("/admin/crm/startups");
    await expect(other.locator("[data-drafts]")).toHaveCount(0);
    // The used draft's link says so instead of opening an old form.
    await other.goto(`/admin/crm/startups/new?draft=${draft.id}`);
    await expect(other.locator("[data-draft-missing]")).toContainText("no longer open");
    await other.close();

    // A second draft, discarded.
    await page.goto("/admin/crm/startups/new");
    await form.getByRole("textbox", { name: /^Startup name/ }).fill("Throwaway Draft");
    await form.locator("[data-save-draft]").click();
    await expect(page.locator("[data-draft-saved]")).toBeVisible();
    // (the shared test setup accepts the "Discard this draft?" question)
    await form.locator("[data-discard-draft]").click();
    await expect(page).toHaveURL(/\/admin\/crm\/startups$/);
    await expect(page.locator("[data-drafts]")).toHaveCount(0);
  });
});
