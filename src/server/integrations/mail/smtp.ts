import "server-only";

import nodemailer, { type Transporter } from "nodemailer";

/**
 * Sends the portal's own account emails (founder password reset) through SMTP,
 * from the Google Workspace mailbox in SMTP_USER (investors@sidanaventures.com).
 * Settings live only in the server's env file — never in the repository:
 *   SMTP_HOST, SMTP_PORT (465 = TLS), SMTP_USER, SMTP_PASS (Google app password),
 *   MAIL_FROM (optional display name + address; defaults to SMTP_USER).
 * Outreach does NOT go through here: that stays in n8n.
 */

export interface OutgoingMail {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export function isMailConfigured(): boolean {
  return !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
}

let transporter: Transporter | null = null;

function getTransporter(): Transporter {
  if (transporter) return transporter;
  const port = Number(process.env.SMTP_PORT ?? 465);
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    // 465 is TLS from the start; 587/other ports upgrade with STARTTLS.
    secure: port === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 20_000,
  });
  return transporter;
}

/** Sends one email. Throws with a short message on failure (never includes the password). */
export async function sendMail(mail: OutgoingMail): Promise<void> {
  if (!isMailConfigured()) throw new Error("SMTP is not configured (SMTP_HOST / SMTP_USER / SMTP_PASS)");
  // docker env files keep quotes literally, so strip a surrounding pair.
  const from = (process.env.MAIL_FROM ?? "").trim().replace(/^(["'])(.*)\1$/, "$2") || `Sidana Ventures <${process.env.SMTP_USER}>`;
  try {
    await getTransporter().sendMail({ from, to: mail.to, subject: mail.subject, html: mail.html, text: mail.text });
  } catch (e) {
    const code = (e as { code?: string; responseCode?: number })?.code ?? (e as { responseCode?: number })?.responseCode;
    throw new Error(`SMTP send failed${code ? ` (${code})` : ""}`);
  }
}
