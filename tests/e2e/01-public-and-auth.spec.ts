import { asFounder, asTeam, expect, ID, loginFounder, loginTeam, PASSWORD, restoreUser, state, test, webhooks } from "./helpers";

test.describe("public pages", () => {
  test("homepage loads with its sign-in link", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("body")).toContainText("Sidana");
    await expect(page.locator('a[href="/login"]').first()).toBeAttached();
  });

  test("homepage shows the headline, the firm's figures, its sections and the FAQ, with no menu", async ({ page }) => {
    await page.goto("/");
    const h1 = page.getByRole("heading", { level: 1 });
    await expect(h1).toContainText("We do");
    await expect(h1).toContainText("the Match.");
    await expect(h1).toContainText("You Get the Fund.");
    for (const figure of ["Active fundraise", "Warm investors", "Live startups", "Startups supported", "Deal flow meetings / month", "Deals shared / month"]) {
      await expect(page.getByText(figure, { exact: true })).toBeVisible();
    }
    // Live counts, worked out like migration 0027 (the mock has no sheet copy, so no "New" investors).
    const investors = (await state("investors")) as { status: string; cold?: boolean }[];
    const demo = new Set(((await state("startup_contacts")) as { source?: string; startup_id: number }[]).filter((c) => c.source === "demo-seed").map((c) => c.startup_id));
    const startups = (await state("startups")) as { id: number; status: string }[];
    await expect(page.locator(".hero-stats li", { hasText: "Warm investors" }).locator("b")).toHaveText(String(investors.filter((v) => v.status === "active" && !v.cold).length));
    await expect(page.locator(".hero-stats li", { hasText: "Live startups" }).locator("b")).toHaveText(String(startups.filter((s) => s.status === "live" && !demo.has(s.id)).length));
    await expect(page.locator(".track li", { hasText: "Deals shared / month" }).locator("b")).toHaveText("3000+");
    await expect(page.locator(".track li", { hasText: "Deal flow meetings / month" }).locator("b")).toHaveText("50–60");
    for (const gone of ["Active investors", "Active mandates", "Rounds closed / month"]) await expect(page.getByText(gone, { exact: true })).toHaveCount(0);
    for (const section of ["About Sidana Ventures", "Investment Banking", "Investor Network", "How We Work With Investors", "Rakesh Sidana", "Still have questions?"]) {
      await expect(page.getByRole("heading", { name: section })).toBeVisible();
    }
    await expect(page.locator(".sectors li")).toHaveCount(6);
    await expect(page.locator(".steps li")).toHaveCount(4);
    await expect(page.locator("details")).toHaveCount(5);
    await page.locator("details summary").first().click();
    await expect(page.getByText("Our standard agreement is for 24 months")).toBeVisible();
    await expect(page.getByRole("button", { name: /menu/i })).toHaveCount(0);
    await expect(page.getByRole("link", { name: /Founder login/ })).toHaveCount(1);
    await expect(page.getByRole("link", { name: "Members only" })).toHaveCount(0);
  });

  test("the sign-in page shows the form beside the product panel", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("heading", { level: 1, name: "Welcome back." })).toBeVisible();
    await expect(page.getByText("We do the Match.")).toBeVisible();
    await expect(page.getByRole("link", { name: /Back to site/ })).toHaveAttribute("href", "/");
  });

  test("homepage never links to the team login", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator('a[href="/teamonly"]')).toHaveCount(0);
  });

  for (const path of ["/login", "/teamonly", "/forgot-password"]) {
    test(`${path} loads without signing in`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(new RegExp(path));
      await expect(page.locator("form")).toBeVisible();
    });
  }

  const protectedPaths = [
    "/dashboard", "/business-details", "/complete-profile", "/pitch-deck", "/financials", "/overview", "/funding", "/meetings", "/weekly-reports", "/profile", "/settings",
    "/admin", "/admin/startups", "/admin/investors", "/admin/matches", "/admin/meetings", "/admin/documents", "/admin/reports", "/admin/users", "/admin/notifications", "/admin/announcements", "/admin/profiles", "/admin/settings",
  ];
  for (const path of protectedPaths) {
    test(`${path} sends a signed-out visitor to login`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login/);
    });
  }

  test("the logo file can't be fetched signed out", async ({ request }) => {
    const res = await request.get("/api/founder/logo", { maxRedirects: 0 });
    expect([302, 303, 307, 308, 401, 404]).toContain(res.status());
  });
});

test.describe("founder sign-in", () => {
  test("works with a Login ID", async ({ page }) => {
    await loginFounder(page, ID.alpha);
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByRole("heading", { name: /Welcome back, Demo Alpha Foods/ })).toBeVisible();
  });
  test("works with an S-prefixed Login ID", async ({ page }) => {
    await loginFounder(page, "S101");
    await expect(page).toHaveURL(/\/dashboard/);
  });
  test("works with an email on file, in any case", async ({ page }) => {
    await loginFounder(page, "ALPHA.COFOUNDER@demo.test");
    await expect(page).toHaveURL(/\/dashboard/);
  });

  const INVALID = "Invalid email / Login ID or password.";
  test("a wrong password gets the generic error", async ({ page }) => {
    await loginFounder(page, ID.alpha, "wrong-password");
    await expect(page.getByText(INVALID)).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });
  test("an unknown email gets the same error, so emails can't be discovered", async ({ page }) => {
    await loginFounder(page, "nobody@demo.test");
    await expect(page.getByText(INVALID)).toBeVisible();
  });
  test("an email shared by two startups can't sign in", async ({ page }) => {
    await loginFounder(page, "shared@demo.test");
    await expect(page.getByText(INVALID)).toBeVisible();
  });
  test("a team account can't sign in through the founder form", async ({ page }) => {
    await loginFounder(page, "team@sidana.test");
    await expect(page.getByText(INVALID)).toBeVisible();
  });
  test("a signed-in founder skips the login page", async ({ page }) => {
    await asFounder(page, ID.alpha);
    await page.goto("/login");
    await expect(page).toHaveURL(/\/dashboard/);
  });
});

