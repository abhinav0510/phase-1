import { asTeam, expect, loginTeam, MOCK, state, test } from "./helpers";

// Team access (db/migrations/0022; the rules are tested in db/tests/team_access_checks.sql). The seed's
// team account is the super admin. Made-up addresses only.

type Member = { id: number; display_name: string; user_id: string | null; active: boolean };
type Grant = { member_id: number; permission_key: string };

const member = async (name: string) => (await state<Member>("team_members")).find((m) => m.display_name === name)!;
const grantsOf = async (id: number) => (await state<Grant>("team_permissions")).filter((g) => g.member_id === id).map((g) => g.permission_key).sort();

test.describe("Team access", () => {
  // Start clean too: a team announcement left by another file would pop up over the new login's pages.
  test.beforeEach(async () => {
    await fetch(`${MOCK}/__reset`, { method: "POST" });
  });
  test.afterEach(async () => {
    await fetch(`${MOCK}/__reset`, { method: "POST" });
  });

  test("the super admin adds a view-only login, gives it data and n8n rights, then switches it off", async ({ page, browser }) => {
    await asTeam(page);
    await page.goto("/admin/users?tab=access");
    const panel = page.locator("[data-team-access]");
    await expect(panel.locator('[data-team-row="Demo Team Lead"]')).toContainText("Super admin: everything");
    await expect(panel.locator('[data-team-row="Owner One"]')).toContainText("No login");

    // An email that already has a login is refused.
    await page.locator("[data-add-team-login]").click();
    const form = page.locator("[data-team-login-form]");
    await form.getByLabel("Email they'll sign in with").fill("team@sidana.test");
    await form.getByLabel("Name").fill("Demo Viewer");
    await form.getByRole("button", { name: "Create the login" }).click();
    await expect(page.locator("[data-team-login-error]")).toContainText("already has a login");

    // View only is the starting level.
    await expect(form.getByRole("radio", { name: /View only/ })).toBeChecked();
    await form.getByLabel("Email they'll sign in with").fill("Viewer@Team.example.test");
    await form.getByRole("button", { name: "Create the login" }).click();
    const done = page.locator("[data-team-login-done]");
    await expect(done).toContainText("Demo Viewer can now sign in");
    await expect(done.locator("[data-team-login-email]")).toHaveText("viewer@team.example.test");
    const password = (await done.locator("[data-team-login-password]").innerText()).trim();
    expect(password).toMatch(/^[A-Za-z0-9]{12}$/);
    const viewer = await member("Demo Viewer");
    expect(viewer.user_id).toBeTruthy();
    expect(await grantsOf(viewer.id)).toEqual([]);
    expect(JSON.stringify(await state("app_users"))).not.toContain(password);

    // They sign in, choose their own password, and see the panel as view only.
    const them = await browser.newPage();
    await loginTeam(them, "viewer@team.example.test", password);
    await expect(them).toHaveURL(/\/force-reset/);
    await them.getByPlaceholder("At least 8 characters").fill("viewer-new-pass-1");
    await them.getByPlaceholder("Repeat your password").fill("viewer-new-pass-1");
    await them.getByRole("button", { name: /Set password/ }).click();
    await expect(them).toHaveURL(/\/admin/);
    // A new login is shown the team's announcements once; close them as a new person would.
    const notices = them.getByRole("dialog");
    await expect(notices).toBeVisible();
    await notices.getByRole("button", { name: /Dismiss all|Got it/ }).click();
    await expect(notices).toHaveCount(0);
    await expect(them.locator("[data-view-only]")).toContainText("view only");
    await them.goto("/admin/users?tab=access");
    await expect(them.locator("[data-team-view-only]")).toBeVisible();
    await expect(them.locator("[data-add-team-login]")).toHaveCount(0);
    await expect(them.locator("[data-change-access]")).toHaveCount(0);
    // The server refuses their changes too, not just the screen: a founder's password reset.
    await them.goto("/admin/users?tab=founders");
    const reset = them.getByRole("button", { name: "Reset password" }).first();
    await reset.click();
    await them.getByRole("button", { name: /^Reset / }).first().click();
    await expect(them.getByText("Your access is view only for this")).toBeVisible();

    // The super admin gives them data and n8n settings.
    await page.locator("[data-team-login-done]").getByRole("button", { name: "Done" }).click();
    const row = page.locator('[data-team-row="Demo Viewer"]');
    await expect(row).toContainText("View only");
    await row.locator("[data-change-access]").click();
    const editor = page.locator("[data-access-editor]");
    await editor.getByRole("radio", { name: /Edit data and n8n settings/ }).check();
    await expect(editor.locator('[data-perm="controls.caps"]')).toBeChecked();
    await expect(editor.locator('[data-perm="admins.manage"]')).not.toBeChecked();
    await editor.locator("[data-save-access]").click();
    await expect(page.locator("[data-team-msg]")).toContainText("Saved");
    await expect(row.locator("[data-access-level]")).toHaveText("Edit data and n8n settings");
    expect(await grantsOf(viewer.id)).toEqual(
      ["controls.caps", "controls.caps_above_safe", "controls.pause", "matching.run", "queue.manage", "records.edit", "startups.onboard", "templates.edit", "thesis.approve", "visibility.manage"],
    );
    await them.goto("/admin");
    await expect(them.locator("[data-view-only]")).toHaveCount(0);

    // A single tick makes it custom.
    await row.locator("[data-change-access]").click();
    await editor.getByText("Choose each permission").click();
    await editor.locator('[data-perm="controls.caps_above_safe"]').uncheck();
    await expect(editor.getByRole("radio", { name: /Edit data and n8n settings/ })).not.toBeChecked();
    await editor.locator("[data-save-access]").click();
    await expect(row.locator("[data-access-level]")).toHaveText("Custom");
    expect(await grantsOf(viewer.id)).not.toContain("controls.caps_above_safe");

    // Switched off: they can no longer get in. (The shared test setup accepts the "Switch off?" question.)
    await row.locator("[data-switch-login]").click();
    await expect(page.locator("[data-team-msg]")).toContainText("Login switched off");
    expect((await member("Demo Viewer")).active).toBe(false);
    await them.goto("/admin");
    await expect(them).not.toHaveURL(/\/admin/);
    await them.close();

    // The super admin's own row can't be changed or switched off.
    await expect(page.locator('[data-team-row="Demo Team Lead"] [data-change-access]')).toHaveCount(0);
  });

  test("a login can be given to someone already on the team", async ({ page }) => {
    await asTeam(page);
    await page.goto("/admin/users?tab=access");
    await page.locator("[data-add-team-login]").click();
    const form = page.locator("[data-team-login-form]");
    await form.getByLabel("Email they'll sign in with").fill("owner.one@team.example.test");
    await form.getByLabel("Link to").selectOption({ label: "Owner One (already owns startups or a mailbox)" });
    await expect(form.getByLabel("Name")).toHaveCount(0);
    await form.getByRole("radio", { name: /^Edit data Changes data/ }).check();
    await form.getByRole("button", { name: "Create the login" }).click();
    await expect(page.locator("[data-team-login-done]")).toContainText("Owner One can now sign in");
    const one = await member("Owner One");
    expect(one.user_id).toBeTruthy();
    expect(await grantsOf(one.id)).toContain("records.edit");
    expect(await grantsOf(one.id)).not.toContain("controls.pause");
    // No second "Owner One" was made.
    expect((await state<Member>("team_members")).filter((m) => m.display_name === "Owner One")).toHaveLength(1);
  });
});
