import { fullDay, perWeek, sectorStage, tally, words } from "@/client/components/admin/charts/build";
import { ChartCard, Donut } from "@/client/components/admin/charts/chart";
import { HBars, Legend, Matrix } from "@/client/components/admin/charts/marks";
import { Note, PageHead } from "@/client/components/admin/ui/kit";
import { Tabs } from "@/client/components/admin/ui/tabs";
import { requireAdmin } from "@/server/auth/session";
import {
  getDailyWork,
  getDealSharingData,
  getInvestorShapes,
  getMatchStateDistribution,
  getMeetingTimes,
  getStartupFigures,
  getStartupShapes,
} from "@/server/data/admin";
import { BUCKET_COLOR, COL, colorOf, INVESTOR_STATUS_COLOR, STARTUP_STATUS_COLOR } from "@/shared/lib/chart-colors";
import { buildPairs, istToday } from "@/shared/lib/deal-sharing";

export const dynamic = "force-dynamic";

const WEEKS = 12;
const BUCKETS = ["HOT10", "A", "B", "C", "UNASSIGNED"];
const FAILED = "Couldn't load these figures. Reload to try again.";
const NONE = "No data for this period.";

const ranked = (t: Record<string, number>) => Object.entries(t).sort((a, b) => b[1] - a[1]);

