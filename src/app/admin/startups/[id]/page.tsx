import { FileText, Pencil, TrendingUp } from "lucide-react";
import { notFound } from "next/navigation";
import { ChartCard, Donut } from "@/client/components/admin/charts/chart";
import { Legend, Ring, Spark } from "@/client/components/admin/charts/marks";
import { MisFiles } from "@/client/components/admin/mis-files";
import { ProfileAnswers } from "@/client/components/admin/profile-answers";
import { Empty, Kv, Note, PageHead, Panel, StatTile } from "@/client/components/admin/ui/kit";
import { Table, TBody, TD, TH, THead, TR } from "@/client/components/admin/ui/table";
import { Tabs } from "@/client/components/admin/ui/tabs";
import { Badge, StatusBadge } from "@/client/components/ui/badge";
import { fyLabel, latestMrr, monthLabel, monthlySeries, yearRows } from "@/app/(founder)/financials/_components/financials-model";
import { requireAdmin } from "@/server/auth/session";
import { getFounderAccounts, getProfileForReview, getStartupDeck, getStartupDetail } from "@/server/data/admin";
import { getFinancials } from "@/server/data/financials";
import { toFounderMeetings, withPastMeetingsHeld } from "@/server/data/meetings";
import { listMisFiles } from "@/server/data/mis";
import { getStartupDeals } from "@/server/data/pipeline";
import { COL } from "@/shared/lib/chart-colors";
import { allocationDisplay, askDisplay, fundingDisplay, toRupees } from "@/shared/lib/currency";
import { categorizedPairs, firmMatches, MATCH_STATUS_LABEL, matchStatusCounts, type MatchStatus } from "@/shared/lib/deal-sharing";
import { DEAL_STATUS_LABEL, dealShareCounts, sharesFromPairs } from "@/shared/lib/deal-shares";
import { profileProgress } from "@/shared/lib/profile-fields";
import { formatDate, formatDateTime, formatLakh } from "@/shared/lib/utils";
import { PROFILE_STATUS_META } from "../../profiles/status";
import { DealSharesPanel } from "./_components/deal-shares-panel";
import { DEAL_COLOR, DEAL_ORDER } from "./_components/deal-status";
import { MatchesPanel } from "./_components/matches-panel";
import { MeetingsTabs } from "./_components/meetings-tabs";

/** ₹ lakh to rupees, for the graphs. */
const rupees = (lakh: number | null) => (lakh === null ? null : lakh * 1e5);
const PROJECTED = "#9ac8e7"; // the revenue blue as a faint bar shows it

export const dynamic = "force-dynamic";

