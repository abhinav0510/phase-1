"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Mail } from "lucide-react";
import { requestReset } from "./actions";
import {
  AuthError,
  AuthField,
  AuthHeading,
  AuthItem,
  AuthNotice,
  AuthShell,
  AuthSubmit,
} from "@/client/components/site/auth-shell";
import { SITE } from "@/client/components/site/site-config";
import { RESET_REQUEST_MESSAGE } from "@/shared/lib/password-reset-rules";

// Founder "Forgot password?": the founder types the email registered with Sidana
// for their startup and, if it is registered, gets a reset link at that address.
export default function FounderForgotPassword() {
  const [state, action, pending] = useActionState(requestReset, undefined);
  const sent = !!state && "sent" in state;

  return (
    <AuthShell portalLabel="Founder Portal">
      <AuthHeading
        eyebrow="Account recovery"
        title="Forgot your password?"
        sub={sent ? undefined : "Enter the email registered with Sidana for your startup. We'll email you a link to choose a new password."}
      />

      {sent ? (
        <>
          <AuthNotice tone="ok">{RESET_REQUEST_MESSAGE}</AuthNotice>
          <AuthItem className="auth-foot">
            <p style={{ marginTop: "1.25rem" }}>
              No email after a few minutes? Your startup may have a different email on file.{" "}
              <a href={`mailto:${SITE.contactEmail}`} className="auth-link">
                Contact the Sidana team
              </a>
            </p>
            <p>
              <Link href="/login" className="auth-link">
                Back to sign in
              </Link>
            </p>
          </AuthItem>
        </>
      ) : (
        <form action={action} className="auth-form">
          <AuthField
            label="Registered email"
            name="email"
            type="email"
            icon={Mail}
            placeholder="you@startup.com"
            autoComplete="email"
            autoFocus
          />
          {state && "error" in state ? <AuthError text={state.error} /> : null}
          <AuthSubmit pending={pending} label="Send reset link" pendingLabel="Sending…" />
          <AuthItem className="auth-foot">
            <p>
              <Link href="/login" className="auth-link">
                Back to sign in
              </Link>
            </p>
          </AuthItem>
        </form>
      )}
    </AuthShell>
  );
}
