import { asFounder, asTeam, expect, ID, test } from "./helpers";

/** Let the admin page finish loading and close any welcome pop-up, so a click reaches the link. */
async function settle(page: import("@playwright/test").Page) {
  await page.waitForLoadState("networkidle");
  const popup = page.getByRole("button", { name: /^(Got it|Next)$/ }).first();
  if (await popup.waitFor({ state: "visible", timeout: 1500 }).then(() => true, () => false)) {
    await page.getByRole("button", { name: "Dismiss all" }).or(popup).first().click();
  }
}

// CRM read-only screens (DELIVERY-PHASES Phase 3). Seed: three demo deals in tests/mock/seed.mjs.
//   D90001 Alpha × Demo Capital: interested, 2 days late, 2 emails sent, a reply in the mail log.
//   D90002 Alpha × Passed Partners: passed, not active (late date, but never "late").
//   D90003 Beta × Queue Ventures: active, follow-up 1 scheduled.

test.describe("CRM deals (team only, read-only)", () => {
  test("the board counts active and overdue deals and opens a deal", async ({ page }) => {
    await asTeam(page);
    await page.goto("/admin/crm/deals");
    const totals = page.locator("[data-totals]");
    await expect(totals).toContainText("Active 2");
    await expect(totals).toContainText("Overdue 1");
    await expect(totals).toContainText("All deals 3");
    await expect(page.locator("main")).toContainText("Queue Ventures");
    await expect(page.locator("main")).not.toContainText("Passed Partners"); // not active

    // A click opens the deal's panel (the walkthrough design); the panel links to the full page.
    await settle(page);
    await page.getByRole("link", { name: "D90001" }).click();
    await expect(page).toHaveURL(/open=D90001/);
    const panel = page.locator("[data-crm-drawer]");
    await expect(panel.locator("[data-deal-badges]")).toContainText("interested");
    await expect(panel).toContainText("Send the data room link");
    await expect(panel.locator("[data-panel-timeline]")).toContainText("Investor replied");
    // The panel is on screen before the page's scripts have loaded. It listens for Escape from the moment
    // it locks the page behind it, so wait for that (a slow CI machine pressed the key too early).
    await expect(page.locator("body")).toHaveCSS("overflow", "hidden");
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
    await expect(page).not.toHaveURL(/open=/);

    await page.getByRole("link", { name: "D90001" }).click();
    await page.getByRole("link", { name: "Open the full deal page" }).click();
    await expect(page).toHaveURL(/\/admin\/crm\/deals\/D90001$/);
    await expect(page.locator("[data-deal-badges]")).toContainText("interested");

    await page.getByRole("link", { name: "Back to deals" }).click();
    await expect(page).toHaveURL(/\/admin\/crm\/deals$/);
  });

  test("the All view shows inactive deals without marking them late", async ({ page }) => {
    await asTeam(page);
    await page.goto("/admin/crm/deals?view=all");
    const row = page.locator("tr", { hasText: "D90002" });
    await expect(row).toContainText("Passed Partners");
    await expect(row).not.toContainText("late");
    await expect(page.locator("tr", { hasText: "D90001" })).toContainText("2d late");
  });

  test("a deal page shows its facts, contact, emails, thread, timeline and meetings", async ({ page }) => {
    await asTeam(page);
    const res = await page.goto("/admin/crm/deals/D90001");
    expect(res?.status()).toBe(200);
    const main = page.locator("main");
    await expect(main).toContainText("Demo Alpha Foods × Demo Capital");
    await expect(page.locator("[data-deal-badges]")).toContainText("interested");
    await expect(page.locator("[data-deal-badges]")).toContainText("replied");
    await expect(page.locator("[data-deal-facts]")).toContainText("Send the data room link");
    await expect(page.locator("[data-deal-facts]")).toContainText("2d late");
    await expect(page.locator("[data-deal-facts]")).toContainText("Wants the data room (interested)");
    await expect(page.locator("[data-deal-contacts]")).toContainText("crm.contact@demo-capital.test");
    await expect(main).toContainText("Follow-up 1");
    // The mail log thread, with Gmail's escaping undone and the investor's reply marked.
    const mail = page.locator("[data-deal-mail]");
    await expect(mail).toContainText("Demo Capital's thesis");
    await expect(mail).toContainText("From the investor side");
    await expect(mail).toContainText("Gist: Wants the data room");
    // Timeline: plain words, and the sheet's missing date is said, not invented.
    const timeline = page.locator("[data-deal-timeline]");
    await expect(timeline).toContainText("Deal shared");
    await expect(timeline).toContainText("Investor replied");
    await expect(timeline).toContainText("date not recorded");
    await expect(timeline).toContainText("Duplicate sheet row merged into D90001");
    // Meetings between Demo Alpha Foods and Demo Capital.
    await expect(page.locator("[data-deal-meetings]")).toContainText("upcoming");
  });

  test("a deal with nothing sent yet and an unknown code", async ({ page }) => {
    await asTeam(page);
    await page.goto("/admin/crm/deals/D90003");
    await expect(page.locator("main")).toContainText("scheduled");
    await expect(page.locator("main")).toContainText("The mail log has no emails for this deal's thread.");
    // Unknown or malformed codes show the not-found page (the admin loading screen means the
    // status is already 200 by then, as for an unknown startup).
    for (const path of ["/admin/crm/deals/D99999", "/admin/crm/deals/not-a-code"]) {
      await page.goto(path);
      await expect(page.locator("body")).toContainText(/not found/i);
      await expect(page.locator("body")).not.toContainText("Application error");
    }
  });

  test("founders cannot open the CRM", async ({ page }) => {
    await asFounder(page, ID.alpha);
    await page.goto("/admin/crm/deals/D90001");
    await expect(page).not.toHaveURL(/\/admin\/crm/);
    await expect(page.locator("body")).not.toContainText("crm.contact@demo-capital.test");
  });
});