export default async function StartupDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireAdmin();
  const { id } = await params;
  const startupId = Number(id);
  if (!Number.isInteger(startupId)) notFound();

  const [{ startup, meetings, funding, docs }, mis, { profile }, fin, accounts, deck] = await Promise.all([
    getStartupDetail(startupId),
    listMisFiles(startupId),
    getProfileForReview(startupId),
    getFinancials(startupId),
    getFounderAccounts(startupId),
    getStartupDeck(startupId),
  ]);
  if (!startup) notFound();
  // Only real investor meetings count: internal, rehearsal and cancelled ones are dropped,
  // and a meeting still on the calendar counts as held once its time has passed.
  const nowMs = Date.now();
  const investorMeetings = withPastMeetingsHeld(toFounderMeetings(meetings, startup.name, new Map()), nowMs);
  const at = (m: { scheduled_at: string | null }) => (m.scheduled_at ? Date.parse(m.scheduled_at) : NaN);
  const upcomingMeetings = investorMeetings.filter((m) => at(m) >= nowMs).sort((a, b) => at(a) - at(b));
  const pastMeetings = investorMeetings.filter((m) => !(at(m) >= nowMs)).sort((a, b) => (at(b) || 0) - (at(a) || 0));
  // Deals shared, from the PIPELINE tab: the same rows and rules as the founder's dashboard
  // and the admin Deal sharing page, so all three agree.
  const deals = await getStartupDeals(startup.name);
  const pairs = categorizedPairs(
    deals.rows,
    investorMeetings.map((m) => ({ startup_name: startup.name, investor_name: [m.notes, m.investor_name].filter(Boolean).join(" "), scheduled_at: m.scheduled_at })),
  );
  const shares = sharesFromPairs(pairs, investorMeetings, nowMs);
  // Every investor firm matched in PIPELINE, shared or not, with where it stands.
  const firmList = firmMatches(deals.rows, pairs);
  const firmCounts = matchStatusCounts(firmList);
  const firmSummary = (["shared", "queued", "hold", "paused", "check", "other", "dropped"] as MatchStatus[])
    .filter((k) => firmCounts[k] > 0)
    .map((k) => `${firmCounts[k]} ${MATCH_STATUS_LABEL[k].toLowerCase()}`)
    .join(" · ");
  const dealsFailed = deals.state !== "ready";
  const shareCounts = dealShareCounts(shares);
  const monthPoints = fin.ready ? monthlySeries(fin.months) : [];
  const yearPoints = fin.ready ? yearRows(fin.years, null) : [];
  const mrr = fin.ready ? latestMrr(fin.months) : null;
  const profileStatus = profile?.status ?? null;
  const progress = profileProgress(startup, profile?.answers ?? null);

  const home = `/admin/startups/${startup.id}`;
  const review = `/admin/profiles/${startup.id}`;
  const statusBadge = profileStatus ? <Badge tone={PROFILE_STATUS_META[profileStatus].tone}>{PROFILE_STATUS_META[profileStatus].label}</Badge> : null;
  const profileLine = profile
    ? `${progress.done} of ${progress.total} details complete · last updated ${formatDateTime(profile.updated_at)}`
    : "The founder hasn't started their profile yet. What is on record is shown below.";
  const dealsLine = dealsFailed
    ? "Couldn't load the PIPELINE deals right now. Reload to try again."
    : `Shared with ${shareCounts.shared} investor${shareCounts.shared === 1 ? "" : "s"} · ${shareCounts.replied} replied · ${shareCounts.positive} interested or meeting · ${shareCounts.passed} passed · ${shareCounts.meetings} with a meeting`;

  const facts: [string, React.ReactNode][] = [
    ["Login ID", String(startup.id)],
    [
      "Sign-in emails on file",
      accounts.emails.length
        ? accounts.emails.map((e, i) => (
            <span key={i} className="block">
              {e}
              {i < accounts.emails.length - 1 ? ", " : ""}
            </span>
          ))
        : "—",
    ],
    ...(accounts.logins.length
      ? accounts.logins.flatMap((l): [string, React.ReactNode][] => [
          ["Last sign-in", l.lastSignInAt ? formatDateTime(l.lastSignInAt) : "Never signed in"],
          [
            "Password",
            !l.active ? (
              <Badge key="p" tone="red">Login deactivated</Badge>
            ) : l.mustReset ? (
              <Badge key="p" tone="amber">Still on the one-time password</Badge>
            ) : (
              <Badge key="p" tone="green">Changed by the founder</Badge>
            ),
          ],
        ])
      : [["Founder login", "None yet"] as [string, React.ReactNode]]),
  ];

  const overview = (
    <>
      <div className="g eq">
        <Panel
          className="c7"
          id="founder-profile"
          title="Founder profile"
          sub={profileLine}
          right={
            profileStatus ? (
              <a href={review} className="btn s">
                Open review
                {statusBadge}
              </a>
            ) : null
          }
        >
          <div className="flex flex-wrap items-start gap-5">
            <Ring pct={progress.pct} text={`${progress.done}/${progress.total}`} size={84} />
            {/* Not Kv: a startup with two logins repeats a label. */}
            <dl className="kv" style={{ flex: "1 1 220px", gridTemplateColumns: "repeat(auto-fill,minmax(min(210px,100%),1fr))" }}>
              {facts.map(([k, v], i) => (
                <div key={i}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </Panel>
        <ChartCard
          className="c5 max-[1180px]:!col-span-12"
          title="Deals shared with investors"
          sub={dealsFailed ? undefined : `Shared with ${shareCounts.shared} investor${shareCounts.shared === 1 ? "" : "s"} · ${shareCounts.replied} replied`}
          chart={
            <Donut
              rows={DEAL_ORDER.map((k) => ({
                label: DEAL_STATUS_LABEL[k],
                value: shares.filter((d) => d.status === k).length,
                color: DEAL_COLOR[k],
                href: `${home}?tab=deals&reply=${k}`,
              }))}
              center={[String(shares.length), "deals shared"]}
              h={170}
            />
          }
          empty={dealsFailed ? dealsLine : shares.length ? null : "This deal hasn't been shared with any investor yet"}
        />
      </div>
      <div className="g eq">
        <Panel className="c4" title="Company">
          <Kv
            items={[
              ["Owner / contact", startup.owner_name],
              ["Stage", startup.stage],
              ["Rule tier", startup.rule_tier],
              ["Score", startup.score?.toString()],
              ["Mandate signed", formatDate(startup.mandate_signed_on)],
              ["Mandate closed", formatDate(startup.mandate_closed_on)],
            ]}
          />
        </Panel>
        <Panel className="c5" title="Financials">
          <Kv
            items={[
              ["Ask", askDisplay(startup)],
              ["Allocation left", allocationDisplay(startup)],
              ["Revenue", formatLakh(startup.revenue_inr_l)],
              ["Burn", formatLakh(startup.burn_inr_l)],
              ["Runway", startup.runway_months ? `${startup.runway_months} mo` : null],
            ]}
          />
          {startup.revenue_note ? (
            <p className="sub" style={{ marginTop: 12 }}>
              {toRupees(startup.revenue_note)}
            </p>
          ) : null}
        </Panel>
        <Panel className="c3 max-[1180px]:!col-span-12" title="Notes">
          {startup.notes ? <p className="whitespace-pre-wrap break-words">{toRupees(startup.notes)}</p> : <p className="sub">No notes recorded.</p>}
        </Panel>
      </div>
    </>
  );

  const profileTab = (
    <section data-profile-answers>
      {profile ? null : <Note>{profileLine}</Note>}
      <ProfileAnswers startup={startup} answers={profile?.answers ?? null} />
    </section>
  );

  const matchesTab = (
    <Panel
      title="Investor matches"
      sub={
        dealsFailed
          ? "Couldn't read PIPELINE just now. Reload in a minute."
          : `${firmList.length} firm${firmList.length === 1 ? "" : "s"} matched in PIPELINE${firmSummary ? ` · ${firmSummary}` : ""}`
      }
    >
      {dealsFailed ? null : firmList.length === 0 ? <Empty title="No matches in PIPELINE yet" /> : <MatchesPanel firms={firmList} />}
    </Panel>
  );

  const meetingsTab = (
    <section id="meetings">
      <Panel
        title="Meetings"
        sub={`${investorMeetings.length} investor meeting${investorMeetings.length === 1 ? "" : "s"} · internal, rehearsal and cancelled ones are left out`}
      >
        <MeetingsTabs upcoming={upcomingMeetings} past={pastMeetings} />
      </Panel>
    </section>
  );

  const months = fin.ready ? [...fin.months].sort((a, b) => a.month.localeCompare(b.month)) : [];
  const monthTile = (label: string, key: "mrr_inr_l" | "revenue_inr_l" | "expenses_inr_l", color: string) => {
    const known = months.filter((m) => m[key] !== null);
    const last = known.at(-1);
    return (
      <StatTile
        label={label}
        value={<span className="whitespace-nowrap">{last ? formatLakh(last[key]) : "—"}</span>}
        detail={last ? monthLabel(last.month) : "Not in the upload"}
        extra={
          <span className="max-[1180px]:hidden">
            <Spark values={known.slice(-12).map((m) => Number(m[key]))} color={color} />
          </span>
        }
      />
    );
  };
  const drawn = monthPoints.length >= 2 || yearPoints.length >= 2;
  const figuresTab = (
    <section id="founder-graphs">
      <Panel
        title="Founder's financial graphs"
        sub={
          monthPoints.length || yearPoints.length
            ? `From the figures the founder uploaded${mrr ? ` · latest MRR ${formatLakh(mrr.value)} (${monthLabel(mrr.month)})` : ""}`
            : "The founder hasn't uploaded their figures yet."
        }
      >
        {monthPoints.length || yearPoints.length ? null : <Empty title="No graphs yet" message="The graphs draw themselves once the founder uploads the template." />}
      </Panel>
      {months.length ? (
        <div className="tiles">
          {monthTile("Latest MRR", "mrr_inr_l", COL[2])}
          {monthTile("Latest monthly revenue", "revenue_inr_l", COL[0])}
          {monthTile("Latest monthly expenses", "expenses_inr_l", COL[1])}
        </div>
      ) : null}
      {drawn ? (
        <div className="g eq">
          <ChartCard
            className="c8"
            title="Monthly revenue vs expenses"
            sub={monthPoints.length >= 2 ? `${monthPoints[0].label} to ${monthPoints[monthPoints.length - 1].label}` : undefined}
            spec={{
              type: "area",
              h: 280,
              fmt: "inr",
              x: monthPoints.map((m) => m.label.replace(" 20", " ")),
              titles: monthPoints.map((m) => m.label),
              series: [
                { name: "Revenue", color: COL[0], v: monthPoints.map((m) => rupees(m.revenue)) },
                { name: "Expenses", color: COL[1], v: monthPoints.map((m) => rupees(m.expenses)) },
              ],
            }}
            figures={{ head: ["Month", "Revenue", "Expenses"], rows: monthPoints.map((m) => [m.label, formatLakh(m.revenue), formatLakh(m.expenses)]) }}
            after={
              monthPoints.length >= 2 ? (
                <Legend
                  items={[
                    { label: "Revenue", color: COL[0] },
                    { label: "Expenses", color: COL[1] },
                  ]}
                />
              ) : null
            }
            empty={monthPoints.length >= 2 ? null : "Needs at least two months of figures."}
          />
          <ChartCard
            className="c4 max-[1180px]:!col-span-12"
            title="Revenue by year"
            sub={yearPoints.length >= 2 && yearPoints.some((y) => y.kind === "projected") ? "The lighter bars are projected." : undefined}
            spec={{
              type: "bars",
              h: 280,
              fmt: "inr",
              group: true,
              x: yearPoints.map((y) => y.label.replace("FY 20", "")),
              titles: yearPoints.map((y) => `${y.label}${y.kind === "projected" ? " (projected)" : ""}`),
              series: [{ name: "Revenue", color: COL[0], v: yearPoints.map((y) => y.revenue * 1e5), ghost: yearPoints.map((y) => y.kind === "projected") }],
            }}
            figures={{ head: ["Year", "Revenue"], rows: yearPoints.map((y) => [`${y.label}${y.kind === "projected" ? " (projected)" : ""}`, formatLakh(y.revenue)]) }}
            after={
              yearPoints.length >= 2 ? (
                <Legend
                  items={[
                    { label: "Actual", color: COL[0] },
                    { label: "Projected", color: PROJECTED },
                  ].filter((l) => yearPoints.some((y) => (y.kind === "projected") === (l.label === "Projected")))}
                />
              ) : null
            }
            empty={yearPoints.length >= 2 ? null : "Needs at least two years of figures."}
          />
        </div>
      ) : null}
    </section>
  );

  const deckLink = deck?.deck_link && /^https?:\/\//i.test(deck.deck_link) ? deck.deck_link : null;
  const docsTab = (
    <div className="g">
      <div className="c5 max-[1180px]:!col-span-12">
        <Panel title="Funding rounds">
          {funding.length === 0 ? (
            <p className="sub">No funding rounds recorded.</p>
          ) : (
            <ul>
              {funding.map((f: any) => (
                <li key={f.id} className="li">
                  <span className="dot green">
                    <TrendingUp className="ic" aria-hidden />
                  </span>
                  <div>
                    <b>{f.round_name ?? f.instrument ?? "Round"}</b>
                    <small>
                      {fundingDisplay(f)} · {formatDate(f.closed_on)}
                    </small>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Pitch deck" sub="Link investors receive" data-deck>
          {deckLink ? (
            <a href={deckLink} target="_blank" rel="noopener noreferrer" style={{ overflowWrap: "anywhere" }}>
              {deckLink}
            </a>
          ) : (
            <p className="sub">No deck link in the sheet</p>
          )}
        </Panel>
        <Panel title="MIS from the founder">
          <MisFiles files={mis.files} ready={mis.ready} />
        </Panel>
      </div>
      <div className="c7">
        <Panel title="Documents requested from the founder">
          {docs.length === 0 ? (
            <p className="sub">No documents requested yet.</p>
          ) : (
            <ul data-docs>
              {docs.map((d: any) => (
                <li key={d.id} className="li">
                  <span className="dot">
                    <FileText className="ic" aria-hidden />
                  </span>
                  <div>
                    <b>{d.doc_type ?? "Document"}</b>
                    {d.classification ? <small>{d.classification}</small> : null}
                    {d.chaser_count ? (
                      <small>
                        {d.chaser_count} reminder{d.chaser_count === 1 ? "" : "s"}
                      </small>
                    ) : null}
                  </div>
                  {d.received_at ? (
                    <Badge tone="green">Received {formatDate(d.received_at)}</Badge>
                  ) : d.requested_at ? (
                    <Badge tone="amber">Requested {formatDate(d.requested_at)}</Badge>
                  ) : (
                    <Badge tone="gray">Not requested</Badge>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Figures from the founder's template" sub={fin.ready && fin.months.length > 6 ? `Showing the latest 6 of ${fin.months.length} months.` : undefined}>
          {!fin.ready ? (
            <p className="sub">Not switched on yet (MIGRATIONS/startup-financials.sql).</p>
          ) : fin.months.length + fin.years.length === 0 ? (
            <p className="sub">No figures uploaded yet.</p>
          ) : (
            <>
              {fin.months.length ? (
                <Table>
                  <THead>
                    <tr>
                      <TH>Month</TH>
                      <TH className="nu">Revenue</TH>
                      <TH className="nu">MRR</TH>
                      <TH className="nu">Expenses</TH>
                    </tr>
                  </THead>
                  <TBody>
                    {fin.months
                      .slice(-6)
                      .reverse()
                      .map((m) => (
                        <TR key={m.month}>
                          <TD className="nw1">{monthLabel(m.month)}</TD>
                          <TD className="nu whitespace-nowrap">{formatLakh(m.revenue_inr_l)}</TD>
                          <TD className="nu whitespace-nowrap">{formatLakh(m.mrr_inr_l)}</TD>
                          <TD className="nu whitespace-nowrap">{formatLakh(m.expenses_inr_l)}</TD>
                        </TR>
                      ))}
                  </TBody>
                </Table>
              ) : null}
              {fin.years.length ? (
                <>
                  <h3>By year</h3>
                  <Kv items={fin.years.map((y) => [`${fyLabel(y.fy_start)}${y.kind === "projected" ? " (projected)" : ""}`, formatLakh(y.revenue_inr_l)])} />
                </>
              ) : null}
            </>
          )}
        </Panel>
      </div>
    </div>
  );

  return (
    <>
      <PageHead
        back={{ href: "/admin/startups", label: "Back to startups" }}
        title={startup.name ?? `#${startup.id}`}
        sub={`${startup.sector ?? "—"}${startup.subsector ? ` · ${startup.subsector}` : ""} · ${startup.stage ?? "—"}`}
        actions={
          <div className="row">
            {profileStatus ? (
              <a href={review} className="btn s">
                Founder profile
                {statusBadge}
              </a>
            ) : null}
            <StatusBadge value={startup.bucket} kind="bucket" />
            <StatusBadge value={startup.status} kind="startup" />
            <a href={`/admin/startups/${startup.id}/founder-details`} className="btn s" data-founder-details-link>
              <Pencil className="ic" aria-hidden />
              Edit founder details
            </a>
            <a href={`/admin/crm/startups?view=all&open=${startup.id}`} className="btn s">
              <Pencil className="ic" aria-hidden />
              Edit in the CRM
            </a>
          </div>
        }
      />
      <Tabs
        label="Startup"
        items={[
          { key: "overview", label: "Overview", content: overview },
          { key: "profile", label: "Founder profile", count: progress.done, content: profileTab },
          {
            key: "deals",
            label: "Deals shared",
            count: dealsFailed ? undefined : shares.length,
            content: (
              <section id="deal-shares">
                <DealSharesPanel shares={shares} failed={dealsFailed} subtitle={dealsLine} />
              </section>
            ),
          },
          { key: "matches", label: "Investor matches", count: dealsFailed ? undefined : firmList.length, content: matchesTab },
          { key: "meetings", label: "Meetings", count: investorMeetings.length, content: meetingsTab },
          { key: "figures", label: "Financial graphs", content: figuresTab },
          { key: "docs", label: "Funding & documents", count: docs.length, content: docsTab },
        ]}
      />
      <p className="sub" style={{ marginTop: 16 }}>
        This view is read-only in Phase 1. Write actions (verification decisions, internal notes, information requests) are a flagged follow-up — they
        require either writes to existing columns or new additive tables, both pending your approval so no existing data is changed.
      </p>
    </>
  );
}
