// Pure rules for founder password reset, shared by the server and tests.

/** At most this many reset requests per email / per network address in the window. */
export const RESET_LIMITS = { perEmail: 3, perIp: 10, windowMinutes: 60 } as const;

/** Same normalisation as founder sign-in: trimmed, lower-case. Anything with spaces inside is rejected. */
export function normaliseResetEmail(raw: unknown): string {
  const s = String(raw ?? "").trim().toLowerCase();
  if (!s || s.length > 254 || /\s/.test(s)) return "";
  return s;
}

/** The single message the page shows after any request, so it never reveals whether an email is registered. */
export const RESET_REQUEST_MESSAGE =
  "If this email is registered with us, a password reset link is on its way. Check your inbox (and spam folder) and open the link within 60 minutes.";

const PRODUCTION_ORIGIN = "https://svdealflow.io";

/**
 * Where the emailed link points. Only our own site (or a local test server) is
 * ever used, so a forged Host header can't make the email carry a link to
 * someone else's site.
 */
export function resetLinkOrigin(requestOrigin: string): string {
  try {
    const u = new URL(requestOrigin);
    const host = u.hostname.toLowerCase();
    if ((host === "svdealflow.io" || host === "www.svdealflow.io") && u.protocol === "https:") return `https://${u.host}`;
    if ((host === "localhost" || host === "127.0.0.1") && (u.protocol === "http:" || u.protocol === "https:")) return u.origin;
  } catch {
    /* fall through */
  }
  return PRODUCTION_ORIGIN;
}

/**
 * The visitor's address. nginx overwrites X-Real-IP (and X-Forwarded-For) with
 * $remote_addr, so a browser can't fake it; X-Real-IP is preferred.
 */
export function clientIp(forwardedFor: string | null, realIp: string | null): string | null {
  return realIp?.trim() || forwardedFor?.split(",")[0]?.trim() || null;
}
