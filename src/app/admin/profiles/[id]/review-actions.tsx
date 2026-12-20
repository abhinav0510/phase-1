"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, MessageSquareWarning } from "lucide-react";
import { Note } from "@/client/components/admin/ui/kit";
import { reviewProfile } from "../actions";
import type { ProfileStatus } from "@/shared/types/db";

export function ReviewActions({ startupId, status }: { startupId: number; status: ProfileStatus }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  function decide(decision: "approve" | "changes") {
    setMsg(null);
    startTransition(async () => {
      const r = await reviewProfile({ startupId, decision, note });
      if (r.ok) {
        setNote("");
        setMsg({
          ok: true,
          text: decision === "approve" ? "Approved." : "Sent back to the founder with your note.",
        });
        router.refresh();
      } else {
        setMsg({ ok: false, text: r.error });
      }
    });
  }

  return (
    <div>
      {status === "draft" ? <Note>The founder hasn&apos;t submitted this yet. You can still approve it or leave a note.</Note> : null}
      <label htmlFor="review-note" className="f" style={{ marginTop: 12 }}>
        Note to the founder (required when asking for changes)
      </label>
      <textarea
        id="review-note"
        rows={3}
        value={note}
        maxLength={1000}
        onChange={(e) => setNote(e.target.value)}
        placeholder="e.g. Please add your ARR basis and the amount already committed."
        style={{ marginTop: 4 }}
      />
      {msg ? (
        <Note role="status" tone={msg.ok ? "ok" : "bad"}>
          {msg.text}
        </Note>
      ) : null}
      <div className="row" style={{ marginTop: 12 }}>
        <button type="button" onClick={() => decide("approve")} disabled={pending} className="btn p">
          <CheckCircle2 className="ic" aria-hidden />
          Approve
        </button>
        <button type="button" onClick={() => decide("changes")} disabled={pending || note.trim().length < 3} className="btn">
          <MessageSquareWarning className="ic" aria-hidden />
          Request changes
        </button>
      </div>
    </div>
  );
}