test.describe("team sign-in", () => {
  test("lands on the admin panel", async ({ page }) => {
    await loginTeam(page);
    await expect(page).toHaveURL(/\/admin/);
  });
  test("a wrong password shows an error", async ({ page }) => {
    await loginTeam(page, "team@sidana.test", "nope");
    await expect(page.getByText("Invalid email or password.")).toBeVisible();
  });
  test("a deactivated account is turned away", async ({ page }) => {
    await loginTeam(page, "inactive@sidana.test");
    await expect(page).toHaveURL(/\/login\?error=inactive/);
    await expect(page.getByText("This account has been deactivated.")).toBeVisible();
  });
});

test.describe("signing out", () => {
  test("ends the session", async ({ page }) => {
    await asFounder(page, ID.alpha);
    await page.getByRole("button", { name: /Demo Alpha Foods/ }).click();
    await page.getByRole("menu").getByRole("button", { name: /log out/i }).click();
    await expect(page).toHaveURL(/\/(login|teamonly)?$|\/login/);
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);
  });
});

test.describe("passwords", () => {
  test("first sign-in forces a new password, then lets the founder in", async ({ page }) => {
    await loginFounder(page, ID.gamma);
    await expect(page).toHaveURL(/\/force-reset/);

    // The portal stays closed until the password changes.
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/force-reset/);

    await page.getByPlaceholder("At least 8 characters").fill("short");
    await page.getByPlaceholder("Repeat your password").fill("short");
    await page.getByRole("button", { name: /Set password/ }).click();
    await expect(page).toHaveURL(/\/force-reset/);

    await page.getByPlaceholder("At least 8 characters").fill("brand-new-pass-1");
    await page.getByPlaceholder("Repeat your password").fill("different-pass-1");
    await page.getByRole("button", { name: /Set password/ }).click();
    await expect(page).toHaveURL(/\/force-reset/);

    await page.getByPlaceholder("At least 8 characters").fill("brand-new-pass-1");
    await page.getByPlaceholder("Repeat your password").fill("brand-new-pass-1");
    await page.getByRole("button", { name: /Set password/ }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    const users = await (await fetch("http://localhost:4329/__users")).json();
    const gamma = users.find((u: any) => u.email === `s${ID.gamma}@founders.sidana.local`);
    expect(gamma.password).toBe("brand-new-pass-1");
    expect(gamma.app_metadata.must_reset).toBe(false);
  });

  test("a founder can change their password in Settings", async ({ page }) => {
    await asFounder(page, ID.zeta);
    await page.goto("/settings");
    const fields = page.locator('input[type="password"]');
    await fields.nth(0).fill("zeta-new-password");
    await fields.nth(1).fill("does-not-match");
    await page.getByRole("button", { name: /password/i }).click();
    await expect(page.getByText("Passwords do not match.")).toBeVisible();

    await fields.nth(1).fill("zeta-new-password");
    await page.getByRole("button", { name: /password/i }).click();
    await expect(page.getByText("Password updated.")).toBeVisible();

    await page.context().clearCookies();
    await loginFounder(page, ID.zeta, PASSWORD);
    await expect(page.getByText("Invalid email / Login ID or password.")).toBeVisible();
    await loginFounder(page, ID.zeta, "zeta-new-password");
    await expect(page).toHaveURL(/\/dashboard/);
    await restoreUser(`s${ID.zeta}@founders.sidana.local`);
  });

  test("forgot password asks for a reset link", async ({ page }) => {
    await page.goto("/forgot-password");
    await page.getByPlaceholder("you@sidanaventures.com").fill("team@sidana.test");
    await page.getByRole("button", { name: "Send reset link" }).click();
    await expect.poll(async () => (await webhooks()).some((w) => w.kind === "password-recovery" && w.email === "team@sidana.test")).toBe(true);
  });

  test("an admin can issue a temporary password that must be changed", async ({ page }) => {
    await asTeam(page);
    await page.goto("/admin/users");
    const row = page.getByRole("row", { name: /s105/ });
    await row.getByRole("button", { name: /Reset password/ }).click();
    await row.getByRole("button", { name: /^Reset / }).click();
    await expect(row.locator("code")).toBeVisible();
    const users = await (await fetch("http://localhost:4329/__users")).json();
    const epsilon = users.find((u: any) => u.email === `s${ID.epsilon}@founders.sidana.local`);
    expect(epsilon.app_metadata.must_reset).toBe(true);
    expect(epsilon.password).not.toBe(PASSWORD);
    await restoreUser(epsilon.email);
  });
});
