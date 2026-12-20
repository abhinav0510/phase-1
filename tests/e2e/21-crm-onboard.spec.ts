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
});
