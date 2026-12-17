import { Card, CardHeader, CardBody } from "@/client/components/admin/ui/card";
import { Table, THead, TH, TBody, TR, TD, EmptyState } from "@/client/components/admin/ui/table";
import { Badge } from "@/client/components/ui/badge";
import { Tile, ist, type Tone } from "@/client/components/admin/crm/ui";
import { requireAdmin } from "@/server/auth/session";
import { getCrmOverview } from "@/server/data/admin";
import { eventLabel, eventSummary } from "@/shared/lib/deal-timeline";

export const dynamic = "force-dynamic";

const EVENT_TONE: Record<string, Tone> = {
  shared: "blue",
  followup_sent: "gray",
  reply: "violet",
  interested: "green",
  meeting_booked: "green",
  passed: "red",
  bounced: "red",
};

/** CRM Overview: today, this week and the latest activity, all from the shared database functions. */
export default async function CrmOverviewPage() {
  await requireAdmin();
  const o = await getCrmOverview();
  const t = o.todayTotals;
  const w = o.week;
  const bars: [string, number, string][] = [
    ["First emails", w.first_emails, "bg-sky-500"],
    ["Follow-ups", w.followups, "bg-sky-300"],
    ["Replies", w.replies, "bg-violet-500"],
    ["Meetings booked", w.meetings_booked, "bg-emerald-500"],
    ["Passes", w.passes, "bg-red-400"],
  ];
  const max = Math.max(1, ...bars.map((b) => b[1]));

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile testId="shared-today" label="Deals shared today" value={t.first_emails} detail={`${t.followups.toLocaleString("en-IN")} follow-up${t.followups === 1 ? "" : "s"} sent today`} />
        <Tile testId="replies-week" label="Replies, last 7 days" value={w.replies} detail={`${w.passes.toLocaleString("en-IN")} passed`} />
        <Tile testId="meetings-week" label="Meetings booked, last 7 days" value={w.meetings_booked} detail={`${w.meetings_held.toLocaleString("en-IN")} held`} />
        <Tile testId="active-deals" label="Active deals" value={o.active} detail={`${o.overdue.toLocaleString("en-IN")} with the next action overdue`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader title="Last 7 days" subtitle="Emails sent and what came back, from the shared daily report" />
          <CardBody className="space-y-2" >
            <div data-week>
              {bars.map(([label, n, color]) => (
                <div key={label} className="flex items-center gap-3 py-1 text-sm">
                  <span className="w-32 text-navy-600">{label}</span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-navy-50">
                    <div className={`h-full rounded-full ${color}`} style={{ width: `${(n / max) * 100}%` }} />
                  </div>
                  <span className="w-12 text-right font-semibold tabular-nums text-navy-800">{n.toLocaleString("en-IN")}</span>
                </div>
              ))}
            </div>
          </CardBody>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader title="Recent activity" subtitle="Latest events on any deal" />
          <CardBody className="p-0">
            {o.activity.length === 0 ? (
              <div className="p-5">
                <EmptyState title="Nothing recorded yet" />
              </div>
            ) : (
              <ul className="divide-y divide-navy-50" data-activity>
                {o.activity.map((a) => {
                  const summary = eventSummary(a.kind, a.payload);
                  return (
                    <li key={a.id} className="flex items-start gap-2 px-5 py-2.5 text-sm">
                      <Badge tone={EVENT_TONE[a.kind] ?? "gray"}>{eventLabel(a.kind)}</Badge>
                      <div className="min-w-0 flex-1">
                        {a.deal_code ? (
                          <a href={`/admin/crm/deals?view=all&open=${a.deal_code}`} className="font-medium text-navy-800 hover:underline">
                            {a.startup_name} × {a.investor_name}
                          </a>
                        ) : (
                          <span className="text-navy-500">Deal not found</span>
                        )}
                        {summary ? <span className="text-navy-500"> · {summary}</span> : null}
                        <div className="text-xs text-navy-400">{ist(a.at)}</div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>

      <Card>
        <CardHeader title="Today by owner" subtitle="IST day so far" />
        <CardBody className="p-0">
          {o.today.length === 0 ? (
            <div className="p-5">
              <EmptyState title="Nothing sent or received today yet" />
            </div>
          ) : (
            <Table>
              <THead>
                <tr>
                  <TH>Owner</TH>
                  <TH className="text-right">First emails</TH>
                  <TH className="text-right">Follow-ups</TH>
                  <TH className="text-right">Replies</TH>
                  <TH className="text-right">Passes</TH>
                  <TH className="text-right">Meetings booked</TH>
                </tr>
              </THead>
              <TBody>
                {o.today.map((r) => (
                  <TR key={r.owner_id ?? r.owner_name}>
                    <TD className="font-medium text-navy-800">{r.owner_name}</TD>
                    <TD className="text-right tabular-nums">{r.first_emails}</TD>
                    <TD className="text-right tabular-nums">{r.followups}</TD>
                    <TD className="text-right tabular-nums">{r.replies}</TD>
                    <TD className="text-right tabular-nums">{r.passes}</TD>
                    <TD className="text-right tabular-nums">{r.meetings_booked}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
