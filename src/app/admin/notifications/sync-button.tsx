"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { syncContactsNow } from "./actions";

export function SyncContactsButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  function run() {
    setMsg(null);
    startTransition(async () => {
      const r = await syncContactsNow();
      if (r.ok) {
        setMsg({
          ok: true,
          text: `Synced: ${r.matched} startups, ${r.emails} emails (${r.rowsRead} sheet rows read).`,
        });
        router.refresh();
      } else {
        setMsg({ ok: false, text: r.error });
      }
    });
  }

  return (
    <div className="row">
      {msg ? (
        <p role="status" className={msg.ok ? "ok" : "bad"}>
          {msg.text}
        </p>
      ) : null}
      <button type="button" className="btn s" onClick={run} disabled={pending}>
        <RefreshCw className={pending ? "ic spin" : "ic"} aria-hidden />
        {pending ? "Syncing from Founders Info…" : "Sync now"}
      </button>
    </div>
  );
}
