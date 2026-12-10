import { describe, expect, it } from "vitest";
import { clientIp, normaliseResetEmail, RESET_LIMITS, resetLinkOrigin } from "@/shared/lib/password-reset-rules";
import { renderPasswordResetEmail } from "@/shared/lib/password-reset-email";

describe("normaliseResetEmail", () => {
  it("trims and lower-cases, like founder sign-in", () => {
    expect(normaliseResetEmail("  Rahul@Tap.Health ")).toBe("rahul@tap.health");
  });
  it("rejects empty, over-long and spaced input", () => {
    expect(normaliseResetEmail("")).toBe("");
    expect(normaliseResetEmail(null)).toBe("");
    expect(normaliseResetEmail("a b@x.com")).toBe("");
    expect(normaliseResetEmail(`${"a".repeat(250)}@x.com`)).toBe("");
  });
});

describe("resetLinkOrigin", () => {
  it("keeps our own production site", () => {
    expect(resetLinkOrigin("https://svdealflow.io")).toBe("https://svdealflow.io");
    expect(resetLinkOrigin("https://www.svdealflow.io")).toBe("https://www.svdealflow.io");
  });
  it("keeps a local test server", () => {
    expect(resetLinkOrigin("http://localhost:3100")).toBe("http://localhost:3100");
  });
  it("never uses a forged host", () => {
    expect(resetLinkOrigin("https://evil.example")).toBe("https://svdealflow.io");
    expect(resetLinkOrigin("https://svdealflow.io.evil.example")).toBe("https://svdealflow.io");
    expect(resetLinkOrigin("http://svdealflow.io")).toBe("https://svdealflow.io");
    expect(resetLinkOrigin("not a url")).toBe("https://svdealflow.io");
  });
});

describe("clientIp", () => {
  it("prefers X-Real-IP, which nginx sets", () => {
    expect(clientIp("1.1.1.1, 2.2.2.2", "9.9.9.9")).toBe("9.9.9.9");
    expect(clientIp("1.1.1.1, 2.2.2.2", null)).toBe("1.1.1.1");
    expect(clientIp(null, null)).toBeNull();
  });
});

describe("limits", () => {
  it("allow 3 requests per email an hour", () => {
    expect(RESET_LIMITS).toEqual({ perEmail: 3, perIp: 10, windowMinutes: 60 });
  });
});

describe("renderPasswordResetEmail", () => {
  const mail = renderPasswordResetEmail({
    link: "https://svdealflow.io/reset-password?token_hash=abc&type=recovery",
    startupName: "Tap <Health>",
    founderName: "Rahul (CEO)",
    loginId: 71071,
  });
  it("carries the link, the Login ID and the expiry", () => {
    expect(mail.text).toContain("https://svdealflow.io/reset-password?token_hash=abc&type=recovery");
    expect(mail.html).toContain("token_hash=abc&amp;type=recovery");
    expect(mail.text).toContain("Login ID 71071");
    expect(mail.text).toContain("60 minutes");
    expect(mail.text).toMatch(/^Hi Rahul,/);
  });
  it("escapes names in the HTML", () => {
    expect(mail.html).toContain("Tap &lt;Health&gt;");
    expect(mail.html).not.toContain("<Health>");
  });
});
