"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Lock } from "lucide-react";
import { createClient } from "@/client/lib/supabase";
import { completeForcedReset } from "@/app/force-reset/actions";
import {
  AuthError,
  AuthField,
  AuthHeading,
  AuthItem,
  AuthNotice,
  AuthShell,
  AuthSubmit,
} from "@/client/components/site/auth-shell";

// Landing page for the password-reset email link.
//  - Team links (sent by Supabase) carry the recovery token in the URL and are
//    exchanged for a session automatically.
//  - Founder links (sent by the portal, see /forgot-password/founder) carry
//    ?token_hash=…&type=recovery, verified here. The token is only used when the
//    page runs in a browser, so a mail scanner opening the link can't use it up.
export default function ResetPassword() {
  const router = useRouter();
  const [status, setStatus] = useState<"checking" | "ready" | "invalid" | "done">("checking");
  const [founderLink, setFounderLink] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const supabase = createClient();
    let settled = false;

    const params = new URLSearchParams(window.location.search);
    const tokenHash = params.get("token_hash");
    if (tokenHash) {
      setFounderLink(true);
      // Keep the token out of the address bar and browser history.
      window.history.replaceState(null, "", window.location.pathname);
      (async () => {
        // Start clean: a link must never end up changing some other signed-in account.
        await supabase.auth.signOut({ scope: "local" });
        const { error: err } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
        setStatus(err ? "invalid" : "ready");
      })();
      return;
    }

    // The recovery token in the URL is exchanged for a session automatically.
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY" || (event === "SIGNED_IN" && session)) {
        settled = true;
        setStatus("ready");
      }
    });

    supabase.auth.getSession().then(({ data }) => {
      if (data.session) {
        settled = true;
        setStatus("ready");
      } else {
        // Give the URL-token exchange a moment before declaring the link invalid.
        setTimeout(() => {
          if (!settled) setStatus("invalid");
        }, 1500);
      }
    });

    return () => sub.subscription.unsubscribe();
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError("Use at least 8 characters.");
      return;
    }
    if (password !== confirm) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    // Sets the password for the signed-in (recovery) session only, and lifts any
    // "must change password" flag, server-side.
    const res = await completeForcedReset(password);
    if (!res.ok) {
      setBusy(false);
      setError(res.error);
      return;
    }
    // Sign out the account's other devices; this one stays signed in.
    await createClient().auth.signOut({ scope: "others" });
    setBusy(false);
    setStatus("done");
    setTimeout(() => {
      router.replace("/dashboard"); // role-aware routing happens downstream
      router.refresh();
    }, 1200);
  }

  return (
    <AuthShell portalLabel="Account recovery">
      <AuthHeading
        eyebrow="Account recovery"
        title="Choose a new password."
        sub={status === "checking" ? "Verifying your reset link…" : undefined}
      />

      {status === "invalid" ? (
        <>
          <AuthNotice tone="err">This reset link is invalid or has expired. Request a new one.</AuthNotice>
          <AuthItem className="auth-foot">
            <p style={{ marginTop: "1.25rem" }}>
              <Link href={founderLink ? "/forgot-password/founder" : "/forgot-password"} className="auth-link">
                Request a new link
              </Link>
            </p>
          </AuthItem>
        </>
      ) : null}

      {status === "done" ? <AuthNotice tone="ok">Password updated. Taking you to your dashboard…</AuthNotice> : null}

      {status === "ready" ? (
        <form onSubmit={submit} className="auth-form">
          <AuthField
            label="New password"
            icon={Lock}
            password
            placeholder="At least 8 characters"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoFocus
          />
          <AuthField
            label="Confirm new password"
            icon={Lock}
            password
            placeholder="Repeat your password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
          />
          {error ? <AuthError text={error} /> : null}
          <AuthSubmit pending={busy} label="Update password" pendingLabel="Saving…" />
        </form>
      ) : null}
    </AuthShell>
  );
}
