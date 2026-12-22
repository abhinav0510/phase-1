"use client";

import { useState } from "react";
import { PillTabs } from "@/client/components/founder/pill-tabs";
import type { EmailVersion } from "@/shared/lib/email-html";

/** Cleaned HTML from the server (see cleanEmailHtml); placeholders are [data-slot] spans. */
export function EmailBody({ html }: { html: string }) {
  return (
    <div
      data-email-body
      className="text-sm leading-relaxed text-navy-700 [&_[data-slot]]:mx-0.5 [&_[data-slot]]:inline-block [&_[data-slot]]:rounded-md [&_[data-slot]]:bg-ocean-50 [&_[data-slot]]:px-1.5 [&_[data-slot]]:text-[12px] [&_[data-slot]]:font-medium [&_[data-slot]]:text-ocean-700 [&_[data-slot]]:ring-1 [&_[data-slot]]:ring-ocean-100 [&_[data-writeup]]:my-3 [&_[data-writeup]]:rounded-2xl [&_[data-writeup]]:border-l-4 [&_[data-writeup]]:border-ocean-200 [&_[data-writeup]]:bg-canvas [&_[data-writeup]]:px-4 [&_[data-writeup]]:py-3 [&_a]:break-all [&_a]:text-ocean-700 [&_a]:underline [&_li]:ml-5 [&_ol]:list-decimal [&_p]:my-2 [&_ul]:list-disc"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

export function EmailCard({ v, compact }: { v: EmailVersion; compact?: boolean }) {
  return (
    <div data-email={v.key} className="overflow-hidden rounded-2xl border border-navy-100 bg-white">
      <div className="border-b border-navy-100 bg-canvas/70 px-4 py-3">
        <p className="text-[11px] font-medium uppercase tracking-wide text-navy-400">Subject</p>
        <p data-email-subject className="mt-0.5 text-sm font-semibold text-tide">
          {v.subject || "—"}
        </p>
      </div>
      <div className={compact ? "px-4 py-3" : "px-4 py-4"}>
        <EmailBody html={v.html} />
        {compact ? null : <p className="mt-4 text-xs text-navy-400">Followed by the sender&apos;s signature.</p>}
      </div>
    </div>
  );
}

/** Switches between the versions of the first email. */
export function FirstEmail({ versions }: { versions: EmailVersion[] }) {
  const [key, setKey] = useState(versions[0]?.key ?? "");
  const v = versions.find((x) => x.key === key) ?? versions[0];
  if (!v) return null;
  return (
    <div className="space-y-3">
      {versions.length > 1 ? (
        <PillTabs tabs={versions.map((x) => ({ key: x.key, label: x.label }))} value={v.key} onChange={setKey} />
      ) : null}
      <p data-email-note className="text-xs text-navy-500">
        {v.note}
      </p>
      <EmailCard v={v} />
    </div>
  );
}
