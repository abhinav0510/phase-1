import { tally } from "@/client/components/admin/charts/build";
import { HBars, Strip } from "@/client/components/admin/charts/marks";
import { Empty, Note, PageHead, Panel } from "@/client/components/admin/ui/kit";
import { LiveTable } from "@/client/components/admin/ui/live-table";
import { requireAdmin } from "@/server/auth/session";
import { listPendingDocs } from "@/server/data/admin";
import { COL, GREY } from "@/shared/lib/chart-colors";
import { formatDateTime } from "@/shared/lib/utils";

export const dynamic = "force-dynamic";

/** listPendingDocs returns at most this many, the longest waiting first. */
const MOST = 100;

export default async function AdminDocuments() {
  await requireAdmin();
  const pending = await listPendingDocs();
  const now = Date.now();
  const age = (d: any): number | null => (d.requested_at ? Math.max(0, Math.floor((now - Date.parse(d.requested_at)) / 86_400_000)) : null);

  const ages = pending.map(age);
  const between = (from: number, to: number) => ages.filter((a) => a !== null && a >= from && a <= to).length;
  const undated = ages.filter((a) => a === null).length;
  const waiting = [
    { label: "Up to 7 days", value: between(0, 7), color: COL[0] },
    { label: "8 to 14 days", value: between(8, 14), color: COL[1] },
    { label: "Over 14 days", value: between(15, Infinity), color: COL[4] },
    ...(undated ? [{ label: "No date", value: undated, color: GREY }] : []),
  ];
  const missing = Object.entries(tally(pending, (d) => d.doc_type ?? "Not named"))
    .sort((a, b) => b[1] - a[1])
    .map(([label, value]) => ({ label, value }));
  const capped = pending.length >= MOST ? `The ${MOST} that have waited longest` : undefined;

  return (
    <>
      <PageHead title="Document verification queue" sub="Documents requested but not yet received" />
      {pending.length === 0 ? (
        <Panel>
          <Empty
            title="Nothing in the queue"
            message="The docs table currently has no pending items. When onboarding documents are requested through the deal workflows, they will appear here for review."
          />
        </Panel>
      ) : (
        <>
          <div className="g eq">
            <Panel className="c7" title="How long they have waited" sub={capped}>
              <Strip rows={waiting} />
            </Panel>
            <Panel className="c5 max-[1180px]:!col-span-12" title="What is missing" sub={capped}>
              <HBars rows={missing} />
            </Panel>
          </div>
          <Panel>
            <LiveTable
              per={25}
              columns={[
                { label: "Startup", sort: true, className: "min-w-[130px]" },
                { label: "Document", sort: true },
                { label: "Requested", sort: true, className: "nw1" },
                { label: "Chasers", sort: true },
              ]}
              rows={pending.map((d: any) => {
                const days = age(d);
                const name = d.startup ? (d.startup.name ?? `#${d.startup_id}`) : "—";
                return {
                  key: String(d.id),
                  href: d.startup ? `/admin/startups/${d.startup.id}` : undefined,
                  sort: [name, d.doc_type ?? null, d.requested_at ?? null, d.chaser_count ?? 0],
                  cells: [
                    d.startup ? (
                      <a key="s" className="nm" href={`/admin/startups/${d.startup.id}`}>
                        {name}
                      </a>
                    ) : (
                      "—"
                    ),
                    d.doc_type ?? "—",
                    <span key="r">
                      {formatDateTime(d.requested_at)}
                      {days === null ? null : <small>{days === 0 ? "today" : `${days} day${days === 1 ? "" : "s"} ago`}</small>}
                    </span>,
                    d.chaser_count ?? 0,
                  ],
                };
              })}
            />
          </Panel>
        </>
      )}
      <Note>
        File viewing via short-lived signed URLs will be wired once a Storage
        bucket for startup documents is confirmed. No Storage bucket is currently
        exposed on this project, so file download is a flagged integration point
        rather than a broken button.
      </Note>
    </>
  );
}
