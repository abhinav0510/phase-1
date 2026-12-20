import { asTeam, expect, MOCK, state, test } from "./helpers";

// Wherever a setting or form needs a startup or an investor, the name is picked from the full list
// (with a search box) and never typed, so it can't be misspelt.

test.describe("picking startups and investors by name", () => {
  test.afterEach(async () => {
    await fetch(`${MOCK}/__config?key=crm_editing&value=false`);
    await fetch(`${MOCK}/__reset`, { method: "POST" });
  });

  const saved = async (key: string) => (await state<{ key: string; value: unknown }>("app_config")).find((c) => c.key === key)?.value;

  test("settings lists: search, pick, remove and save", async ({ page }) => {
    await fetch(`${MOCK}/__config?key=crm_editing&value=true`);
    await asTeam(page);
    await page.goto("/admin/crm/settings");
    await page.getByRole("tab", { name: "Lists", exact: true }).click();
    const row = page.locator('[data-setting="manual_startups"]');
    const box = row.getByRole("combobox");

    // The whole list opens, with every startup in it.
    await box.click();
    await expect(row.getByRole("option")).toHaveCount((await state("startups")).length);

    // Searching narrows it; text that matches nothing can't be added.
    await box.fill("Demo Alfa");
    await expect(row.getByRole("option")).toHaveCount(0);
    await box.press("Enter");
    await expect(row.locator(".one")).toHaveCount(0);

    await box.fill("beta");
    await expect(row.getByRole("option")).toHaveCount(1);
    await box.press("Enter");
    await box.fill("alpha");
    await row.getByRole("option", { name: "Demo Alpha Foods" }).click();
    await expect(row.locator(".one")).toHaveCount(2);
    await row.getByRole("button", { name: "Save" }).click();
    await expect.poll(() => saved("manual_startups")).toEqual(["Demo Beta Labs", "Demo Alpha Foods"]);

    // After the page reloads the names are still there, and one can be taken out again.
    await expect(page.locator("[data-history]")).toContainText("Demo Beta Labs");
    await row.getByRole("button", { name: "Remove Demo Beta Labs" }).click();
    await row.getByRole("button", { name: "Save" }).click();
    await expect.poll(() => saved("manual_startups")).toEqual(["Demo Alpha Foods"]);
  });

  test("a saved name that matches no record is shown, and must be removed before saving", async ({ page }) => {
    await fetch(`${MOCK}/__config?key=crm_editing&value=true`);
    await fetch(`${MOCK}/__config?key=blocked_investors&value=${encodeURIComponent(JSON.stringify(["Demo Capitl"]))}`);
    await asTeam(page);
    await page.goto("/admin/crm/settings?group=Lists");
    const row = page.locator('[data-setting="blocked_investors"]');
    await expect(row.locator(".one.bad")).toContainText("Demo Capitl (not found)");
    await row.getByRole("combobox").fill("demo cap");
    await row.getByRole("option", { name: "Demo Capital" }).click();
    await row.getByRole("button", { name: "Save" }).click();
    await expect(row.locator("[data-edit-error]")).toContainText("no investor has this exact name");
    expect(await saved("blocked_investors")).toEqual(["Demo Capitl"]);
    await row.getByRole("button", { name: "Remove Demo Capitl" }).click();
    await row.getByRole("button", { name: "Save" }).click();
    await expect.poll(() => saved("blocked_investors")).toEqual(["Demo Capital"]);
  });

  test("investor access: grant by picking the investor and the startup", async ({ page }) => {
    await asTeam(page);
    await page.goto("/admin/portal-access");
    const form = page.locator("[data-grant-form]");
    const grant = form.getByRole("button", { name: "Grant access" });
    await expect(grant).toBeDisabled();
    await form.getByRole("combobox", { name: "Investor" }).fill("queue");
    await form.getByRole("option", { name: "Queue Ventures" }).click();
    await form.getByRole("combobox", { name: "Startup (optional)" }).fill("gamma");
    await form.getByRole("option", { name: "Demo Gamma Robotics" }).click();
    await grant.click();
    await expect(page.getByRole("row", { name: /Queue Ventures/ })).toBeVisible();
    const id = (await state<{ id: number; name: string }>("investors")).find((i) => i.name === "Queue Ventures")?.id;
    const startup = (await state<{ id: number; name: string }>("startups")).find((x) => x.name === "Demo Gamma Robotics")?.id;
    const row = (await state<{ investor_id: number; startup_id: number; granted_via: string }>("investor_portal_access")).find((r) => r.investor_id === id);
    expect(row).toMatchObject({ startup_id: startup, granted_via: "admin" });
    await expect(grant).toBeDisabled(); // the form is empty again

    // Every save on this page shows its result: revoke, open again, and an extra login email.
    const shown = page.getByRole("row", { name: /Queue Ventures/ });
    await shown.getByRole("button", { name: "Revoke" }).click();
    await expect(shown).toContainText("revoked");
    await shown.getByRole("button", { name: "Re-open" }).click();
    await expect(shown.getByRole("button", { name: "Revoke" })).toBeVisible();
    await shown.getByLabel("Extra login email").fill("partner@queue-ventures.test");
    await shown.getByRole("button", { name: "Add" }).click();
    await expect(shown.getByRole("button", { name: "Remove partner@queue-ventures.test" })).toBeVisible();
  });
});
