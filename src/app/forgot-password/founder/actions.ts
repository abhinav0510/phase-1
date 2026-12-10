"use server";

import { after } from "next/server";
import { headers } from "next/headers";
import { publicOrigin } from "@/server/auth/origin";
import { requestFounderPasswordReset } from "@/server/auth/founder-password-reset";
import { isValidEmail } from "@/shared/lib/email-render";
import { clientIp, normaliseResetEmail } from "@/shared/lib/password-reset-rules";

export type ForgotState = { sent: true } | { error: string } | undefined;

/**
 * Founder asks for a reset link. Only the email's FORMAT is checked here; whether
 * it is registered is decided after the response is sent (see
 * requestFounderPasswordReset), so every valid email gets the same reply in the
 * same time and the page can't reveal which emails are registered.
 */
export async function requestReset(_prev: ForgotState, formData: FormData): Promise<ForgotState> {
  const email = normaliseResetEmail(formData.get("email"));
  if (!email || !isValidEmail(email)) return { error: "Enter a valid email address." };

  const h = await headers();
  const ip = clientIp(h.get("x-forwarded-for"), h.get("x-real-ip"));
  const origin = await publicOrigin();

  after(async () => {
    await requestFounderPasswordReset({ email, ip, origin });
  });
  return { sent: true };
}
