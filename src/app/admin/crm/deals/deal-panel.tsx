import { ExternalLink } from "lucide-react";
import { CrmDrawer } from "@/client/components/admin/crm/drawer";
import { DEAL_STATUS_TONE, EVENT_TONE, Facts, ist } from "@/client/components/admin/crm/ui";
import { Note, Panel } from "@/client/components/admin/ui/kit";
import { Tabs } from "@/client/components/admin/ui/tabs";
import { Badge } from "@/client/components/ui/badge";
import type { CrmDeal } from "@/server/data/admin";
import { recordTabs } from "../record-edit";
import { formatDate } from "@/shared/lib/utils";
import { MESSAGE_STATUS_LABEL, eventDateUnknown, eventLabel, eventSummary, stepLabel } from "@/shared/lib/deal-timeline";

const MESSAGE_TONE = { sent: "green", queued: "blue", held: "amber", failed: "red" } as const;

/** The deal panel that slides in on the Deals tab: the essentials, with a link to the full page. */
export async function DealPanel({ deal, closeHref, authId }: { deal: CrmDeal; closeHref: string; authId: string }) {
  const { board: b, record: r, messages, events } = deal;
  const recent = [...events].reverse().slice(0, 8);
  const { tabs } = await recordTabs({
    kind: "deal",
    authId,
    id: b.deal_id,
    code: b.deal_code,
    version: r.version ?? 1,
    current: { next_action: b.next_action, next_due: b.next_due, notes: r.notes, is_paused: !!b.is_paused, pause_reason: r.pause_reason },
  });

  const overview = (
    <>
      {b.is_paused && r.pause_reason ? <Note tone="warn" style={{ marginBottom: 12 }}>Paused: {r.pause_reason}</Note> : null}
      <Panel>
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
                <span className={b.is_active && b.days_overdue ? "late" : undefined}>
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
      </Panel>
      {r.notes ? (
        <Panel title="Notes">
          <p className="pre">{r.notes}</p>
        </Panel>
      ) : null}
      <div className="row" style={{ marginTop: 14 }}>
        {/* Plain links: Next.js's client navigation can drop a click into a detail page (see Profiles). */}
        <a href={`/admin/crm/deals/${b.deal_code}`} className="btn p">
          <ExternalLink className="ic" aria-hidden />
          Open the full deal page
        </a>
        <a href={`/admin/crm/startups?view=all&open=${b.startup_id}`} className="btn">
          Startup
        </a>
        <a href={`/admin/crm/investors?open=${b.investor_id}`} className="btn">
          Investor
        </a>
      </div>
    </>
  );

  const emails = (
    <Panel title="Emails">
      {messages.length === 0 ? (
        <p className="sub">No emails recorded.</p>
      ) : (
        <ul>
          {messages.map((m) => (
            <li key={m.id} className="li">
              <div>
                <b>{stepLabel(m.step)}</b>
              </div>
              <Badge tone={MESSAGE_TONE[m.status as keyof typeof MESSAGE_TONE] ?? "gray"}>{MESSAGE_STATUS_LABEL[m.status] ?? m.status}</Badge>
              <small style={{ minWidth: 150, textAlign: "right" }}>{m.sent_at ? ist(m.sent_at) : m.scheduled_for ? `for ${formatDate(m.scheduled_for)}` : ""}</small>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );

  const timeline = (
    <Panel title="Latest on the timeline" sub={events.length > recent.length ? `The last ${recent.length} of ${events.length}, newest first` : "Newest first"}>
      {recent.length === 0 ? (
        <p className="sub">Nothing recorded yet.</p>
      ) : (
        <ol className="tl" data-panel-timeline>
          {recent.map((e) => {
            const s = eventSummary(e.kind, e.payload);
            return (
              <li key={e.id} className={EVENT_TONE[e.kind]}>
                <b>{eventLabel(e.kind)}</b>
                {s ? <> · {s}</> : null}
                <small>{eventDateUnknown(e.payload) ? "date not recorded" : formatDate(e.at)}</small>
              </li>
            );
          })}
        </ol>
      )}
    </Panel>
  );

  return (
    <CrmDrawer
      bare
      closeHref={closeHref}
      eyebrow={<>{b.deal_code} · sheet: PIPELINE</>}
      title={
        <>
          {b.startup_name} × {b.investor_name}
        </>
      }
      badges={
        <span className="row" data-deal-badges>
          <Badge tone={DEAL_STATUS_TONE[b.status] ?? "gray"}>{b.status}</Badge>
          {b.is_active ? <Badge tone="blue">active</Badge> : <Badge tone="gray">not active</Badge>}
          {b.is_paused ? <Badge tone="amber">paused</Badge> : null}
          {b.replied ? <Badge tone="violet">replied</Badge> : null}
        </span>
      }
    >
      <Tabs
        name="panel"
        look="drawer"
        label="Deal"
        items={[
          { key: "overview", label: "Overview", content: overview },
          { key: "emails", label: "Emails", count: messages.length, content: emails },
          { key: "timeline", label: "Timeline", count: events.length, content: timeline },
          ...tabs,
        ]}
      />
    </CrmDrawer>
  );
}
