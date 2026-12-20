import { CalendarCheck, Handshake, Mail, Reply } from "lucide-react";
import { fullDay, perWeek, shortDay, weekdaysBack } from "@/client/components/admin/charts/build";
import { ChartCard } from "@/client/components/admin/charts/chart";
import { HBars, Legend, Spark } from "@/client/components/admin/charts/marks";
import { EVENT_TONE, Tile, ist } from "@/client/components/admin/crm/ui";
import { Empty, Panel } from "@/client/components/admin/ui/kit";
import { Table, TBody, TD, TH, THead, TR } from "@/client/components/admin/ui/table";
import { Tabs } from "@/client/components/admin/ui/tabs";
import { Badge } from "@/client/components/ui/badge";
import { requireAdmin } from "@/server/auth/session";
import { getCrmOverview, getDailyWork, getOpenDeals, getOwnerWeek } from "@/server/data/admin";
import { COL } from "@/shared/lib/chart-colors";
import { eventLabel, eventSummary } from "@/shared/lib/deal-timeline";
import { istToday } from "@/shared/lib/deal-sharing";

export const dynamic = "force-dynamic";

const WEEKS = 8;
const LIGHT = "#9cc7e8";
const NOT_READ = "These figures couldn't be loaded. Reload the page to try again.";

