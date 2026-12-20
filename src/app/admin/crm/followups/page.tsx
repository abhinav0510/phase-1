import { addDays, fullDay, shortDay } from "@/client/components/admin/charts/build";
import { ChartCard } from "@/client/components/admin/charts/chart";
import { Legend } from "@/client/components/admin/charts/marks";
import { LinkRow } from "@/client/components/admin/crm/row";
import { Chips, SheetTag, withParams } from "@/client/components/admin/crm/ui";
import { Empty, Panel } from "@/client/components/admin/ui/kit";
import { Table, THead, TH, TBody, TR, TD } from "@/client/components/admin/ui/table";
import { Tabs } from "@/client/components/admin/ui/tabs";
import { Badge } from "@/client/components/ui/badge";
import { requireAdmin } from "@/server/auth/session";
import { getCrmFollowups, getOpenDeals } from "@/server/data/admin";
import { istDays } from "@/server/data/v1/crm";
import { COL } from "@/shared/lib/chart-colors";
import { stepLabel } from "@/shared/lib/deal-timeline";
import { formatDate } from "@/shared/lib/utils";

export const dynamic = "force-dynamic";

const PATH = "/admin/crm/followups";
const LIMIT = 200;
const AHEAD = 14;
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
  const [data, open] = await Promise.all([getCrmFollowups({ until, ownerId, limit: LIMIT }), getOpenDeals(ownerId)]);
  const href = (changes: Record<string, string | undefined>) => withParams(PATH, sp, changes);
  const deal = (code: string) => `/admin/crm/deals?view=all&open=${code}`;
  const pair = (startup: string, investor: string, code: string) => (
    <a href={deal(code)} className="nm">
      {startup} × {investor}
    </a>
  );

  // The work ahead, on one day each. An action that only names the email waiting to go out is that email.
  const today = istAhead(0);
  const actions = (open ?? []).filter((d) => d.next_due && !(d.next_message_step && d.next_action === stepLabel(d.next_message_step))).map((d) => d.next_due!.slice(0, 10));
  const emails = (open ?? []).filter((d) => d.next_message_on).map((d) => d.next_message_on!.slice(0, 10));
  const all = [...actions, ...emails];
  const ahead = Array.from({ length: AHEAD }, (_, i) => addDays(today, i + 1)).filter((d) => ![0, 6].includes(new Date(`${d}T00:00:00Z`).getUTCDay()) || all.includes(d));
  const last = addDays(today, AHEAD);
  const columns: { x: string; title: string; has: (_day: string) => boolean }[] = [
    { x: "Overdue", title: "Overdue", has: (d) => d < today },
    { x: "Today", title: `Today, ${fullDay(today)}`, has: (d) => d === today },
    ...ahead.map((day) => ({ x: shortDay(day), title: fullDay(day), has: (d: string) => d === day })),
    { x: "Later", title: `After ${shortDay(last)}`, has: (d) => d > last },
  ];
  const count = (list: string[]) => columns.map((c) => list.filter(c.has).length);
  const a = count(actions);
  const e = count(emails);

  const dueTab = (
    <Panel
      title="Next actions due"
      sub={`Active deals whose next action is due by ${formatDate(until)}, overdue first · ${data.dueTotal.toLocaleString("en-IN")} in all${data.dueTotal > LIMIT ? `, first ${LIMIT} shown` : ""}`}
      right={<SheetTag>PIPELINE next action</SheetTag>}
    >
      {data.due.length === 0 ? (
        <Empty title="Nothing due" message="No active deal has a next action due in this window." />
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
              <LinkRow key={d.deal_id} href={deal(d.deal_code)}>
                <TD className="nw1">
                  <span className={d.days_overdue ? "late" : undefined}>
                    {formatDate(d.next_due)}
                    {d.days_overdue ? ` · ${d.days_overdue}d late` : ""}
                  </span>
                </TD>
                <TD>
                  <span className="clip" style={{ maxWidth: 320 }} title={d.next_action ?? undefined}>
                    {d.next_action ?? "—"}
                  </span>
                </TD>
                <TD>{pair(d.startup_name, d.investor_name, d.deal_code)}</TD>
                <TD>{d.owner_name ?? "—"}</TD>
                <TD>
                  <Badge tone={d.replied ? "violet" : "gray"}>{d.status}</Badge>
                </TD>
              </LinkRow>
            ))}
          </TBody>
        </Table>
      )}
    </Panel>
  );

  const emailTab = (
    <Panel
      title="Follow-up emails scheduled"
      sub={`Follow-ups the senders will send by ${formatDate(until)} · ${data.emailsTotal.toLocaleString("en-IN")} in all${data.emailsTotal > LIMIT ? `, first ${LIMIT} shown` : ""}`}
    >
      {data.emails.length === 0 ? (
        <Empty title="No follow-up emails scheduled in this window" />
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
              <LinkRow key={d.deal_id} href={deal(d.deal_code)}>
                <TD className="nw1">{formatDate(d.next_message_on)}</TD>
                <TD className="nw1">{d.next_message_step ? stepLabel(d.next_message_step) : "—"}</TD>
                <TD>{pair(d.startup_name, d.investor_name, d.deal_code)}</TD>
                <TD>{d.owner_name ?? "—"}</TD>
              </LinkRow>
            ))}
          </TBody>
        </Table>
      )}
    </Panel>
  );

  const diaryTab = (
    <Panel title="Follow-up diary" sub="Promises to chase, as the agents read them" right={<SheetTag>FOLLOWUP_DIARY</SheetTag>}>
      {data.diary.length === 0 ? (
        <Empty
          title="The diary isn't in the database yet"
          message="FOLLOWUP_DIARY is not part of the nightly copy yet. Keep using the sheet tab for now; it shows here once that tab is loaded."
        />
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
                <TD className="nw1">{formatDate(f.due_date)}</TD>
                <TD>{f.what_to_ask ?? f.kind ?? "—"}</TD>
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
    </Panel>
  );

  return (
    <>
      <h2 className="sr-only">Follow-ups</h2>
      <div className="row sp" style={{ marginBottom: 12 }}>
        <Chips current={days} options={WINDOWS.map(([k, l]) => ({ key: k, label: l, href: href({ days: k }) }))} />
        <form action={PATH} className="row">
          <input type="hidden" name="days" value={days} />
          <label className="row">
            Owner
            <select name="owner" defaultValue={sp.owner ?? ""}>
              <option value="">Everyone</option>
              {data.owners.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          <button className="btn p">Apply</button>
        </form>
      </div>
      <ChartCard
        style={{ marginBottom: 16 }}
        title="The work ahead"
        sub="Next actions and scheduled follow-up emails on active deals, by day"
        empty={!open ? "These figures couldn't be loaded. Reload the page to try again." : all.length ? null : "No active deal has anything scheduled."}
        spec={{
          type: "bars",
          h: 210,
          x: columns.map((c) => c.x),
          titles: columns.map((c) => c.title),
          series: [
            { name: "Next actions by hand", color: COL[1], v: a },
            { name: "Follow-up emails", color: COL[0], v: e },
          ],
        }}
        figures={{ head: ["Day", "Next actions by hand", "Follow-up emails"], rows: columns.map((c, i) => [c.title, a[i], e[i]]) }}
        after={
          all.length ? (
            <>
              <Legend items={[{ label: "Next actions by hand", color: COL[1] }, { label: "Follow-up emails", color: COL[0] }]} />
              <p className="sub" style={{ marginTop: 6 }}>An action that is only the next follow-up email counts once, as that email.</p>
            </>
          ) : null
        }
      />
      <Tabs
        label="Follow-ups"
        items={[
          { key: "actions", label: "Next actions due", count: data.dueTotal, content: dueTab },
          { key: "emails", label: "Follow-up emails", count: data.emailsTotal, content: emailTab },
          { key: "diary", label: "Follow-up diary", count: data.diary.length, content: diaryTab },
        ]}
      />
    </>
  );
}
