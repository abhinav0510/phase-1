import Link from "next/link";
import { words } from "@/client/components/admin/charts/build";
import { ChartCard, Donut } from "@/client/components/admin/charts/chart";
import { HBars } from "@/client/components/admin/charts/marks";
import { Note, PageHead, StatTile } from "@/client/components/admin/ui/kit";
import { requireAdmin } from "@/server/auth/session";
import { getDealSharingData, getMatchStateDistribution } from "@/server/data/admin";
import { colorOf, MATCH_STATE_COLOR } from "@/shared/lib/chart-colors";
import { categorizedPairs, firmMatches, isResponse, nz, type PipelineRow } from "@/shared/lib/deal-sharing";

export const dynamic = "force-dynamic";

export default async function AdminMatches() {
  await requireAdmin();
  const [dist, deals] = await Promise.all([getMatchStateDistribution(), getDealSharingData()]);
  const total = dist.reduce((a, b) => a + b.count, 0);
  const sent = dist.find((d) => d.state === "sent")?.count ?? 0;
  const queued = dist.find((d) => d.state === "queued")?.count ?? 0;
  const states = dist.map((d) => ({ label: words(d.state), value: d.count, color: colorOf(MATCH_STATE_COLOR, d.state) }));

  // The steps after a match live in the PIPELINE tab, counted like the startup pages: one per startup and firm.
  const pairs = categorizedPairs(deals.rows, deals.meetings);
  const byStartup = new Map<string, PipelineRow[]>();
  for (const r of deals.rows) {
    const k = nz(r.startup);
    if (k) byStartup.set(k, [...(byStartup.get(k) ?? []), r]);
  }
  const startups = [...byStartup].map(([k, rows]) => {
    const firms = firmMatches(rows, pairs.filter((p) => nz(p.startup) === k));
    return { key: k, name: rows[0].startup?.trim() ?? "", firms: firms.length, queued: firms.filter((f) => f.status === "queued").length };
  });
  const is = (...c: string[]) => pairs.filter((p) => c.includes(p.category)).length;
  const steps = [
    { label: "Matched", value: startups.reduce((a, s) => a + s.firms, 0), color: "#14213c" },
    { label: "Shared", value: pairs.length, color: "#0a5a98" },
    { label: "Replied", value: pairs.filter((p) => isResponse(p.category)).length, color: "#1f84c9" },
    { label: "Interested or meeting", value: is("interested", "tobook", "meeting"), color: "#3c8f2d" },
    { label: "Meeting", value: is("meeting"), color: "#6dc958" },
  ];
  const queues = startups
    .filter((s) => s.queued)
    .sort((a, b) => b.queued - a.queued)
    .slice(0, 8)
    .map((s) => ({ label: s.name, value: s.queued, href: deals.startupIds[s.key] ? `/admin/startups/${deals.startupIds[s.key]}?tab=matches` : undefined }));
  const unread = deals.state === "ready" ? null : "The PIPELINE deals can't be read right now.";

  return (
    <>
      <PageHead title="Matches" sub="Startup ↔ investor match pipeline" />
      <div className="tiles">
        <StatTile label="Total matches" value={total} detail="All startups and investors" />
        <StatTile label="Sent" value={sent} detail={total ? `${Math.round((sent / total) * 100)}% of all matches` : null} />
        <StatTile label="Queued" value={queued} detail="Waiting to be sent" />
      </div>
      <div className="g eq">
        <ChartCard
          className="c6"
          title="From match to meeting"
          sub="How many are left at each step. From the PIPELINE tab, one per startup and investor firm."
          spec={{ type: "funnel", h: 270, rows: steps }}
          figures={{ head: ["Step", "Count"], rows: steps.map((s) => [s.label, s.value]) }}
          empty={unread ?? (steps[0].value ? null : "No matches in PIPELINE yet")}
        />
        <ChartCard
          className="c6"
          title="Matches by state"
          sub="Startup ↔ investor match pipeline"
          chart={<Donut rows={states} center={[total.toLocaleString("en-IN"), "matches"]} h={200} />}
          figures={{ head: ["State", "Matches"], rows: states.map((s) => [s.label, s.value]) }}
        />
      </div>
      <ChartCard
        title="Queued matches per startup"
        sub="The eight longest queues in the PIPELINE tab. Click one to open its matches."
        chart={<HBars rows={queues} />}
        figures={{ head: ["Startup", "Queued"], rows: queues.map((q) => [q.label, q.value]) }}
        empty={unread ?? (queues.length ? null : "Nothing is queued.")}
      />
      <Note>
        Per-startup matches (with investor names, fit and priority) are shown on each <Link href="/admin/startups">startup&apos;s detail page</Link>.
      </Note>
    </>
  );
}
