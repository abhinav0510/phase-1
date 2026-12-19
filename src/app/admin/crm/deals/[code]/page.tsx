import { notFound } from "next/navigation";
import { RecordEdit } from "../../record-edit";
import { ArrowLeft } from "lucide-react";
import { Card, CardHeader, CardBody } from "@/client/components/admin/ui/card";
import { Table, THead, TH, TBody, TR, TD, EmptyState } from "@/client/components/admin/ui/table";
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

export const dynamic = "force-dynamic";

const STATUS_TONE: Record<string, "green" | "blue" | "violet" | "amber" | "red" | "gray"> = {
  active: "blue",
  replied: "violet",
  interested: "green",
  meeting: "green",
  passed: "red",
  bounced: "red",
  closed: "gray",
};

const EVENT_TONE: Record<string, "green" | "blue" | "violet" | "amber" | "red" | "gray"> = {
  shared: "blue",
  followup_sent: "gray",
  reply: "violet",
  interested: "green",
  meeting_booked: "green",
  meeting_held: "green",
  passed: "red",
  bounced: "red",
  paused: "amber",
  resumed: "amber",
};

const MESSAGE_TONE: Record<string, "green" | "blue" | "amber" | "red" | "gray"> = {
  sent: "green",
  queued: "blue",
  held: "amber",
  failed: "red",
};

