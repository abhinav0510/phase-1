import { Note, PageHead, Panel, StatTile } from "@/client/components/admin/ui/kit";
import { Tabs } from "@/client/components/admin/ui/tabs";
import { requireAdmin } from "@/server/auth/session";
import { getDealSharingData } from "@/server/data/admin";
import { categorizedPairs, istToday, nz, periodPairs, resolvePeriod, totalsFor } from "@/shared/lib/deal-sharing";
import { formatDateTime } from "@/shared/lib/utils";
import { SharingGraphs } from "./_components/graphs";
import { PeriodPicker } from "./_components/period-picker";
import { SharesTable, type ShareRow } from "./_components/shares-table";

export const dynamic = "force-dynamic";

/** A sync runs every 15 minutes; past this the figures may be behind the sheet. */
const STALE_MINUTES = 45;

const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : "—");

export default async function DealSharingPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; date?: string; month?: string }>;
}) {
  await requireAdmin();
  const params = await searchParams;
  const now = Date.now();
  const period = resolvePeriod(params, now);
  const today = istToday(now);
  const data = await getDealSharingData();

  const header = (
    <>
      <PageHead
        title="Deal sharing"
        sub="Deals shared with investors and how they responded, counted from the Pilot sheet's PIPELINE tab the same way as the daily deal report."
        back={{ href: "/admin", label: "Back to dashboard" }}
      />
      <PeriodPicker kind={period.kind} day={period.kind === "day" ? period.from : ""} month={period.kind === "pickmonth" ? period.from.slice(0, 7) : ""} today={today} />
    </>
  );

  if (data.state !== "ready") {
    const why = {
      not_created: "The PIPELINE mirror isn't set up yet. Apply MIGRATIONS/010-pipeline-mirror.sql in Supabase, then switch on the SYNC-PIPELINE workflow in n8n.",
      never_synced: data.lastRun?.error
        ? `The PIPELINE mirror hasn't synced successfully yet. Last attempt failed: ${data.lastRun.error}`
        : "The PIPELINE mirror hasn't synced yet. Switch on the SYNC-PIPELINE workflow in n8n; it runs every 15 minutes.",
      read_failed: "Couldn't read the PIPELINE mirror right now. Reload to try again.",
    }[data.state];
    return (
      <>
        {header}
        <Note tone={data.state === "read_failed" ? "bad" : "warn"} role="status" data-sync-state={data.state}>
          {why}
        </Note>
      </>
    );
  }

  const pairs = categorizedPairs(data.rows, data.meetings);
  const t = totalsFor(pairs, data.rows, period);
  const list = periodPairs(pairs, period);
  const rows: ShareRow[] = list.map((p) => ({
    key: p.key,
    date: p.date,
    startup: p.startup,
    startupId: data.startupIds[nz(p.startup)] ?? null,
    investor: p.investor,
    owner: p.owner,
    category: p.category,
    response: p.response,
    status: p.status,
    rows: p.rows,
    dealIds: p.dealIds,
  }));
  const synced = data.lastOk!;
  const ageMin = Math.round((now - Date.parse(synced.finishedAt)) / 60000);
  const lastFailed = data.lastRun && !data.lastRun.ok && data.lastRun.startedAt > synced.startedAt;

  const late = ageMin > STALE_MINUTES;
  const syncText = (
    <>
      Synced from the PIPELINE tab {formatDateTime(synced.finishedAt)} ({synced.rowsRead.toLocaleString("en-IN")} sheet rows).
      {late ? ` That was ${ageMin} minutes ago, so the newest shares may be missing.` : ""}
      {lastFailed ? ` The latest sync failed: ${data.lastRun!.error ?? "unknown error"}.` : ""}
    </>
  );
  const oneDay = period.kind === "today" || period.kind === "day";

  return (
    <>
      {header}
      {late || lastFailed ? (
        <Note tone="warn" role="status" data-sync-status="">
          {syncText}
        </Note>
      ) : (
        <p className="sub" role="status" data-sync-status="">
          {syncText}
        </p>
      )}

      <section aria-label={`Totals for ${period.label}`} data-totals style={{ margin: "12px 0 16px" }}>
        <h2 style={{ fontSize: 17, fontWeight: 650, marginBottom: 10 }}>{period.label}</h2>
        <div className="tiles min-[681px]:!grid-cols-4">
          <StatTile
            data-tile="shares"
            label="Deals shared"
            value={t.shares}
            detail={t.rowShares !== t.shares ? `${t.rowShares} sheet rows (some shared again)` : `${t.startups} startups · ${t.investors} investors`}
          />
          <StatTile data-tile="responses" label="Responses" value={t.responses} detail={`${pct(t.responses, t.shares)} of deals shared`} />
          <StatTile data-tile="interested" label="Interested / meeting" value={t.interested + t.meetings} detail={`${t.interested} interested · ${t.meetings} meeting`} />
          <StatTile data-tile="passed" label="Passed" value={t.passed} detail={`${t.noReply} no reply yet`} />
        </div>
      </section>

      <Tabs
        label="Deal sharing"
        items={[
          {
            key: "deals",
            label: "Deals",
            count: rows.length,
            content: (
              <Panel
                title={oneDay ? `Deals shared on ${period.label.replace(/^Today, /, "")}` : "Deals shared"}
                sub="One row per startup and investor firm, with the investor's response from the sheet"
              >
                <SharesTable rows={rows} showDate={period.from !== period.to} />
              </Panel>
            ),
          },
          { key: "graphs", label: "Graphs", content: <SharingGraphs pairs={pairs} list={list} period={period} today={today} /> },
        ]}
      />
    </>
  );
}
