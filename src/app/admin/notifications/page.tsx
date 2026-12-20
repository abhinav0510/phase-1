import { Building2, Mail, RefreshCw } from "lucide-react";
import { shortDay } from "@/client/components/admin/charts/build";
import { ChartCard } from "@/client/components/admin/charts/chart";
import { Legend, Ring } from "@/client/components/admin/charts/marks";
import { Empty, PageHead, Panel, StatTile } from "@/client/components/admin/ui/kit";
import { LiveTable } from "@/client/components/admin/ui/live-table";
import { Tabs } from "@/client/components/admin/ui/tabs";
import { requireAdmin } from "@/server/auth/session";
import { getLastContactSync, getStartupRecipients, listBroadcasts } from "@/server/data/notifications";
import { COL } from "@/shared/lib/chart-colors";
import { istToday } from "@/shared/lib/deal-sharing";
import { formatDateTime } from "@/shared/lib/utils";
import { BroadcastComposer } from "./composer";
import { AUDIENCE_LABEL, BroadcastStatusBadge } from "./status";
import { SyncContactsButton } from "./sync-button";

export const dynamic = "force-dynamic";

export default async function AdminNotifications() {
  const session = await requireAdmin();
  const [recipients, lastSync, broadcasts] = await Promise.all([
    getStartupRecipients(),
    getLastContactSync(),
    listBroadcasts(25),
  ]);
  const reachable = recipients.filter((r) => r.emails.length);
  const missing = recipients.filter((r) => !r.emails.length);
  const totalEmails = reachable.reduce((n, r) => n + r.emails.length, 0);
  const reachPct = recipients.length ? Math.round((reachable.length / recipients.length) * 100) : 0;
  // The sheet can list the same startup twice; show each name once.
  const unmatchedNames = Array.from(new Set((lastSync?.unmatched ?? []).map((u) => u.name)));
  const [syncDay, syncTime] = lastSync ? formatDateTime(lastSync.ran_at).split(", ") : [];

  const oldestFirst = [...broadcasts].reverse();
  const outcome = [
    { label: "Delivered", color: COL[2] },
    { label: "Failed", color: COL[4] },
  ];

  const sent = (
    <div className="g">
      <Panel className="c8" title="Recent broadcasts" sub="Every email sent from this panel, with delivery status">
        <LiveTable
          columns={[
            { label: "Subject", sort: true },
            { label: "Audience", sort: true },
            { label: "Delivered" },
            { label: "Status", sort: true },
            { label: "Sent", sort: true, className: "nw1" },
          ]}
          rows={broadcasts.map((b) => ({
            key: String(b.id),
            href: `/admin/notifications/${b.id}`,
            sort: [b.subject, AUDIENCE_LABEL[b.audience], null, b.status, b.created_at],
            cells: [
              <a key="s" className="nm block min-w-[180px] [overflow-wrap:anywhere]" href={`/admin/notifications/${b.id}`}>
                {b.subject}
              </a>,
              AUDIENCE_LABEL[b.audience],
              <span key="d" className="whitespace-nowrap">
                {b.sent_count}/{b.recipient_count}
                {b.failed_count ? <span className="bad"> · {b.failed_count} failed</span> : null}
              </span>,
              <BroadcastStatusBadge key="b" status={b.status} />,
              formatDateTime(b.created_at),
            ],
          }))}
          empty={
            <>
              <b>No emails sent yet</b>
              Broadcasts and test copies you send appear here with per-startup delivery status.
            </>
          }
        />
      </Panel>
      <ChartCard
        className="c4 max-[1180px]:!col-span-12"
        title="Delivered and failed"
        sub="Emails per broadcast, oldest first"
        spec={{
          type: "bars",
          h: 240,
          x: oldestFirst.map((b) => shortDay(istToday(Date.parse(b.created_at)))),
          titles: oldestFirst.map((b) => b.subject),
          hrefs: oldestFirst.map((b) => `/admin/notifications/${b.id}`),
          series: [
            { name: "Delivered", color: COL[2], v: oldestFirst.map((b) => b.sent_count) },
            { name: "Failed", color: COL[4], v: oldestFirst.map((b) => b.failed_count) },
          ],
        }}
        figures={{ head: ["Broadcast", "Delivered", "Failed"], rows: broadcasts.map((b) => [b.subject, b.sent_count, b.failed_count]) }}
        after={broadcasts.length ? <Legend items={outcome} /> : null}
        empty={broadcasts.length ? null : "No emails sent yet"}
      />
    </div>
  );

  const contacts = (
    <>
      <div className="tiles">
        <StatTile
          label="Startups reachable by email"
          value={`${reachable.length} / ${recipients.length}`}
          detail={missing.length ? `${missing.length} without an email on file` : "Every startup has an email"}
          icon={<Building2 className="ic" aria-hidden />}
          extra={recipients.length ? <Ring pct={reachPct} text={`${reachPct}%`} size={54} /> : null}
        />
        <StatTile
          label="Email addresses on file"
          value={totalEmails}
          detail="From the Founders Info sheet"
          icon={<Mail className="ic" aria-hidden />}
        />
        <StatTile
          label="Contacts last synced"
          value={lastSync ? (syncTime ?? syncDay) : "Never"}
          detail={lastSync ? `${syncTime ? `${syncDay} · ` : ""}${lastSync.trigger ?? "sync"} · runs hourly` : "Run a sync below"}
          icon={<RefreshCw className="ic" aria-hidden />}
        />
      </div>
      <div className="g">
        <Panel
          className={unmatchedNames.length ? "c6" : "c12"}
          title={`Startups without an email (${missing.length})`}
          sub="Add their emails to the Founders Info tab of the book; they are picked up on the next sync."
          right={<SyncContactsButton />}
        >
          {missing.length ? (
            <ul className="gap-x-6 sm:columns-2">
              {missing.map((m) => (
                <li key={m.id} className="break-inside-avoid py-1">
                  <a className="nm" href={`/admin/startups/${m.id}`}>
                    {m.name}
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="None — every platform startup is reachable." />
          )}
        </Panel>
        {unmatchedNames.length ? (
          <Panel
            className="c6"
            title={`Sheet startups not on the platform (${unmatchedNames.length})`}
            sub={
              <>
                Not included in &ldquo;All platform startups&rdquo;. Reach them via &ldquo;Also send to&rdquo;.
              </>
            }
          >
            <ul className="row">
              {unmatchedNames.map((name) => (
                <li key={name} className="b !whitespace-normal">
                  {name}
                </li>
              ))}
            </ul>
          </Panel>
        ) : null}
      </div>
    </>
  );

  return (
    <>
      <PageHead title="Email startups" sub="Contacts are mirrored hourly from the Founders Info sheet." />
      <Tabs
        label="Email startups"
        items={[
          {
            key: "compose",
            label: "Compose",
            content: (
              <BroadcastComposer
                startups={recipients.map((r) => ({ id: r.id, name: r.name, emails: r.emails, founderName: r.founderName }))}
                adminEmail={session.email}
              />
            ),
          },
          { key: "sent", label: "Recent broadcasts", count: broadcasts.length, content: sent },
          { key: "contacts", label: "Contacts", count: reachable.length, content: contacts },
        ]}
      />
    </>
  );
}
