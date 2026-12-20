import { notFound } from "next/navigation";
import { Ring } from "@/client/components/admin/charts/marks";
import { Note, PageHead, Panel, StatTile } from "@/client/components/admin/ui/kit";
import { LiveTable } from "@/client/components/admin/ui/live-table";
import { Tabs } from "@/client/components/admin/ui/tabs";
import { AutoRefresh } from "@/client/components/ui/auto-refresh";
import { Badge } from "@/client/components/ui/badge";
import { requireAdmin } from "@/server/auth/session";
import { getBroadcastDetail } from "@/server/data/notifications";
import { formatDateTime } from "@/shared/lib/utils";
import { AUDIENCE_LABEL, BroadcastStatusBadge } from "../status";

export const dynamic = "force-dynamic";

const RECIPIENT_TONE = { pending: "amber", sent: "green", failed: "red" } as const;

export default async function BroadcastDetail({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireAdmin();
  const { id } = await params;
  const broadcastId = Number(id);
  if (!Number.isInteger(broadcastId) || broadcastId <= 0) notFound();

  const { broadcast, recipients } = await getBroadcastDetail(broadcastId);
  if (!broadcast) notFound();
  const inFlight = broadcast.status === "sending" || broadcast.status === "queued";
  const delivered = recipients.filter((r) => r.status === "sent").length;
  const deliveredPct = recipients.length ? Math.round((delivered / recipients.length) * 100) : 0;
  const pending = recipients.filter((r) => r.status === "pending").length;

  return (
    <>
      <AutoRefresh active={inFlight} />
      <PageHead
        back={{ href: "/admin/notifications", label: "Back to notifications" }}
        title={<span className="[overflow-wrap:anywhere]">{broadcast.subject}</span>}
        badges={<BroadcastStatusBadge status={broadcast.status} />}
        sub={`${AUDIENCE_LABEL[broadcast.audience]} · sent by ${broadcast.sent_by_email ?? "—"} · ${formatDateTime(broadcast.created_at)}`}
      />
      <div className="tiles">
        <StatTile label="Recipients" value={broadcast.recipient_count} />
        <StatTile
          label="Delivered"
          value={delivered}
          extra={recipients.length ? <Ring pct={deliveredPct} text={`${deliveredPct}%`} size={50} /> : null}
        />
        <StatTile label="Failed" value={recipients.filter((r) => r.status === "failed").length} />
        <StatTile label="Pending" value={pending} detail={inFlight ? "Sending ~1 per second — updating live" : undefined} />
      </div>
      {broadcast.error ? <Note tone="bad">{broadcast.error}</Note> : null}
      <Tabs
        className="mt-4"
        label="Broadcast"
        items={[
          {
            key: "delivery",
            label: "Delivery",
            count: recipients.length,
            content: (
              <Panel title="Delivery" sub="One email per startup, to every address on file">
                <LiveTable
                  per={25}
                  search={recipients.length > 10 ? "Search recipient or address" : undefined}
                  columns={[
                    { label: "Recipient", sort: true },
                    { label: "Addresses" },
                    { label: "Status", sort: true },
                    { label: "Sent", sort: true, className: "nw1" },
                  ]}
                  rows={recipients.map((r) => ({
                    key: String(r.id),
                    text: `${r.startup_name ?? "Custom address"} ${r.emails} ${r.status}`,
                    sort: [r.startup_name, null, r.status, r.sent_at],
                    cells: [
                      r.startup_id ? (
                        <a key="n" className="nm" href={`/admin/startups/${r.startup_id}`}>
                          {r.startup_name ?? `#${r.startup_id}`}
                        </a>
                      ) : (
                        <span key="n" className="nm">
                          {r.startup_name ?? "Custom address"}
                        </span>
                      ),
                      <span key="a" className="block min-w-[220px] [overflow-wrap:anywhere]">
                        {r.emails}
                      </span>,
                      <div key="s">
                        <Badge tone={RECIPIENT_TONE[r.status]}>{r.status}</Badge>
                        {r.error ? <small className="!text-[#96253f]">{r.error}</small> : null}
                      </div>,
                      formatDateTime(r.sent_at),
                    ],
                  }))}
                />
              </Panel>
            ),
          },
          {
            key: "message",
            label: "Message",
            content: (
              <Panel title="Message" sub="As written (merge fields filled per recipient)">
                <div className="letter !p-0">
                  <header className="[overflow-wrap:anywhere]">Subject: {broadcast.subject}</header>
                  <div className="[overflow-wrap:anywhere]">{broadcast.body}</div>
                </div>
              </Panel>
            ),
          },
        ]}
      />
    </>
  );
}
