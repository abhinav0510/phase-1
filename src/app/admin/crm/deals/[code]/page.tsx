import { CalendarClock } from "lucide-react";
import { notFound } from "next/navigation";
import { DEAL_STATUS_TONE, EVENT_TONE, Facts, ist, type Tone } from "@/client/components/admin/crm/ui";
import { Empty, Note, Panel } from "@/client/components/admin/ui/kit";
import { Table, THead, TH, TBody, TR, TD } from "@/client/components/admin/ui/table";
import { Tabs } from "@/client/components/admin/ui/tabs";
import { Badge } from "@/client/components/ui/badge";
import { requireAdmin } from "@/server/auth/session";
import { getCrmDeal } from "@/server/data/admin";
import { formatDate } from "@/shared/lib/utils";
import {
  MESSAGE_STATUS_LABEL,
  decodeEntities,
  eventDateUnknown,
  eventLabel,
  eventSummary,
  isFromUs,
  stepLabel,
} from "@/shared/lib/deal-timeline";
import { BackLink } from "../../back-link";
import { recordTabs } from "../../record-edit";

export const dynamic = "force-dynamic";

const MESSAGE_TONE: Record<string, Tone> = {
  sent: "green",
  queued: "blue",
  held: "amber",
  failed: "red",
};

/** Cancelled or missed: by its status, or by the calendar title ("Canceled: …"). */
const isOff = (m: { status: string | null; notes: string | null }) => /^(cancell?ed|no_show)$/i.test(m.status ?? "") || /^cancell?ed\b/i.test(m.notes ?? "");

/**
 * One deal, read-only (DELIVERY-PHASES Phase 3: CRM read-only screens). Everything the database holds
 * for the deal in one place: where it stands, the emails scheduled and sent, the actual Gmail thread
 * as the mail log recorded it, the timeline, and meetings between the startup and the investor.
 */
