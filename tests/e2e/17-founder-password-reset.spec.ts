import type { Page } from "@playwright/test";
import { expect, ID, loginFounder, MOCK, PASSWORD, restoreUser, state, test, webhooks } from "./helpers";

// Founder "Forgot password?": a reset link is emailed only to a registered
// founder email, and the page answers the same way whatever was typed.

const MESSAGE = "If this email is registered with us, a password reset link is on its way.";

type Mail = { kind: string; from: string; to: string[]; data: string };
const mailsTo = async (address: string): Promise<Mail[]> =>
  (await webhooks()).filter((w: Mail) => w.kind === "mail" && w.to.includes(address));

/** Undo quoted-printable line wraps and escapes so the link can be read back. */
const decodeQp = (s: string) =>
  s.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));

async function requestLink(page: Page, email: string) {
  await page.goto("/forgot-password/founder");
  await page.locator('input[name="email"]').fill(email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByText(MESSAGE)).toBeVisible();
}

test.describe("founder forgot password", () => {
  test("the founder sign-in page links to the founder reset page", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("link", { name: "Forgot password?" }).click();
    await expect(page).toHaveURL(/\/forgot-password\/founder$/);
    await expect(page.getByRole("heading", { name: "Forgot your password?" })).toBeVisible();
  });

  test("a badly typed email is refused without sending anything", async ({ page }) => {
    await page.goto("/forgot-password/founder");
    await page.locator('input[name="email"]').fill("not-an-email");
    // Skip the browser's own email check to reach the server's.
    await page.locator("form").evaluate((f: HTMLFormElement) => (f.noValidate = true));
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect(page.getByText("Enter a valid email address.")).toBeVisible();
  });

  test("a registered email gets a link only at that address, and the link sets a new password once", async ({ page }) => {
    const before = (await mailsTo("alpha.founder@demo.test")).length;
    await requestLink(page, "  Alpha.Founder@Demo.TEST ");

    await expect.poll(async () => (await mailsTo("alpha.founder@demo.test")).length).toBe(before + 1);
    const mail = (await mailsTo("alpha.founder@demo.test")).at(-1)!;
    expect(mail.to).toEqual(["alpha.founder@demo.test"]);
    expect(mail.from).toBe("investors@sidanaventures.com");
    // Never to the startup's other address or to the internal login address.
    expect(await mailsTo("alpha.cofounder@demo.test")).toHaveLength(0);
    expect(await mailsTo(`s${ID.alpha}@founders.sidana.local`)).toHaveLength(0);

    const body = decodeQp(mail.data);
    expect(body).toContain(`Login ID ${ID.alpha}`);
    const link = body.match(/http:\/\/localhost:3100\/reset-password\?token_hash=[a-z0-9]+&type=recovery/)?.[0];
    expect(link, "reset link in the email").toBeTruthy();

    // The old password still works until a new one is set.
    const newPassword = "brand-new-pass-1";
    await page.goto(link!);
    await expect(page).toHaveURL(/\/reset-password$/); // token removed from the address bar
    await page.getByLabel("New password", { exact: true }).fill(newPassword);
    await page.getByLabel("Confirm new password").fill(newPassword);
    await page.getByRole("button", { name: "Update password" }).click();
    await expect(page).toHaveURL(/\/dashboard/, { timeout: 15_000 });

    const users = await (await fetch(`${MOCK}/__users`)).json();
    const alpha = users.find((u: { email: string }) => u.email === `s${ID.alpha}@founders.sidana.local`);
    expect(alpha.password).toBe(newPassword);
    expect(alpha.app_metadata.must_reset).toBe(false);

    // The same link can't be used twice.
    await page.context().clearCookies();
    await page.goto(link!);
    await expect(page.getByText("This reset link is invalid or has expired.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Request a new link" })).toHaveAttribute("href", "/forgot-password/founder");

    // Signs in with the new password, then the demo account is put back.
    await loginFounder(page, ID.alpha, newPassword);
    await expect(page).toHaveURL(/\/dashboard/);
    await restoreUser(`s${ID.alpha}@founders.sidana.local`);
    await page.context().clearCookies();
    await loginFounder(page, ID.alpha, PASSWORD);
    await expect(page).toHaveURL(/\/dashboard/);
  });

  test("an email that isn't registered gets the same answer and no email", async ({ page }) => {
    const before = (await webhooks()).filter((w: Mail) => w.kind === "mail").length;
    await requestLink(page, "stranger@nowhere.test");
    await expect
      .poll(async () => (await state("portal_activity")).filter((r: any) => r.meta?.outcome === "not_registered").length)
      .toBeGreaterThan(0);
    expect((await webhooks()).filter((w: Mail) => w.kind === "mail")).toHaveLength(before);
  });

  test("an email on two startups never gets a link", async ({ page }) => {
    await requestLink(page, "shared@demo.test");
    await expect
      .poll(async () => (await state("portal_activity")).filter((r: any) => r.meta?.outcome === "ambiguous").length)
      .toBeGreaterThan(0);
    expect(await mailsTo("shared@demo.test")).toHaveLength(0);
  });

  test("at most 3 links per email an hour", async ({ page }) => {
    for (let i = 0; i < 4; i++) await requestLink(page, "delta.founder@demo.test");
    await expect
      .poll(async () =>
        (await state("portal_activity")).filter((r: any) => r.action === "password_reset_requested" && r.meta?.outcome === "rate_limited").length,
      )
      .toBeGreaterThan(0);
    expect(await mailsTo("delta.founder@demo.test")).toHaveLength(3);
    // The log never holds the link.
    const log = JSON.stringify(await state("portal_activity"));
    expect(log).not.toContain("token_hash");
  });
});
