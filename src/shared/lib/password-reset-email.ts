// The founder password-reset email. Pure, so it can be unit-tested.
import { cleanFounderName, escapeHtml, SIGNATURE_HTML, SIGNOFF_TEXT, type RenderedEmail } from "@/shared/lib/email-render";

/** How long a reset link works, in minutes (Supabase's recovery-link expiry). Shown in the email. */
export const RESET_LINK_MINUTES = 60;

export function renderPasswordResetEmail(input: {
  link: string;
  startupName: string | null;
  founderName: string | null;
  loginId: number;
}): RenderedEmail {
  const name = cleanFounderName(input.founderName);
  const startup = (input.startupName ?? "").trim() || "your startup";
  const subject = "Reset your SV Dealflow founder portal password";

  const text = [
    `Hi ${name},`,
    "",
    `We received a request to reset the password for the ${startup} founder login (Login ID ${input.loginId}) on the Sidana Ventures founder portal.`,
    "",
    "Open this link to choose a new password:",
    input.link,
    "",
    `The link works once and expires in ${RESET_LINK_MINUTES} minutes. Your current password keeps working until you set a new one.`,
    "",
    "If you didn't ask for this, you can ignore this email. Nobody can change your password without this link.",
    "",
    SIGNOFF_TEXT,
    "",
  ].join("\n");

  const href = escapeHtml(input.link);
  const html =
    "<div style='font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.65;color:#222222;max-width:640px;'>" +
    `<p style="margin:0 0 14px 0;">Hi ${escapeHtml(name)},</p>` +
    `<p style="margin:0 0 14px 0;">We received a request to reset the password for the <b>${escapeHtml(startup)}</b> founder login ` +
    `(Login ID <b>${input.loginId}</b>) on the Sidana Ventures founder portal.</p>` +
    `<p style="margin:22px 0;"><a href="${href}" style="display:inline-block;background:#0f2a4a;color:#ffffff;text-decoration:none;` +
    `padding:12px 22px;border-radius:8px;font-weight:bold;">Choose a new password</a></p>` +
    `<p style="margin:0 0 14px 0;font-size:13px;color:#555555;">If the button doesn't work, copy this link into your browser:<br>` +
    `<a href="${href}" style="color:#1a5fb4;word-break:break-all;">${href}</a></p>` +
    `<p style="margin:0 0 14px 0;">The link works once and expires in ${RESET_LINK_MINUTES} minutes. ` +
    "Your current password keeps working until you set a new one.</p>" +
    "<p style=\"margin:0 0 14px 0;\">If you didn't ask for this, you can ignore this email. Nobody can change your password without this link.</p>" +
    SIGNATURE_HTML +
    "</div>";

  return { subject, html, text };
}
