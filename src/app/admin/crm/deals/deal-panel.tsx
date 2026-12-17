import { Badge } from "@/client/components/ui/badge";
import { CrmDrawer } from "@/client/components/admin/crm/drawer";
import { DEAL_STATUS_TONE, Facts, Section, ist } from "@/client/components/admin/crm/ui";
import type { CrmDeal } from "@/server/data/admin";
import { RecordEdit } from "../record-edit";
import { formatDate } from "@/shared/lib/utils";
import { MESSAGE_STATUS_LABEL, eventDateUnknown, eventLabel, eventSummary, stepLabel } from "@/shared/lib/deal-timeline";

/** The deal panel that slides in on the Deals tab: the essentials, with a link to the full page. */
export function DealPanel({ deal, closeHref, authId }: { deal: CrmDeal; closeHref: string; authId: string }) {
  const { board: b, record: r, messages, events } = deal;
  const recent = [...events].reverse().slice(0, 8);
  return (
    <CrmDrawer
      closeHref={closeHref}
      eyebrow={
        <span className="font-mono">
          {b.deal_code} · sheet: PIPELINE
        </span>
      }
      title={
        <>
          {b.startup_name} <span className="text-navy-400">×</span> {b.investor_name}
        </>
      }
      badges={
        <span className="flex flex-wrap gap-1.5" data-deal-badges>
          <Badge tone={DEAL_STATUS_TONE[b.status] ?? "gray"}>{b.status}</Badge>
          {b.is_active ? <Badge tone="blue">active</Badge> : <Badge tone="gray">not active</Badge>}
          {b.is_paused ? <Badge tone="amber">paused</Badge> : null}
          {b.replied ? <Badge tone="violet">replied</Badge> : null}
        </span>
      }
    >
      {b.is_paused && r.pause_reason ? <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800">Paused: {r.pause_reason}</p> : null}
      <Facts
        items={[
          ["Owner", b.owner_name],
          ["First shared", formatDate(b.first_shared_at)],
          ["Last contact", b.last_contact_at ? `${formatDate(b.last_contact_at)} · ${b.days_since_contact ?? "?"} days ago` : null],
          ["Stage", r.current_stage],
          ["Next action", b.next_action],
          [
            "Next due",
            b.next_due ? (
              <span className={b.is_active && b.days_overdue ? "font-medium text-red-600" : undefined}>
                {formatDate(b.next_due)}
                {b.is_active && b.days_overdue ? ` · ${b.days_overdue}d late` : ""}
              </span>
            ) : null,
          ],
          ["Next email", b.next_message_step ? `${stepLabel(b.next_message_step)} · ${formatDate(b.next_message_on)}` : null],
          ["Investor's response", r.response_text ? `${r.response_text}${r.response_kind ? ` (${r.response_kind.replace(/_/g, " ")})` : ""}` : r.response_kind],
          ["Pass reason", r.pass_reason],
        ]}
      />
      {r.notes ? (
        <Section title="Notes">
          <p className="whitespace-pre-wrap rounded-lg border border-navy-100 bg-navy-50/40 p-3 text-navy-700">{r.notes}</p>
        </Section>
      ) : null}
      <Section title="Emails">
        {messages.length === 0 ? (
          <p className="text-navy-500">No emails recorded.</p>
        ) : (
          <ul className="space-y-1">
            {messages.map((m) => (
              <li key={m.id} className="flex items-center gap-2">
                <span className="w-24 text-navy-700">{stepLabel(m.step)}</span>
                <Badge tone={m.status === "sent" ? "green" : m.status === "queued" ? "blue" : "gray"}>{MESSAGE_STATUS_LABEL[m.status] ?? m.status}</Badge>
                <span className="text-xs text-navy-500">{m.sent_at ? ist(m.sent_at) : m.scheduled_for ? `for ${formatDate(m.scheduled_for)}` : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title="Latest on the timeline">
        {recent.length === 0 ? (
          <p className="text-navy-500">Nothing recorded yet.</p>
        ) : (
          <ol className="space-y-2 border-l-2 border-navy-100 pl-4" data-panel-timeline>
            {recent.map((e) => {
              const s = eventSummary(e.kind, e.payload);
              return (
                <li key={e.id}>
                  <div className="font-medium text-navy-800">
                    {eventLabel(e.kind)}
                    {s ? <span className="font-normal text-navy-600"> · {s}</span> : null}
                  </div>
                  <div className="text-xs text-navy-400">{eventDateUnknown(e.payload) ? "date not recorded" : formatDate(e.at)}</div>
                </li>
              );
            })}
          </ol>
        )}
      </Section>
      <div className="flex flex-wrap gap-2 pt-1">
        {/* A plain link: Next.js's client navigation can drop a click into a detail page (see Profiles). */}
        <a href={`/admin/crm/deals/${b.deal_code}`} className="rounded-lg bg-navy-900 px-3 py-2 text-sm font-medium text-white hover:bg-navy-800">
          Open the full deal page
        </a>
        <a href={`/admin/crm/startups?view=all&open=${b.startup_id}`} className="rounded-lg border border-navy-200 px-3 py-2 text-sm text-navy-700 hover:bg-navy-50">
          Startup
        </a>
        <a href={`/admin/crm/investors?open=${b.investor_id}`} className="rounded-lg border border-navy-200 px-3 py-2 text-sm text-navy-700 hover:bg-navy-50">
          Investor
        </a>
      </div>
      <RecordEdit
        kind="deal"
        authId={authId}
        id={b.deal_id}
        code={b.deal_code}
        version={r.version ?? 1}
        current={{ next_action: b.next_action, next_due: b.next_due, notes: r.notes, is_paused: !!b.is_paused, pause_reason: r.pause_reason }}
      />
    </CrmDrawer>
  );
}
