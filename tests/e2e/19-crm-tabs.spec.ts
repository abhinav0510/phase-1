import { asFounder, asTeam, expect, ID, test } from "./helpers";

/** Let the admin page finish loading and close any welcome pop-up, so a click reaches the link. */
async function settle(page: import("@playwright/test").Page) {
  await page.waitForLoadState("networkidle");
  const popup = page.getByRole("button", { name: /^(Got it|Next)$/ }).first();
  if (await popup.waitFor({ state: "visible", timeout: 1500 }).then(() => true, () => false)) {
    await page.getByRole("button", { name: "Dismiss all" }).or(popup).first().click();
  }
}

// The read-only CRM tabs (DELIVERY-PHASES Phase 3, the agreed walkthrough design). Seed: tests/mock/seed.mjs
// (deal_board D90001-3, investor_criteria, app_config, email_templates, doc_requests, daily_report).

test.describe("CRM tabs (team only, read-only)", () => {
  test("the side menu opens the CRM Overview with today's and this week's numbers", async ({ page }) => {
    await asTeam(page);
    await settle(page);
    await page.locator('aside a[href="/admin/crm"]').click();
    await expect(page).toHaveURL(/\/admin\/crm$/);
    await expect(page.locator("[data-crm-tabs]")).toContainText("Settings");
    await expect(page.locator("[data-refreshed]")).toContainText("Read-only");
    await expect(page.locator("[data-pause-copy]")).toContainText("Sharing on (sheet copy)");

    // daily_report: today Aditya 3 + Shradha 1 first emails, 2 follow-ups; yesterday 2 more, a reply, a pass, a meeting.
    await expect(page.locator('[data-tile="shared-today"]')).toContainText("4");
    await expect(page.locator('[data-tile="shared-today"]')).toContainText("2 follow-ups sent today");
    await expect(page.locator('[data-tile="replies-week"]')).toContainText("2");
    await expect(page.locator('[data-tile="meetings-week"]')).toContainText("1");
    await expect(page.locator('[data-tile="active-deals"]')).toContainText("2");
    await expect(page.locator('[data-tile="active-deals"]')).toContainText("1 with the next action overdue");
    const activity = page.locator("[data-activity]");
    await expect(activity).toContainText("Demo Alpha Foods × Demo Capital");
    await expect(activity).toContainText("Investor replied");
    await expect(activity).not.toContainText("Duplicate sheet row"); // notes stay on the deal, not the feed
    await expect(page.locator("main")).toContainText("Shradha");
  });

  test("Startups: chips, filters and the startup panel", async ({ page }) => {
    await asTeam(page);
    await page.goto("/admin/crm");
    await settle(page);
    await page.locator("[data-crm-tabs]").getByRole("link", { name: "Startups" }).click();
    await expect(page).toHaveURL(/\/admin\/crm\/startups$/);
    const chips = page.locator("[data-chips]");
    await expect(chips).toContainText("Active 7");
    await expect(chips).toContainText("Paused 1");
    await expect(chips).toContainText("All 8");
    const cards = page.locator("[data-startup-cards]");
    await expect(cards).toContainText("Demo Alpha Foods");
    await expect(cards).not.toContainText("Demo Gamma Robotics");

    await chips.getByRole("link", { name: /Paused/ }).click();
    await expect(cards).toContainText("Demo Gamma Robotics");
    await expect(cards).not.toContainText("Demo Alpha Foods");

    await page.goto("/admin/crm/startups?view=all&bucket=C");
    await expect(page.locator("[data-startup-cards]")).toContainText("Demo Gamma Robotics");
    await expect(page.locator("[data-startup-cards]")).not.toContainText("Demo Alpha Foods");

    await page.goto("/admin/crm/startups");
    await settle(page);
    await page.locator("[data-startup-cards]").getByRole("link", { name: /Demo Alpha Foods/ }).click();
    await expect(page).toHaveURL(new RegExp(`open=${ID.alpha}`));
    const panel = page.locator("[data-crm-drawer]");
    await expect(panel).toContainText("STARTUPS + STARTUP_PROFILE + Founders Info");
    await expect(panel.locator("[data-panel-founders]")).toContainText("alpha.founder@demo.test");
    await expect(panel).toContainText("Matching profile");
    await expect(panel.locator("[data-panel-numbers]")).toContainText("Active deals");
    await expect(panel.locator("[data-panel-deals]")).toContainText("D90001");
    await expect(panel.locator("[data-panel-deals]")).toContainText("Passed Partners");

    // From the startup's deal list to the deal's own panel.
    await panel.getByRole("tab", { name: /^Deals/ }).click();
    await panel.getByRole("link", { name: "D90001" }).click();
    await expect(page).toHaveURL(/\/admin\/crm\/deals\?view=all&open=D90001/);
    await expect(page.locator("[data-crm-drawer]")).toContainText("Demo Alpha Foods");
  });

  test("Investors: chips, the table and the investor panel with criteria", async ({ page }) => {
    await asTeam(page);
    await page.goto("/admin/crm/investors");
    await expect(page.locator("[data-chips]")).toContainText("All 7");
    await expect(page.locator("main")).toContainText("Northbridge Demo Fund");
    await settle(page);
    await page.getByRole("link", { name: "Demo Capital", exact: true }).click();
    await expect(page).toHaveURL(/open=/);
    const panel = page.locator("[data-crm-drawer]");
    await expect(panel).toContainText("INVESTORS + INVESTOR_CRITERIA");
    await expect(panel.locator("[data-panel-criteria]")).toContainText("Backs packaged food and SaaS with early revenue.");
    await expect(panel.locator("[data-panel-criteria]")).toContainText("SEED – PRE_SERIES_A");
    await expect(panel).toContainText("crm.contact@demo-capital.test");
    await expect(panel.locator("[data-panel-deals]")).toContainText("Demo Alpha Foods");

    await page.goto("/admin/crm/investors?q=northbridge");
    await expect(page.locator("main")).toContainText("1 investor");
  });

  test("Follow-ups lists what is due and the scheduled emails; Deal Ops and Settings show the sheet copies", async ({ page }) => {
    await asTeam(page);
    await page.goto("/admin/crm/followups");
    const main = page.locator("main");
    await expect(main).toContainText("Send the data room link");
    await expect(main).toContainText("2d late");
    await expect(main).toContainText("Follow-up 1"); // D90003's scheduled email
    await expect(main).not.toContainText("Passed Partners"); // not active
    await expect(main).toContainText("The diary isn't in the database yet");

    await page.goto("/admin/crm/deal-ops");
    await expect(page.locator("main")).toContainText("Data room access");
    await expect(page.locator("main")).toContainText("chasing");

    await page.goto("/admin/crm/settings");
    await expect(page.locator("[data-pause-setting]")).toContainText("Sharing on");
    await expect(page.locator("main")).toContainText("cell B19 on the CONFIG tab");
    await expect(page.locator("main")).toContainText("New investors per mailbox per day");
    await expect(page.locator("main")).toContainText("09:30–18:30 IST, Mon Tue Wed Thu Fri");
    await expect(page.locator("main")).toContainText("{{StartupName}} | {{Sector}} | Raising {{FundraiseAmount}}");
    await expect(page.locator("[data-replaces]")).toContainText("PIPELINE");
  });

  test("one search box finds startups, investors and deals", async ({ page }) => {
    await asTeam(page);
    await page.goto("/admin/crm");
    await settle(page);
    await page.getByPlaceholder("Search startups, investors, deals…").fill("alpha");
    await page.getByPlaceholder("Search startups, investors, deals…").press("Enter");
    await expect(page).toHaveURL(/\/admin\/crm\/search\?q=alpha/);
    await expect(page.locator("[data-search-startups]")).toContainText("Demo Alpha Foods");
    await expect(page.locator("[data-search-deals]")).toContainText("D90001");

    await page.goto("/admin/crm/search?q=D90003");
    await expect(page.locator("[data-search-deals]")).toContainText("Queue Ventures");
    await page.goto("/admin/crm/search?q=zzzz-nothing");
    await expect(page.locator("main")).toContainText("Nothing found");
  });

  test("founders cannot open any CRM tab", async ({ page }) => {
    await asFounder(page, ID.alpha);
    for (const path of ["/admin/crm", "/admin/crm/startups", "/admin/crm/investors", "/admin/crm/settings"]) {
      await page.goto(path);
      await expect(page).not.toHaveURL(/\/admin\/crm/);
    }
    const res = await page.request.get("/admin/crm/investors?open=201");
    expect(await res.text()).not.toContain("crm.contact@demo-capital.test");
  });
});