/** CRM Overview: today, this week and the latest activity, all from the shared database functions. */
export default async function CrmOverviewPage() {
  await requireAdmin();
  const [o, work, byOwner, open] = await Promise.all([getCrmOverview(), getDailyWork(WEEKS * 7), getOwnerWeek(), getOpenDeals()]);
  const t = o.todayTotals;
  const w = o.week;
  const today = istToday(Date.now());

  const day = new Map((work ?? []).map((d) => [d.day, d]));
  const days = weekdaysBack(28, today, (d) => day.has(d));
  const at = (k: "first" | "followups" | "replies" | "passes" | "booked") => days.map((d) => day.get(d)?.[k] ?? 0);
  const perDay = { x: days.map(shortDay), titles: days.map(fullDay) };
  const newestFirst = (cols: ("first" | "followups" | "replies" | "passes" | "booked")[]) => [...days].reverse().map((d) => [fullDay(d), ...cols.map((k) => day.get(d)?.[k] ?? 0)]);
  const replyWeeks = perWeek((work ?? []).flatMap((d) => Array<string>(d.replies).fill(d.day)), WEEKS, today).map((x) => x.count);

  const owners = [...new Set((open ?? []).map((d) => d.owner_name ?? "No owner"))].sort();
  const active = owners.map((name) => {
    const mine = (open ?? []).filter((d) => (d.owner_name ?? "No owner") === name);
    const late = mine.filter((d) => d.days_overdue).length;
    return { name, onTime: mine.length - late, late };
  });
  const first = (name: string) => (name === "No owner" ? name : name.split(" ")[0]);

  const todayTab = (
    <div className="g eq">
      <Panel className="c6" title="Today by owner" sub="IST day so far">
        {o.today.length === 0 ? (
          <Empty title="Nothing sent or received today yet" />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Owner</TH>
                <TH className="nu">First emails</TH>
                <TH className="nu">Follow-ups</TH>
                <TH className="nu">Replies</TH>
                <TH className="nu">Passes</TH>
                <TH className="nu">Meetings booked</TH>
              </tr>
            </THead>
            <TBody>
              {o.today.map((r) => (
                <TR key={r.owner_id ?? r.owner_name}>
                  <TD className="nw1">
                    <span className="nm">{r.owner_name}</span>
                  </TD>
                  <TD className="nu">{r.first_emails}</TD>
                  <TD className="nu">{r.followups}</TD>
                  <TD className="nu">{r.replies}</TD>
                  <TD className="nu">{r.passes}</TD>
                  <TD className="nu">{r.meetings_booked}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Panel>
      <ChartCard
        className="c6"
        title="Active deals by owner"
        sub="The orange part has its next action overdue"
        empty={!open ? NOT_READ : active.length ? null : "No active deals."}
        spec={{
          type: "bars",
          h: 236,
          x: active.map((a) => first(a.name)),
          titles: active.map((a) => a.name),
          series: [
            { name: "On time", color: COL[0], v: active.map((a) => a.onTime) },
            { name: "Overdue", color: COL[1], v: active.map((a) => a.late) },
          ],
        }}
        figures={{ head: ["Owner", "On time", "Overdue"], rows: active.map((a) => [a.name, a.onTime, a.late]) }}
        after={active.length ? <Legend items={[{ label: "On time", color: COL[0] }, { label: "Overdue", color: COL[1] }]} /> : null}
      />
    </div>
  );

  const weekTab = (
    <>
      <div className="g eq">
        <Panel className="c5" title="Last 7 days" sub="Emails sent and what came back, from the shared daily report">
          <div data-week>
            <HBars
              rows={[
                { label: "First emails", value: w.first_emails, color: COL[0] },
                { label: "Follow-ups", value: w.followups, color: LIGHT },
                { label: "Replies", value: w.replies, color: COL[3] },
                { label: "Meetings booked", value: w.meetings_booked, color: COL[2] },
                { label: "Passes", value: w.passes, color: COL[4] },
              ]}
            />
          </div>
        </Panel>
        <ChartCard
          className="c7"
          title="Emails sent per day"
          sub="Weekdays of the last 4 weeks"
          empty={work ? null : NOT_READ}
          spec={{
            type: "bars",
            h: 236,
            ...perDay,
            series: [
              { name: "First emails", color: COL[0], v: at("first") },
              { name: "Follow-ups", color: LIGHT, v: at("followups") },
            ],
          }}
          figures={{ head: ["Day", "First emails", "Follow-ups"], rows: newestFirst(["first", "followups"]) }}
          after={work ? <Legend items={[{ label: "First emails", color: COL[0] }, { label: "Follow-ups", color: LIGHT }]} /> : null}
        />
      </div>
      <div className="g eq">
        <ChartCard
          className="c6"
          title="What came back per day"
          sub="Weekdays of the last 4 weeks"
          empty={work ? null : NOT_READ}
          spec={{
            type: "bars",
            h: 220,
            ...perDay,
            series: [
              { name: "Replies", color: COL[3], v: at("replies") },
              { name: "Meetings booked", color: COL[2], v: at("booked") },
              { name: "Passes", color: COL[4], v: at("passes") },
            ],
          }}
          figures={{ head: ["Day", "Replies", "Meetings booked", "Passes"], rows: newestFirst(["replies", "booked", "passes"]) }}
          after={work ? <Back /> : null}
        />
        <ChartCard
          className="c6"
          title="Replies and meetings by owner"
          sub="Last 7 days"
          empty={!byOwner ? NOT_READ : byOwner.length ? null : "Nothing sent or received in the last 7 days."}
          spec={{
            type: "bars",
            group: true,
            h: 220,
            x: (byOwner ?? []).map((r) => first(r.owner)),
            titles: (byOwner ?? []).map((r) => r.owner),
            series: [
              { name: "Replies", color: COL[3], v: (byOwner ?? []).map((r) => r.replies) },
              { name: "Meetings booked", color: COL[2], v: (byOwner ?? []).map((r) => r.booked) },
              { name: "Passes", color: COL[4], v: (byOwner ?? []).map((r) => r.passes) },
            ],
          }}
          figures={{ head: ["Owner", "Replies", "Meetings booked", "Passes"], rows: (byOwner ?? []).map((r) => [r.owner, r.replies, r.booked, r.passes]) }}
          after={byOwner?.length ? <Back /> : null}
        />
      </div>
    </>
  );

  const feed = (
    <Panel title="Recent activity" sub="Latest events on any deal">
      {o.activity.length === 0 ? (
        <Empty title="Nothing recorded yet" />
      ) : (
        <ul data-activity>
          {o.activity.map((a) => {
            const summary = eventSummary(a.kind, a.payload);
            return (
              <li key={a.id} className="li">
                <div>
                  <span className="row">
                    <Badge tone={EVENT_TONE[a.kind] ?? "gray"}>{eventLabel(a.kind)}</Badge>
                    {a.deal_code ? (
                      <a className="nm" href={`/admin/crm/deals?view=all&open=${a.deal_code}`}>
                        {a.startup_name} × {a.investor_name}
                      </a>
                    ) : (
                      <span className="sub">Deal not found</span>
                    )}
                  </span>
                  {summary ? <small style={{ marginTop: 3 }}>{summary}</small> : null}
                </div>
                <small style={{ textAlign: "right" }}>{ist(a.at)}</small>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );

  return (
    <>
      <div className="tiles" style={{ marginBottom: 16 }}>
        <Tile testId="shared-today" icon={<Mail className="ic" aria-hidden />} label="Deals shared today" value={t.first_emails} detail={`${t.followups.toLocaleString("en-IN")} follow-up${t.followups === 1 ? "" : "s"} sent today`} />
        <Tile testId="replies-week" icon={<Reply className="ic" aria-hidden />} label="Replies, last 7 days" value={w.replies} detail={`${w.passes.toLocaleString("en-IN")} passed`} extra={work ? <Spark values={replyWeeks} color={COL[3]} w={80} /> : null} />
        <Tile testId="meetings-week" icon={<CalendarCheck className="ic" aria-hidden />} label="Meetings booked, last 7 days" value={w.meetings_booked} detail={`${w.meetings_held.toLocaleString("en-IN")} held`} />
        <Tile testId="active-deals" icon={<Handshake className="ic" aria-hidden />} label="Active deals" value={o.active} detail={`${o.overdue.toLocaleString("en-IN")} with the next action overdue`} href="/admin/crm/deals" />
      </div>
      <Tabs
        label="CRM overview"
        items={[
          { key: "today", label: "Today", content: todayTab },
          { key: "week", label: "Last 7 days", content: weekTab },
          { key: "activity", label: "Recent activity", content: feed },
        ]}
      />
    </>
  );
}

function Back() {
  return <Legend items={[{ label: "Replies", color: COL[3] }, { label: "Meetings booked", color: COL[2] }, { label: "Passes", color: COL[4] }]} />;
}