export default async function AdminReports() {
  await requireAdmin();
  const [startups, investors, matchStates, deals, work, meetings, figures] = await Promise.all([
    getStartupShapes(),
    getInvestorShapes(),
    getMatchStateDistribution(),
    getDealSharingData(),
    getDailyWork(90),
    getMeetingTimes(),
    getStartupFigures(),
  ]);
  const today = istToday(Date.now());
  const emptyOf = (xs: unknown[] | null) => (xs === null ? FAILED : xs.length ? null : NONE);

  const status = ranked(tally(startups ?? [], (s) => s.status ?? "unknown")).map(([k, value]) => ({
    label: words(k),
    value,
    color: colorOf(STARTUP_STATUS_COLOR, k),
    href: k === "unknown" ? undefined : `/admin/startups?status=${k}`,
  }));
  const buckets = tally(startups ?? [], (s) => s.bucket ?? "UNASSIGNED");
  const bucket = BUCKETS.filter((b) => buckets[b]);
  const shape = sectorStage(figures ?? []);

  const types = ranked(tally(investors ?? [], (i) => i.type ?? "other")).map(([k, value]) => ({
    label: words(k),
    value,
    href: `/admin/investors?type=${k}`,
  }));
  const investorStatus = ranked(tally(investors ?? [], (i) => i.status ?? "unknown")).map(([k, value]) => ({
    label: words(k),
    value,
    color: colorOf(INVESTOR_STATUS_COLOR, k),
    href: k === "unknown" ? undefined : `/admin/investors?status=${k}`,
  }));

  const ready = deals.state === "ready";
  const shared = perWeek(ready ? buildPairs(deals.rows).map((p) => p.date) : [], WEEKS, today);
  const replies = work && perWeek(work.flatMap((w) => Array<string>(w.replies).fill(w.day)), WEEKS, today);
  const met = perWeek((meetings ?? []).map((m) => m.scheduled_at && istToday(Date.parse(m.scheduled_at))), WEEKS, today);
  const x = shared.map((w) => w.label);
  const titles = shared.map((w) => `Week of ${fullDay(w.from)}`);
  const lines = [
    ...(ready ? [{ name: "Deals shared", color: COL[0], v: shared.map((w) => w.count) }] : []),
    ...(replies ? [{ name: "Replies", color: COL[2], v: replies.map((w) => w.count) }] : []),
  ];
  const missing = [!ready && "Deals shared", !replies && "Replies"].filter(Boolean).join(" and ");

  const startupTab = (
    <>
      <div className="g eq">
        <ChartCard
          className="c6"
          title="Startups by status"
          sub="Click a status to list them"
          empty={emptyOf(startups)}
          chart={<Donut rows={status} center={[(startups ?? []).length.toLocaleString("en-IN"), "startups"]} h={200} />}
          figures={{ head: ["Status", "Startups"], rows: status.map((s) => [s.label, s.value]) }}
        />
        <ChartCard
          className="c6"
          title="Startups by bucket"
          sub="Click a bucket to list them"
          empty={emptyOf(startups)}
          spec={{
            type: "bars",
            h: 260,
            x: bucket,
            hrefs: bucket.map((b) => `/admin/startups?bucket=${b}`),
            series: [{ name: "Startups", color: BUCKET_COLOR.A, v: bucket.map((b) => buckets[b]) }],
          }}
          figures={{ head: ["Bucket", "Startups"], rows: bucket.map((b) => [b, buckets[b]]) }}
        />
      </div>
      <ChartCard
        title="Sector and stage"
        sub="How many startups sit where, by main sector"
        empty={figures === null ? FAILED : shape.cols.length ? null : NONE}
        chart={<Matrix rows={shape.rows} cols={shape.cols} cells={shape.cells} />}
      />
    </>
  );

  const investorTab = (
    <div className="g eq">
      <ChartCard
        className="c6"
        title="Investors by type"
        sub="Click a type to list them"
        empty={emptyOf(investors)}
        chart={<HBars rows={types} />}
        figures={{ head: ["Type", "Investors"], rows: types.map((t) => [t.label, t.value]) }}
      />
      <ChartCard
        className="c6"
        title="Investors by status"
        sub="Click a status to list them"
        empty={emptyOf(investors)}
        chart={<Donut rows={investorStatus} center={[(investors ?? []).length.toLocaleString("en-IN"), "investors"]} h={200} />}
        figures={{ head: ["Status", "Investors"], rows: investorStatus.map((s) => [s.label, s.value]) }}
      />
    </div>
  );

  const matchTab = (
    <ChartCard
      title="Matches by state"
      sub="Startup ↔ investor match pipeline"
      empty={emptyOf(matchStates)}
      spec={{
        type: "bars",
        h: 300,
        x: matchStates.map((m) => words(m.state)),
        series: [{ name: "Matches", color: COL[0], v: matchStates.map((m) => m.count) }],
      }}
      figures={{ head: ["State", "Matches"], rows: matchStates.map((m) => [words(m.state), m.count]) }}
    />
  );

  const timeTab = (
    <div className="g eq">
      <ChartCard
        className="c7"
        title="Deals shared and replies per week"
        sub={`Last ${WEEKS} weeks, this one included`}
        empty={lines.length ? null : FAILED}
        spec={{ type: "area", h: 280, x, titles, series: lines, label: "Deals shared and replies per week" }}
        figures={{ head: ["Week of", ...lines.map((l) => l.name)], rows: x.map((w, i) => [w, ...lines.map((l) => l.v[i])]) }}
        after={
          <>
            <Legend items={lines.map((l) => ({ label: l.name, color: l.color }))} />
            {lines.length && missing ? <p className="sub">{missing} couldn&apos;t be loaded. Reload to try again.</p> : null}
          </>
        }
      />
      <ChartCard
        className="c5 max-[1180px]:!col-span-12"
        title="Meetings per week"
        sub={`Last ${WEEKS} weeks, this one included`}
        empty={meetings === null ? FAILED : null}
        spec={{ type: "bars", h: 280, x, titles, series: [{ name: "Meetings", color: COL[2], v: met.map((w) => w.count) }] }}
        figures={{ head: ["Week of", "Meetings"], rows: met.map((w) => [w.label, w.count]) }}
      />
    </div>
  );

  return (
    <>
      <PageHead title="Reports" sub="Startups, investors and matches as they stand, and how the numbers move over time." />
      <Tabs
        label="Reports"
        items={[
          { key: "startups", label: "Startups", content: startupTab },
          { key: "investors", label: "Investors", content: investorTab },
          { key: "matches", label: "Matches", content: matchTab },
          { key: "time", label: "Over time", content: timeTab },
        ]}
      />
      <Note>
        All figures are live aggregates from Supabase. Time-series (registrations
        over time, verification turnaround) will be added once the corresponding
        timestamp coverage is confirmed across tables.
      </Note>
    </>
  );
}
