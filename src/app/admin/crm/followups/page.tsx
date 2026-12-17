import { Card, CardHeader, CardBody } from "@/client/components/admin/ui/card";
import { Table, THead, TH, TBody, TR, TD, EmptyState } from "@/client/components/admin/ui/table";
import { Badge } from "@/client/components/ui/badge";
import { Chips, SheetTag, withParams } from "@/client/components/admin/crm/ui";
import { requireAdmin } from "@/server/auth/session";
import { getCrmFollowups } from "@/server/data/admin";
import { istDays } from "@/server/data/v1/crm";
import { stepLabel } from "@/shared/lib/deal-timeline";
import { formatDate } from "@/shared/lib/utils";

export const dynamic = "force-dynamic";

const PATH = "/admin/crm/followups";
const LIMIT = 200;
const WINDOWS = [
  ["0", "Due today"],
  ["7", "Next 7 days"],
  ["30", "Next 30 days"],
] as const;

/** The IST date `days` from today, as YYYY-MM-DD. */
function istAhead(days: number): string {
  return istDays(1, new Date(Date.now() + days * 86_400_000))[0];
}

/**
 * CRM Follow-ups: what the desk owes, from the active deals' next actions and scheduled follow-up
 * emails, plus the FOLLOWUP_DIARY copy once that tab is loaded. Late items include anything overdue.
 */
export default async function CrmFollowupsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const days = WINDOWS.find(([k]) => k === sp.days)?.[0] ?? "7";
  const ownerId = sp.owner ? Number(sp.owner) || undefined : undefined;
  const until = istAhead(Number(days));
  const data = await getCrmFollowups({ until, ownerId, limit: LIMIT });
  const href = (changes: Record<string, string | undefined>) => withParams(PATH, sp, changes);
  const pair = (startup: string, investor: string, code: string) => (
    <a href={`/admin/crm/deals?view=all&open=${code}`} className="hover:underline">
      <span className="font-medium text-navy-800">{startup}</span> <span className="text-navy-400">×</span> {investor}
    </a>
  );

  return (
    <div className="space-y-4">
      <Card>
        <CardBody className="flex flex-wrap items-end gap-4">
          <h2 className="sr-only">Follow-ups</h2>
          <Chips current={days} options={WINDOWS.map(([k, l]) => ({ key: k, label: l, href: href({ days: k }) }))} />
          <form action={PATH} className="ml-auto flex items-end gap-2">
            <input type="hidden" name="days" value={days} />
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-navy-600">Owner</span>
              <select name="owner" defaultValue={sp.owner ?? ""} className="rounded-lg border border-navy-200 px-3 py-2 text-sm outline-none focus:border-navy-500">
                <option value="">Everyone</option>
                {data.owners.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
            <button className="rounded-lg bg-navy-900 px-4 py-2 text-sm font-medium text-white hover:bg-navy-800">Apply</button>
          </form>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Next actions due"
          subtitle={`Active deals whose next action is due by ${formatDate(until)}, overdue first · ${data.dueTotal.toLocaleString("en-IN")} in all${data.dueTotal > LIMIT ? `, first ${LIMIT} shown` : ""}`}
          action={<SheetTag>PIPELINE next action</SheetTag>}
        />
        <CardBody className="p-0">
          {data.due.length === 0 ? (
            <div className="p-5">
              <EmptyState title="Nothing due" message="No active deal has a next action due in this window." />
            </div>
          ) : (
            <Table>
              <THead>
                <tr>
                  <TH>Due</TH>
                  <TH>What to do</TH>
                  <TH>Deal</TH>
                  <TH>Owner</TH>
                  <TH>Status</TH>
                </tr>
              </THead>
              <TBody>
                {data.due.map((d) => (
                  <TR key={d.deal_id}>
                    <TD className="whitespace-nowrap">
                      <span className={d.days_overdue ? "font-medium text-red-600" : "text-navy-700"}>
                        {formatDate(d.next_due)}
                        {d.days_overdue ? ` · ${d.days_overdue}d late` : ""}
                      </span>
                    </TD>
                    <TD className="text-navy-700">
                      <span className="block max-w-[280px] truncate" title={d.next_action ?? undefined}>
                        {d.next_action ?? "—"}
                      </span>
                    </TD>
                    <TD>{pair(d.startup_name, d.investor_name, d.deal_code)}</TD>
                    <TD className="text-navy-500">{d.owner_name ?? "—"}</TD>
                    <TD>
                      <Badge tone={d.replied ? "violet" : "gray"}>{d.status}</Badge>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Follow-up emails scheduled"
          subtitle={`Follow-ups the senders will send by ${formatDate(until)} · ${data.emailsTotal.toLocaleString("en-IN")} in all${data.emailsTotal > LIMIT ? `, first ${LIMIT} shown` : ""}`}
        />
        <CardBody className="p-0">
          {data.emails.length === 0 ? (
            <div className="p-5">
              <EmptyState title="No follow-up emails scheduled in this window" />
            </div>
          ) : (
            <Table>
              <THead>
                <tr>
                  <TH>On</TH>
                  <TH>Email</TH>
                  <TH>Deal</TH>
                  <TH>Owner</TH>
                </tr>
              </THead>
              <TBody>
                {data.emails.map((d) => (
                  <TR key={d.deal_id}>
                    <TD className="whitespace-nowrap text-navy-700">{formatDate(d.next_message_on)}</TD>
                    <TD className="text-navy-700">{d.next_message_step ? stepLabel(d.next_message_step) : "—"}</TD>
                    <TD>{pair(d.startup_name, d.investor_name, d.deal_code)}</TD>
                    <TD className="text-navy-500">{d.owner_name ?? "—"}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Follow-up diary" subtitle="Promises to chase, as the agents read them" action={<SheetTag>FOLLOWUP_DIARY</SheetTag>} />
        <CardBody className="p-0">
          {data.diary.length === 0 ? (
            <div className="p-5">
              <EmptyState
                title="The diary isn't in the database yet"
                message="FOLLOWUP_DIARY is not part of the nightly copy yet. Keep using the sheet tab for now; it shows here once that tab is loaded."
              />
            </div>
          ) : (
            <Table>
              <THead>
                <tr>
                  <TH>Due</TH>
                  <TH>What to ask</TH>
                  <TH>Startup</TH>
                  <TH>Investor</TH>
                  <TH>Status</TH>
                </tr>
              </THead>
              <TBody>
                {data.diary.map((f) => (
                  <TR key={f.id}>
                    <TD className="whitespace-nowrap text-navy-700">{formatDate(f.due_date)}</TD>
                    <TD className="text-navy-700">{f.what_to_ask ?? f.kind ?? "—"}</TD>
                    <TD>{f.startup_id ? (data.names.startups.get(f.startup_id) ?? "—") : "—"}</TD>
                    <TD>{f.investor_id ? (data.names.investors.get(f.investor_id) ?? "—") : "—"}</TD>
                    <TD>
                      <Badge>{f.status ?? "open"}</Badge>
                    </TD>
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