export default async function CrmDealPage({ params }: { params: Promise<{ code: string }> }) {
  const session = await requireAdmin();
  const { code } = await params;
  const deal = await getCrmDeal(decodeURIComponent(code));
  if (!deal) notFound();
  const { board: b, record: r, contacts, messages, events, mail, meetings } = deal;
  const { tabs: editTabs } = await recordTabs(
    {
      kind: "deal",
      authId: session.authId,
      id: b.deal_id,
      code: b.deal_code,
      version: r.version ?? 1,
      current: { next_action: b.next_action, next_due: b.next_due, notes: r.notes, is_paused: !!b.is_paused, pause_reason: r.pause_reason },
    },
    "Change history",
  );

  const facts: [string, React.ReactNode][] = [
    ["Owner", b.owner_name],
    ["Match", r.match_type],
    ["Channel", r.channel],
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
    ["Committed", r.committed_cr != null ? `INR ${r.committed_cr} Cr` : null],
  ];

  const happened = (kind: string) => events.some((e) => e.kind === kind);
  const meeting = b.status === "meeting" || happened("meeting_booked") || happened("meeting_held") || meetings.some((m) => m.held || !isOff(m));
  const reach: [string, boolean][] = [
    ["Matched", true],
    ["Shared", !!b.first_shared_at || messages.some((m) => m.step === "initial" && m.status === "sent")],
    ["Replied", b.replied],
    ["Interested", b.status === "interested" || happened("interested") || r.response_kind === "interested"],
    ["Meeting", meeting],
  ];

  const overview = (
    <div className="g eq">
      <Panel className="c8" title="Deal details">
        <div data-deal-facts>
          <Facts items={facts} />
        </div>
      </Panel>
      <div className="c4">
        <Panel title="Investor contact" sub={`${b.investor_name} · team only`}>
          {contacts.length === 0 ? (
            <p className="sub">No contact on file.</p>
          ) : (
            <ul data-deal-contacts>
              {contacts.map((c) => (
                <li key={c.email} className="li">
                  <div style={{ overflowWrap: "anywhere" }}>
                    <b>{c.name ?? "—"}</b>
                    <small>{c.email}</small>
                    {c.cc_emails.length ? <small>cc {c.cc_emails.join(", ")}</small> : null}
                  </div>
                  {c.is_primary ? <Badge tone="blue">primary</Badge> : null}
                  {c.status !== "active" ? <Badge tone="red">{c.status}</Badge> : null}
                </li>
              ))}
            </ul>
          )}
        </Panel>
        {r.notes ? (
          <Panel title="Notes">
            <p className="pre">{r.notes}</p>
          </Panel>
        ) : null}
      </div>
    </div>
  );

  const emails = (
    <div className="g">
      <Panel className="c6" title="Emails" sub="The first email and follow-ups, scheduled and sent">
        {messages.length === 0 ? (
          <Empty title="No emails" message="Nothing has been sent or scheduled for this deal." />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Step</TH>
                <TH>Status</TH>
                <TH>Sent</TH>
                <TH>Scheduled for</TH>
                <TH>Note</TH>
              </tr>
            </THead>
            <TBody>
              {messages.map((m) => (
                <TR key={m.id}>
                  <TD className="nw1">
                    <span className="nm">{stepLabel(m.step)}</span>
                  </TD>
                  <TD>
                    <Badge tone={MESSAGE_TONE[m.status] ?? "gray"}>{MESSAGE_STATUS_LABEL[m.status] ?? m.status}</Badge>
                  </TD>
                  <TD className="nw1">{m.sent_at ? formatDate(m.sent_at) : "—"}</TD>
                  <TD className="nw1">{m.scheduled_for ? formatDate(m.scheduled_for) : "—"}</TD>
                  <TD>{m.error ?? m.hold_reason ?? ""}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Panel>
      <Panel className="c6" title="Email thread" sub="As the mail log recorded it (our mailboxes, in IST)">
        {mail.length === 0 ? (
          <p className="sub">The mail log has no emails for this deal&apos;s thread.</p>
        ) : (
          <ol data-deal-mail>
            {mail.map((m, i) => {
              const ours = isFromUs(m.from_email);
              return (
                <li key={`${m.thread_id}-${m.sent_at}-${i}`} className={ours ? "mail" : "mail in"} style={{ overflowWrap: "anywhere" }}>
                  <div className="row sp">
                    <span className="row">
                      <b>{ours ? "Sent by us" : "From the investor side"}</b>
                      {m.reply_kind ? <Badge tone="violet">{m.reply_kind.replace(/_/g, " ")}</Badge> : null}
                    </span>
                    <small>
                      {ist(m.sent_at)}
                      {m.mailbox ? ` · ${m.mailbox}` : ""}
                    </small>
                  </div>
                  {m.subject ? <p style={{ fontWeight: 600, marginTop: 4 }}>{decodeEntities(m.subject)}</p> : null}
                  {m.snippet ? <p>{decodeEntities(m.snippet)}</p> : null}
                  {m.reply_gist ? <p className="sub">Gist: {m.reply_gist}</p> : null}
                </li>
              );
            })}
          </ol>
        )}
      </Panel>
    </div>
  );

  const timeline = (
    <Panel title="Timeline" sub="Everything recorded on this deal, oldest first">
      {events.length === 0 ? (
        <p className="sub">Nothing recorded yet.</p>
      ) : (
        <ol className="tl" data-deal-timeline>
          {events.map((e) => {
            const summary = eventSummary(e.kind, e.payload);
            return (
              <li key={e.id} className={EVENT_TONE[e.kind]}>
                <b>{eventLabel(e.kind)}</b>
                {summary ? <p>{summary}</p> : null}
                <small>{eventDateUnknown(e.payload) ? "date not recorded" : formatDate(e.at)}</small>
              </li>
            );
          })}
        </ol>
      )}
    </Panel>
  );

  const meetingList = (
    <Panel title="Meetings" sub={`${b.startup_name} with ${b.investor_name}`}>
      {meetings.length === 0 ? (
        <p className="sub">No meetings on the calendar between them.</p>
      ) : (
        <ul data-deal-meetings>
          {meetings.map((m) => (
            <li key={m.id} className="li">
              <span className={m.held ? "dot green" : "dot"}>
                <CalendarClock className="ic" aria-hidden />
              </span>
              <div>
                <b>{ist(m.scheduled_at)}</b>
                {m.duration_min || m.notes ? <small>{[m.duration_min ? `${m.duration_min} min` : null, m.notes].filter(Boolean).join(" · ")}</small> : null}
              </div>
              {m.held ? <Badge tone="green">held</Badge> : m.scheduled_at && new Date(m.scheduled_at) > new Date() ? <Badge tone="blue">upcoming</Badge> : null}
              {m.status ? <Badge tone="gray">{m.status}</Badge> : null}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );

  return (
    <>
      <BackLink href="/admin/crm/deals">Back to deals</BackLink>
      <div className="ph">
        <div>
          <h2>
            <a className="nm" href={`/admin/crm/startups?view=all&open=${b.startup_id}`}>
              {b.startup_name}
            </a>{" "}
            ×{" "}
            <a className="nm" href={`/admin/crm/investors?open=${b.investor_id}`}>
              {b.investor_name}
            </a>
          </h2>
          <p>{b.deal_code}</p>
        </div>
        <div className="acts" data-deal-badges>
          <Badge tone={DEAL_STATUS_TONE[b.status] ?? "gray"}>{b.status}</Badge>
          {b.is_active ? <Badge tone="blue">active</Badge> : <Badge tone="gray">not active</Badge>}
          {b.is_paused ? <Badge tone="amber">paused</Badge> : null}
          {b.replied ? <Badge tone="violet">replied</Badge> : null}
        </div>
      </div>
      {b.is_paused && r.pause_reason ? <Note tone="warn" style={{ marginBottom: 14 }}>Paused: {r.pause_reason}</Note> : null}
      <Panel style={{ marginBottom: 14 }}>
        <ol className="reach" aria-label="How far this deal has come" data-reach>
          {reach.map(([label, on]) => (
            <li key={label} className={on ? "on" : undefined}>
              {label}
              <span className="sr-only">{on ? ": yes" : ": not yet"}</span>
            </li>
          ))}
        </ol>
      </Panel>
      <Tabs
        label="Deal"
        items={[
          { key: "overview", label: "Overview", content: overview },
          { key: "emails", label: "Emails", count: messages.length, content: emails },
          { key: "timeline", label: "Timeline", count: events.length, content: timeline },
          { key: "meetings", label: "Meetings", count: meetings.length, content: meetingList },
          ...editTabs,
        ]}
      />
      <p className="sub" style={{ marginTop: 14 }}>
        Read-only. Database as of the last refresh; the Pilot sheet may be newer.
      </p>
    </>
  );
}
