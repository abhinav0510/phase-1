import { asTeam, expect, MOCK, state, test } from "./helpers";

// Editing in the CRM (FINAL-SHIFT-DESIGN.md §3). Off until the shift day (app_config crm_editing); the
// signed-in team account is the seed's super admin. The database rules themselves are tested in SQL
// (db/tests/crm_edit_checks.sql, crm_sheet_copy_checks.sql); these check the screens.

const editing = (on: boolean) => fetch(`${MOCK}/__config?key=crm_editing&value=${on}`);

test.describe("CRM editing", () => {
  test.afterEach(async () => {
    await editing(false);
    await fetch(`${MOCK}/__reset`, { method: "POST" });
  });

  test("while editing is off the CRM stays read-only", async ({ page }) => {
    await asTeam(page);
    await page.goto("/admin/crm/settings");
    await expect(page.locator("[data-refreshed]")).toContainText("Read-only");
    await expect(page.locator("[data-settings-editor]")).toHaveCount(0);
    await page.goto("/admin/crm/deals?open=D90001");
    await expect(page.locator("[data-deal-badges]")).toBeVisible();
    await expect(page.locator("[data-record-edit]")).toHaveCount(0);
  });

  test("settings: change a cap, see it saved and in the history", async ({ page }) => {
    await editing(true);
    await asTeam(page);
    await page.goto("/admin/crm/settings");
    await expect(page.locator("[data-refreshed]")).toContainText("Editing on");
    await page.getByRole("tab", { name: "Sending", exact: true }).click();
    const cap = page.locator('[data-setting="daily_new_sends_per_mailbox"]');
    await expect(cap.getByRole("textbox")).toHaveValue("25");
    await cap.getByRole("textbox").fill("30");
    await cap.getByRole("button", { name: "Save" }).click();
    await expect(page.locator("[data-history]")).toContainText("25");
    await expect(page.locator("[data-history]")).toContainText("Demo Team Lead");
    await expect(page.locator('[data-setting="daily_new_sends_per_mailbox"]').getByRole("textbox")).toHaveValue("30");
    expect((await state<{ key: string; value: unknown }>("app_config")).find((c) => c.key === "daily_new_sends_per_mailbox")?.value).toBe(30);

    // A value outside the rule is refused in plain words, and nothing changes.
    await cap.getByRole("textbox").fill("900");
    await cap.getByRole("button", { name: "Save" }).click();
    await expect(cap.locator("[data-edit-error]")).toContainText("from 0 to 500");

    // Follow-up gaps take three numbers.
    await page.getByRole("tab", { name: "Follow-ups", exact: true }).click();
    const gaps = page.locator('[data-setting="followup_gaps_days"]');
    await gaps.getByRole("textbox").fill("2, 6");
    await gaps.getByRole("button", { name: "Save" }).click();
    await expect(gaps.locator("[data-edit-error]")).toContainText("three day counts");
  });

  test("deals: pausing needs a reason; the edit is saved and shown in the history", async ({ page }) => {
    await editing(true);
    await asTeam(page);
    await page.goto("/admin/crm/deals?open=D90001");
    const box = page.locator('[data-record-edit="deal"]');
    await page.getByRole("tab", { name: "Edit" }).click();
    await expect(box).toContainText("Edit this deal");
    await box.getByLabel("Next action").fill("Call the partner");
    await box.getByLabel(/Paused/).check();
    await box.getByRole("button", { name: "Save changes" }).click();
    await expect(box.locator("[data-edit-error]")).toContainText("Give a reason when pausing a deal");

    await box.getByLabel("Why it is paused (required)").fill("Founder travelling");
    await box.getByRole("button", { name: "Save changes" }).click();
    await expect(page.locator("[data-history]")).toContainText("Call the partner");
    await expect(page.locator("[data-deal-badges]")).toContainText("paused");
    const deal = (await state<{ deal_code: string; next_action: string; is_paused: boolean; version: number }>("deals")).find((d) => d.deal_code === "D90001");
    expect(deal).toMatchObject({ next_action: "Call the partner", is_paused: true, version: 2 });
  });

  test("two people editing the same deal: the second is told someone saved first", async ({ page, browser }) => {
    await editing(true);
    await asTeam(page);
    await page.goto("/admin/crm/deals?open=D90003");
    const other = await browser.newPage();
    await asTeam(other);
    await other.goto("/admin/crm/deals?open=D90003");

    const first = page.locator('[data-record-edit="deal"]');
    await page.getByRole("tab", { name: "Edit" }).click();
    await first.getByLabel("Next action").fill("First person's plan");
    await first.getByRole("button", { name: "Save changes" }).click();
    await expect(page.locator("[data-history]")).toContainText("First person's plan");

    const second = other.locator('[data-record-edit="deal"]');
    await other.getByRole("tab", { name: "Edit" }).click();
    await second.getByLabel("Next action").fill("Second person's plan");
    await second.getByRole("button", { name: "Save changes" }).click();
    await expect(second.locator("[data-edit-error]")).toContainText("Someone else saved first");
    await other.close();
  });

  test("startups: the pitch deck link can be changed, and a bad link is refused", async ({ page }) => {
    await editing(true);
    await asTeam(page);
    const id = (await state<{ id: number; name: string }>("startups")).find((s) => s.name === "Demo Alpha Foods")?.id;
    const deck = async () => (await state<{ startup_id: number; deck_link: string }>("startup_decks")).find((d) => d.startup_id === id)?.deck_link;
    await page.goto(`/admin/crm/startups?open=${id}`);
    await expect(page.locator("[data-deck-link]")).toHaveText("https://bit.ly/demo-alpha");
    const box = page.locator('[data-record-edit="startup"]');
    await page.getByRole("tab", { name: "Edit" }).click();
    const link = box.getByLabel("Pitch deck link");
    await expect(link).toHaveValue("https://bit.ly/demo-alpha");

    await link.fill("drive.google.com/my-deck");
    await box.getByRole("button", { name: "Save changes" }).click();
    await expect(box.locator("[data-edit-error]")).toContainText("must start with http");

    // Pasted after the old link instead of over it.
    await link.fill("https://bit.ly/demo-alphahttps://example.test/new-deck");
    await box.getByRole("button", { name: "Save changes" }).click();
    await expect(box.locator("[data-edit-error]")).toContainText("two links joined together");
    expect(await deck()).toBe("https://bit.ly/demo-alpha");

    await link.fill("https://example.test/new-deck");
    await box.getByRole("button", { name: "Save changes" }).click();
    await expect(page.locator("[data-deck-link]")).toHaveText("https://example.test/new-deck");
    await expect(page.locator("[data-history]")).toContainText("Pitch deck link");
    await expect(page.locator("[data-history]")).toContainText("https://bit.ly/demo-alpha");
    expect(await deck()).toBe("https://example.test/new-deck");

    // Saved, but the email text could not be matched: the person is told before the page reloads.
    await page.getByRole("tab", { name: "Edit" }).click();
    await link.fill("https://example.test/no-email-text");
    await box.getByRole("button", { name: "Save changes" }).click();
    await expect(box.locator("[data-edit-notice]")).toContainText("email text does not have the new deck link");
    await box.locator("[data-edit-notice]").getByRole("button", { name: "OK" }).click();
    await expect(page.locator("[data-deck-link]")).toHaveText("https://example.test/no-email-text");
  });

  test("startups: changing the stage sets the portal status at once (live or blocked)", async ({ page }) => {
    await editing(true);
    await asTeam(page);
    const find = async () => (await state<{ id: number; name: string; status: string; lifecycle_status: string }>("startups")).find((s) => s.name === "Demo Alpha Foods");
    const id = (await find())?.id;
    await page.goto(`/admin/crm/startups?open=${id}`);
    const box = page.locator('[data-record-edit="startup"]');
    await page.getByRole("tab", { name: "Edit" }).click();
    await box.getByLabel("Status").selectOption("paused");
    await box.getByLabel("Why it is paused (required)").fill("Round on hold");
    await box.getByRole("button", { name: "Save changes" }).click();
    await expect(page.locator("[data-history]")).toContainText("Round on hold");
    await expect.poll(find).toMatchObject({ lifecycle_status: "paused", status: "blocked" });
    const panel = page.getByRole("dialog", { name: "Demo Alpha Foods" });
    await expect(panel.getByText("blocked in portal", { exact: true })).toBeVisible();

    await page.getByRole("tab", { name: "Edit" }).click();
    await box.getByLabel("Status").selectOption("active");
    await box.getByRole("button", { name: "Save changes" }).click();
    await expect.poll(find).toMatchObject({ lifecycle_status: "active", status: "live" });
    await page.reload();
    await expect(panel.getByText("blocked in portal", { exact: true })).toHaveCount(0);
    await expect(panel.getByText("active", { exact: true }).first()).toBeVisible();
  });

  test("startups and investors have edit boxes too", async ({ page }) => {
    await editing(true);
    await asTeam(page);
    await page.goto("/admin/crm/investors?view=all&open=" + (await state<{ id: number; name: string }>("investors")).find((i) => i.name === "Demo Capital")?.id);
    const inv = page.locator('[data-record-edit="investor"]');
    await page.getByRole("tab", { name: "Edit" }).click();
    await inv.getByLabel("Contact person").fill("New Partner");
    await inv.getByRole("button", { name: "Save changes" }).click();
    await expect(page.locator("[data-history]")).toContainText("New Partner");
  });
});
