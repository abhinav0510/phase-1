/**
 * Words for one deal's history on the CRM deal page: what each email step and timeline event means,
 * and a one-line summary of an event's details. Pure functions, so they are easy to test.
 */

export const STEP_LABEL: Record<string, string> = {
  initial: "First email",
  fu1: "Follow-up 1",
  fu2: "Follow-up 2",
  fu3: "Follow-up 3",
  reply: "Reply",
  manual: "Manual email",
};

export const MESSAGE_STATUS_LABEL: Record<string, string> = {
  queued: "scheduled",
  held: "held",
  claimed: "sending",
  sent: "sent",
  failed: "failed",
  skipped: "skipped",
  cancelled: "cancelled",
};

export const EVENT_LABEL: Record<string, string> = {
  shared: "Deal shared",
  followup_sent: "Follow-up sent",
  reply: "Investor replied",
  interested: "Interested",
  passed: "Passed",
  meeting_booked: "Meeting booked",
  meeting_held: "Meeting held",
  doc_requested: "Documents requested",
  doc_sent: "Documents sent",
  bounced: "Email bounced",
  paused: "Paused",
  resumed: "Resumed",
  status_changed: "Status changed",
  note: "Note",
};

export function stepLabel(step: string | null | undefined): string {
  if (!step) return "—";
  return STEP_LABEL[step] ?? step;
}

export function eventLabel(kind: string): string {
  return EVENT_LABEL[kind] ?? kind.replace(/_/g, " ");
}

type Payload = Record<string, unknown>;

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** A short, readable line for an event's details, or null when there is nothing worth showing. */
export function eventSummary(kind: string, payload: Payload | null | undefined): string | null {
  const p = payload ?? {};
  switch (kind) {
    case "shared":
    case "followup_sent": {
      const step = str(p.step);
      return step && step !== "initial" ? stepLabel(step) : null;
    }
    case "reply": {
      const text = str(p.text);
      const how = str(p.reply_kind);
      if (text && how) return `${text} (${how.replace(/_/g, " ")})`;
      return text ?? (how ? how.replace(/_/g, " ") : null);
    }
    case "passed":
      return str(p.pass_reason);
    case "status_changed": {
      const from = str(p.from);
      const to = str(p.to);
      return from || to ? `${from ?? "?"} → ${to ?? "?"}` : null;
    }
    case "note": {
      const text = str(p.text) ?? str(p.note);
      if (text) return text;
      const legacy = (p.legacy ?? {}) as Payload;
      const parts: string[] = [];
      const merged = str(legacy.merged_into);
      if (merged) parts.push(`Duplicate sheet row merged into ${merged}`);
      const next = str(legacy.next_action);
      if (next) parts.push(`sheet said: ${next}`);
      for (const [k, v] of Object.entries(legacy)) {
        if (k === "merged_into" || k === "next_action") continue;
        const s = str(v);
        if (s) parts.push(`${k.replace(/_/g, " ")}: ${s}`);
      }
      return parts.length ? parts.join("; ") : null;
    }
    default:
      return str(p.text) ?? str(p.reason) ?? null;
  }
}

/** True when the sheet had no date for this event, so its time is only a placeholder. */
export function eventDateUnknown(payload: Payload | null | undefined): boolean {
  return (payload ?? {}).date_unknown === true;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Gmail snippets arrive HTML-escaped (&#39;, &amp;). Turn them back into plain text. */
export function decodeEntities(s: string | null | undefined): string {
  if (!s) return "";
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m);
}

/** An email from one of our own mailboxes (as opposed to the investor or a bounce). */
export function isFromUs(fromEmail: string | null | undefined, ourDomain = "sidanaventures.com"): boolean {
  const e = (fromEmail ?? "").trim().toLowerCase();
  return e.endsWith(`@${ourDomain}`);
}
