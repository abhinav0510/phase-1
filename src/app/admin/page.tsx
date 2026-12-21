import { Building2, CalendarClock, ChevronRight, ClipboardCheck, FileText, Handshake, KeyRound, Mail, TrendingUp, Users } from "lucide-react";
import Link from "next/link";
import { dealFlow, fullDay, growth, perWeek, sectorStage, tally, weekdaysBack, words } from "@/client/components/admin/charts/build";
import { ChartCard, Donut } from "@/client/components/admin/charts/chart";
import { HBars, Matrix, Spark, Strip } from "@/client/components/admin/charts/marks";
import { Empty, PageHead, Panel, StatTile } from "@/client/components/admin/ui/kit";
import { Table, TBody, TD, TH, THead, TR } from "@/client/components/admin/ui/table";
import { Tabs } from "@/client/components/admin/ui/tabs";
import { StatusBadge } from "@/client/components/ui/badge";
import { requireAdmin } from "@/server/auth/session";
import {
  countProfilesAwaitingReview,
  getAdminKpis,
  getBucketDistribution,
  getDailyWork,
  getDealSharingData,
  getInvestorShapes,
  getMeetingTimes,
  getRecentStartups,
  getStartupFigures,
  getStartupShapes,
  getStartupStatusDistribution,
  getUpcomingMeetings,
} from "@/server/data/admin";
import { BUCKET_COLOR, colorOf, INVESTOR_STATUS_COLOR, STARTUP_STATUS_COLOR } from "@/shared/lib/chart-colors";
import { categorizedPairs, istToday, resolvePeriod, totalsFor } from "@/shared/lib/deal-sharing";
import { formatDate, formatDateTime } from "@/shared/lib/utils";
import { ShareHero } from "./_components/share-hero";

export const dynamic = "force-dynamic";

const DAYS = 90;