/** A time in IST, e.g. "16 Dec 2026, 12:12". */
function ist(at: string | null | undefined): string {
  if (!at) return "—";
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
}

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

  const facts: [string, React.ReactNode][] = [
    ["Owner", b.owner_name ?? "—"],
    ["Match", r.match_type ?? "—"],
    ["Channel", r.channel ?? "—"],
    ["First shared", formatDate(b.first_shared_at)],
    ["Last contact", b.last_contact_at ? `${formatDate(b.last_contact_at)} · ${b.days_since_contact ?? "?"} days ago` : "—"],
    ["Stage", r.current_stage ?? "—"],
    ["Next action", b.next_action ?? "—"],
    [
      "Next due",
      b.next_due ? (
        <span className={b.is_active && b.days_overdue ? "font-medium text-red-600" : undefined}>
          {formatDate(b.next_due)}
          {b.is_active && b.days_overdue ? ` · ${b.days_overdue}d late` : ""}
        </span>
      ) : (
        "—"
      ),
    ],
    ["Next email", b.next_message_step ? `${stepLabel(b.next_message_step)} · ${formatDate(b.next_message_on)}` : "—"],
    ["Investor's response", r.response_text ? `${r.response_text}${r.response_kind ? ` (${r.response_kind.replace(/_/g, " ")})` : ""}` : (r.response_kind ?? "—")],
    ["Pass reason", r.pass_reason ?? "—"],
    ["Committed", r.committed_cr != null ? `INR ${r.committed_cr} Cr` : "—"],
  ];

  return (
    <div className="space-y-4">
      {/* Plain links on this page: Next.js's client navigation can drop these clicks when a
          background prefetch was cancelled (the same fix as on Profiles). */}
      {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
      <a href="/admin/crm/deals" className="inline-flex items-center gap-1 text-sm text-navy-500 hover:text-navy-800">
        <ArrowLeft className="h-4 w-4" /> Back to deals
      </a>

      <Card>
        <CardBody className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-mono text-xs text-navy-500">{b.deal_code}</p>
              <h1 className="text-lg font-semibold text-navy-900">
                <a href={`/admin/crm/startups?view=all&open=${b.startup_id}`} className="hover:underline">
                  {b.startup_name}
                </a>{" "}
                <span className="text-navy-400">×</span>{" "}
                <a href={`/admin/crm/investors?open=${b.investor_id}`} className="hover:underline">
                  {b.investor_name}
                </a>
              </h1>
            </div>
            <div className="flex flex-wrap items-center gap-1.5" data-deal-badges>
              <Badge tone={STATUS_TONE[b.status] ?? "gray"}>{b.status}</Badge>
              {b.is_active ? <Badge tone="blue">active</Badge> : <Badge tone="gray">not active</Badge>}
              {b.is_paused ? <Badge tone="amber">paused</Badge> : null}
              {b.replied ? <Badge tone="violet">replied</Badge> : null}
            </div>
          </div>
          {b.is_paused && r.pause_reason ? (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">Paused: {r.pause_reason}</p>
          ) : null}
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3" data-deal-facts>
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs font-medium text-navy-500">{label}</dt>
                <dd className="text-navy-800">{value}</dd>
              </div>
            ))}
          </dl>
          {r.notes ? (
            <div>
              <p className="text-xs font-medium text-navy-500">Notes</p>
              <p className="whitespace-pre-wrap text-sm text-navy-800">{r.notes}</p>
            </div>
          ) : null}
          <p className="text-xs text-navy-400">Read-only. Database as of the last refresh; the Pilot sheet may be newer.</p>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Investor contact" subtitle={`${b.investor_name} · team only`} />
        <CardBody>
          {contacts.length === 0 ? (
            <p className="text-sm text-navy-500">No contact on file.</p>
          ) : (
            <ul className="space-y-2 text-sm" data-deal-contacts>
              {contacts.map((c) => (
                <li key={c.email} className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-navy-800">{c.name ?? "—"}</span>
                  <span className="text-navy-600">{c.email}</span>
                  {c.cc_emails.length ? <span className="text-xs text-navy-500">cc {c.cc_emails.join(", ")}</span> : null}
                  {c.is_primary ? <Badge tone="blue">primary</Badge> : null}
                  {c.status !== "active" ? <Badge tone="red">{c.status}</Badge> : null}
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Emails" subtitle="The first email and follow-ups, scheduled and sent" />
        <CardBody className="p-0">
          {messages.length === 0 ? (
            <div className="p-5">
              <EmptyState title="No emails" message="Nothing has been sent or scheduled for this deal." />
            </div>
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
                    <TD className="font-medium text-navy-800">{stepLabel(m.step)}</TD>
                    <TD>
                      <Badge tone={MESSAGE_TONE[m.status] ?? "gray"}>{MESSAGE_STATUS_LABEL[m.status] ?? m.status}</Badge>
                    </TD>
                    <TD>{m.sent_at ? formatDate(m.sent_at) : "—"}</TD>
                    <TD>{m.scheduled_for ? formatDate(m.scheduled_for) : "—"}</TD>
                    <TD className="text-navy-500">{m.error ?? m.hold_reason ?? ""}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Email thread" subtitle="As the mail log recorded it (our mailboxes, in IST)" />
        <CardBody>
          {mail.length === 0 ? (
            <p className="text-sm text-navy-500">The mail log has no emails for this deal&apos;s thread.</p>
          ) : (
            <ol className="space-y-3" data-deal-mail>
              {mail.map((m, i) => {
                const ours = isFromUs(m.from_email);
                return (
                  <li key={`${m.thread_id}-${m.sent_at}-${i}`} className={`rounded-lg border px-3 py-2 ${ours ? "border-navy-100" : "border-violet-200 bg-violet-50/40"}`}>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-navy-500">
                      <span className="font-medium text-navy-700">{ours ? "Sent by us" : "From the investor side"}</span>
                      <span>{ist(m.sent_at)}</span>
                      {m.mailbox ? <span>· {m.mailbox}</span> : null}
                      {m.reply_kind ? <Badge tone="violet">{m.reply_kind.replace(/_/g, " ")}</Badge> : null}
                    </div>
                    {m.subject ? <p className="mt-1 text-sm font-medium text-navy-800">{decodeEntities(m.subject)}</p> : null}
                    {m.snippet ? <p className="text-sm text-navy-600">{decodeEntities(m.snippet)}</p> : null}
                    {m.reply_gist ? <p className="mt-1 text-xs text-violet-700">Gist: {m.reply_gist}</p> : null}
                  </li>
                );
              })}
            </ol>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Timeline" subtitle="Everything recorded on this deal, oldest first" />
        <CardBody>
          {events.length === 0 ? (
            <p className="text-sm text-navy-500">Nothing recorded yet.</p>
          ) : (
            <ol className="space-y-2" data-deal-timeline>
              {events.map((e) => {
                const summary = eventSummary(e.kind, e.payload);
                return (
                  <li key={e.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
                    <span className="w-36 shrink-0 text-xs text-navy-500">{eventDateUnknown(e.payload) ? "date not recorded" : formatDate(e.at)}</span>
                    <Badge tone={EVENT_TONE[e.kind] ?? "gray"}>{eventLabel(e.kind)}</Badge>
                    {summary ? <span className="text-navy-700">{summary}</span> : null}
                  </li>
                );
              })}
            </ol>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Meetings" subtitle={`${b.startup_name} with ${b.investor_name}`} />
        <CardBody>
          {meetings.length === 0 ? (
            <p className="text-sm text-navy-500">No meetings on the calendar between them.</p>
          ) : (
            <ul className="space-y-2 text-sm" data-deal-meetings>
              {meetings.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-navy-800">{ist(m.scheduled_at)}</span>
                  {m.held ? <Badge tone="green">held</Badge> : m.scheduled_at && new Date(m.scheduled_at) > new Date() ? <Badge tone="blue">upcoming</Badge> : null}
                  {m.status ? <Badge tone="gray">{m.status}</Badge> : null}
                  {m.duration_min ? <span className="text-xs text-navy-500">{m.duration_min} min</span> : null}
                  {m.notes ? <span className="text-navy-600">{m.notes}</span> : null}
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
      <RecordEdit
            boxed
            kind="deal"
            authId={session.authId}
            id={b.deal_id}
            code={b.deal_code}
            version={r.version ?? 1}
            current={{ next_action: b.next_action, next_due: b.next_due, notes: r.notes, is_paused: !!b.is_paused, pause_reason: r.pause_reason }}
          />
    </div>
  );
}
