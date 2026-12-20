"use client";

import { useState, useTransition } from "react";
import { KeyRound, Loader2, Check, Copy } from "lucide-react";
import { resetUserPassword } from "./actions";

export function ResetPasswordButton({ userId, userName }: { userId: string; userName: string | null }) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<{ tempPassword: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [boxOpen, setBoxOpen] = useState(false);

  function handleClick() {
    if (!confirming) {
      setConfirming(true);
      return;
    }
    setError(null);
    setResult(null);
    startTransition(async () => {
      const r = await resetUserPassword(userId);
      if (r.ok) {
        setResult({ tempPassword: r.tempPassword });
        setBoxOpen(true);
        setConfirming(false);
      } else {
        setError(r.error);
        setConfirming(false);
      }
    });
  }

  function copyPassword() {
    if (!result) return;
    navigator.clipboard.writeText(result.tempPassword);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  if (result && boxOpen) {
    return (
      <>
        <div
          className="md"
          role="dialog"
          aria-modal="true"
          aria-label={`Temporary password for ${userName ?? "user"}`}
          onKeyDown={(e) => {
            if (e.key === "Escape") setBoxOpen(false);
          }}
        >
          <h2>Temporary password for {userName ?? "user"}</h2>
          <p className="mb-3">Share it with them now. They must set their own at the next sign-in.</p>
          <code className="code">{result.tempPassword}</code>
          <div className="row">
            <button type="button" className="btn" onClick={copyPassword} title="Copy to clipboard">
              {copied ? <Check className="ic ok" aria-hidden /> : <Copy className="ic" aria-hidden />}
              {copied ? "Copied" : "Copy to clipboard"}
            </button>
            <button type="button" className="btn p" autoFocus onClick={() => setBoxOpen(false)}>
              Done
            </button>
          </div>
        </div>
        <div className="veil m" />
      </>
    );
  }

  // The password stays in the row until the page is left, in case the box was closed too soon.
  if (result) {
    return (
      <div className="flex items-center gap-2">
        <code className="sh">{result.tempPassword}</code>
        <button type="button" className="tb" onClick={copyPassword} title="Copy to clipboard" aria-label="Copy to clipboard">
          {copied ? <Check className="ic ok" aria-hidden /> : <Copy className="ic" aria-hidden />}
        </button>
      </div>
    );
  }

  if (error) {
    return <span className="bad">{error}</span>;
  }

  return (
    <button
      type="button"
      className={confirming ? "btn s !border-[#b1324c] !bg-[#b1324c] !text-white" : "btn s"}
      onClick={handleClick}
      onBlur={() => setConfirming(false)}
      disabled={pending}
    >
      {pending ? <Loader2 className="ic spin" aria-hidden /> : <KeyRound className="ic" aria-hidden />}
      {confirming ? `Reset ${userName ?? "user"}?` : "Reset password"}
    </button>
  );
}