export default async function AdminDashboard() {
  await requireAdmin();
  const [kpis, statusDist, bucketDist, recent, upcoming, profilesWaiting, dealData, work, startups, investors, meetings, figures] = await Promise.all([
    getAdminKpis(),
    getStartupStatusDistribution(),
    getBucketDistribution(),
    getRecentStartups(6),
    getUpcomingMeetings(6),
    countProfilesAwaitingReview(),
    getDealSharingData(),
    getDailyWork(DAYS),
    getStartupShapes(),
    getInvestorShapes(),
    getMeetingTimes(),
    getStartupFigures(),
  ]);
  const now = Date.now();
  const today = istToday(now);
  const ready = dealData.state === "ready";
  const pairs = ready ? categorizedPairs(dealData.rows, dealData.meetings) : [];
  // Every deal sent, reshares and digest deals included (PIPELINE rows with deal_shared = Yes).
  // The Deal sharing page and the daily report count pairs instead: a startup counted once per
  // investor firm, on the day it first reached that firm.
  const totals = (period?: string) => totalsFor(pairs, dealData.rows, resolvePeriod({ period }, now));
  const day = ready ? totals() : null;
  const deals = day ? { today: day.rowShares, firstTime: day.shares, week: totals("week").rowShares, month: totals("month").rowShares } : null;

  const sent = dealData.rows.filter((r) => r.deal_shared?.trim() === "Yes" && /^\d{4}-\d\d-\d\d/.test(r.date_shared?.trim() ?? ""));
  const perDay = tally(sent, (r) => r.date_shared!.trim().slice(0, 10));
  // Sharing runs on weekdays; a weekend day is drawn only when something was shared on it.
  const weekdays = weekdaysBack(DAYS, today, (d) => !!perDay[d]);
  const replies = work && Object.fromEntries(work.map((w) => [w.day, w.replies]));
  const age = (day: string) => Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000);

  const status = statusDist
    .map((s) => ({ label: words(s.status), value: s.count, color: colorOf(STARTUP_STATUS_COLOR, s.status), href: `/admin/startups?status=${s.status}` }))
    .sort((a, b) => b.value - a.value);
  const bucket = bucketDist.map((b) => ({ label: b.bucket, value: b.count, color: colorOf(BUCKET_COLOR, b.bucket), href: `/admin/startups?bucket=${b.bucket}` }));
  const investorStatus = Object.entries(tally(investors ?? [], (i) => i.status ?? "unknown"))
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => ({ label: words(k), value: v, color: colorOf(INVESTOR_STATUS_COLOR, k) }));
  const recentPairs = pairs.filter((p) => p.date.slice(0, 10) > weekdays[0]);
  const flow = dealFlow(recentPairs);
  const shape = sectorStage(figures ?? []);

  const attention = [
    { label: "Silent startups", value: kpis.startupsSilent, hint: "No recent activity", href: "/admin/startups?status=silent", icon: TrendingUp, tone: "amber" },
    { label: "Docs pending", value: kpis.docsPending, hint: "Requested, not received", href: "/admin/documents", icon: FileText, tone: "" },
    { label: "Profiles to review", value: profilesWaiting, hint: "Submitted by founders", href: "/admin/profiles", icon: ClipboardCheck, tone: "violet" },
    { label: "Upcoming meetings", value: kpis.meetingsUpcoming, hint: "Scheduled & not held", href: "/admin/meetings?scope=upcoming", icon: CalendarClock, tone: "green" },
  ];
  const statusSub = (
    <>
      Current pipeline distribution · <Link href="/admin/reports">All reports</Link>
    </>
  );

  const overview = (
    <>
      <div className="g eq">
        <ShareHero
          days={weekdays.map((day) => ({ day, age: age(day) }))}
          shared={weekdays.map((d) => perDay[d] ?? 0)}
          replies={replies ? weekdays.map((d) => replies[d] ?? 0) : null}
        >
          <a className="hero" href="/admin/deal-sharing" data-deals-today aria-label="Deals sent today: open deal sharing">
            <span className="n">{deals ? deals.today : "—"}</span>
            <dl>
              <div>
                <dt>Deals sent today</dt>
                <dd>
                  {deals
                    ? `${deals.firstTime} to new investors, ${deals.today - deals.firstTime} sent again · ${deals.week} this week · ${deals.month} this month`
                    : "PIPELINE sync not set up"}
                </dd>
              </div>
            </dl>
          </a>
        </ShareHero>
        <div className="c4">
          <div className="tiles two">
            <StatTile
              label="Live startups"
              value={kpis.startupsLive}
              detail={`Total: ${kpis.startupsTotal}`}
              icon={<Building2 className="ic" aria-hidden />}
              href="/admin/startups"
              mini={<Spark values={growth((startups ?? []).map((s) => s.created_at), 9, today).map((g) => g.count)} color="#3c8f2d" w={160} h={52} label="Startups on the platform, last 9 months" />}
            />
            <StatTile
              label="Investors"
              value={kpis.investorsTotal}
              detail={`${kpis.investorsActive} active`}
              icon={<Users className="ic" aria-hidden />}
              href="/admin/investors"
              mini={<Strip rows={investorStatus} legend={false} />}
            />
            <StatTile
              label="Matches"
              value={kpis.matchesTotal}
              detail={`${kpis.matchesQueued} queued`}
              icon={<Handshake className="ic" aria-hidden />}
              href="/admin/matches"
              mini={<Spark values={perWeek(pairs.map((p) => p.date), 9, today).map((w) => w.count)} w={160} h={52} label="Deals shared per week, last 9 weeks" />}
            />
            <StatTile
              label="Meetings"
              value={kpis.meetingsTotal}
              detail={`${kpis.meetingsUpcoming} upcoming`}
              icon={<CalendarClock className="ic" aria-hidden />}
              href="/admin/meetings"
              mini={<Spark values={perWeek((meetings ?? []).map((m) => m.scheduled_at), 9, today).map((w) => w.count)} color="#7a5bd6" w={160} h={52} label="Meetings per week, last 9 weeks" />}
            />
          </div>
        </div>
      </div>

      <div className="g eq">
        <Panel className="c4" title="Keep founders moving this week" sub="Operations desk">
          <p>
            {profilesWaiting ? `${profilesWaiting} profile${profilesWaiting === 1 ? "" : "s"} waiting for review.` : "No profiles waiting for review."}{" "}
            {kpis.matchesQueued ? `${kpis.matchesQueued.toLocaleString("en-IN")} matches queued to send.` : ""}
          </p>
          <div className="row" style={{ marginTop: 14 }}>
            <Link className="btn p" href="/admin/profiles">
              <ClipboardCheck className="ic" aria-hidden />
              Review profiles
            </Link>
            <Link className="btn" href="/admin/notifications">
              <Mail className="ic" aria-hidden />
              Email startups
            </Link>
            <Link className="btn" href="/admin/users">
              <KeyRound className="ic" aria-hidden />
              Users &amp; access
            </Link>
          </div>
        </Panel>
        <Panel className="c4" title="Needs attention" sub="Where the desk should look next">
          {attention.map((a) => (
            <a key={a.label} className="li" href={a.href}>
              <span className={`dot ${a.tone}`}>
                <a.icon className="ic" aria-hidden />
              </span>
              <div>
                <b>{a.label}</b>
                <small>{a.hint}</small>
              </div>
              <span className="big">{a.value}</span>
              <ChevronRight className="ic" aria-hidden />
            </a>
          ))}
        </Panel>
        <Panel className="c4" title="Startups by status" sub={statusSub}>
          <Strip rows={status} />
          <h3>Startups by bucket</h3>
          <p className="sub" style={{ marginBottom: 6 }}>
            Priority tiers
          </p>
          <Strip rows={bucket} />
        </Panel>
      </div>
    </>
  );

  const pipeline = (
    <>
      <div className="g eq">
        <ChartCard
          className="c8"
          title="What happened to every shared deal"
          sub={`Last ${DAYS} days. Wider band = more deals.`}
          spec={flow.spec}
          figures={flow.figures}
          empty={!ready ? "Deal sharing has not been read yet." : recentPairs.length ? null : "No deals shared in this time."}
        />
        <ChartCard
          className="c4"
          title="Startups by status"
          sub={statusSub}
          chart={<Donut rows={status} center={[kpis.startupsTotal.toLocaleString("en-IN"), "startups"]} h={170} />}
          figures={{ head: ["Status", "Startups"], rows: status.map((s) => [s.label, s.value]) }}
        />
      </div>
      <div className="g eq">
        <Panel className="c4" title="Startups by bucket" sub="Priority tiers">
          <HBars rows={bucket} />
        </Panel>
        <Panel className="c8" title="Sector and stage" sub="How many startups sit where, by main sector">
          {shape.cols.length ? <Matrix {...shape} /> : <Empty title="No startups yet" />}
        </Panel>
      </div>
    </>
  );

  const latest = (
    <div className="g">
      <Panel className="c6" title="Recently added startups" right={<Link href="/admin/startups">View all</Link>}>
        {recent.length === 0 ? (
          <Empty title="No startups yet" />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Name</TH>
                <TH>Sector</TH>
                <TH>Status</TH>
                <TH>Added</TH>
              </tr>
            </THead>
            <TBody>
              {recent.map((s) => (
                <TR key={s.id}>
                  <TD>
                    <a className="nm" href={`/admin/startups/${s.id}`}>
                      {s.name ?? `#${s.id}`}
                    </a>
                  </TD>
                  <TD>{s.sector ?? "—"}</TD>
                  <TD>
                    <StatusBadge value={s.status} kind="startup" />
                  </TD>
                  <TD className="nw1">{formatDate(s.created_at)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Panel>
      <Panel className="c6" title="Upcoming meetings" right={<Link href="/admin/meetings">View all</Link>}>
        {upcoming.length === 0 ? (
          <Empty title="No upcoming meetings" />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Startup</TH>
                <TH>Investor</TH>
                <TH>When</TH>
              </tr>
            </THead>
            <TBody>
              {upcoming.map((m) => (
                <TR key={m.id}>
                  <TD>
                    <span className="nm">{m.startup_name ?? "—"}</span>
                  </TD>
                  <TD>{m.investor_name ?? "—"}</TD>
                  <TD className="nw1">{formatDateTime(m.scheduled_at)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Panel>
    </div>
  );

  return (
    <>
      <PageHead title="Dashboard" sub={`${fullDay(today)}. The desk at a glance.`} />
      <Tabs
        label="Dashboard"
        items={[
          { key: "overview", label: "Overview", content: overview },
          { key: "pipeline", label: "Pipeline", content: pipeline },
          { key: "latest", label: "Latest", count: recent.length + upcoming.length, content: latest },
        ]}
      />
    </>
  );
}
