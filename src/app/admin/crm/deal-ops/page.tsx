import { HBars, Strip } from "@/client/components/admin/charts/marks";
import { tally } from "@/client/components/admin/charts/build";
import { SheetTag, withParams, type Tone } from "@/client/components/admin/crm/ui";
import { Empty, Panel } from "@/client/components/admin/ui/kit";
import { Table, THead, TH, TBody, TR, TD } from "@/client/components/admin/ui/table";
import { Badge } from "@/client/components/ui/badge";
import { requireAdmin } from "@/server/auth/session";
import { getCrmDocRequests } from "@/server/data/admin";
import { COL, colorOf } from "@/shared/lib/chart-colors";
import { formatDate } from "@/shared/lib/utils";

export const dynamic = "force-dynamic";

const PATH = "/admin/crm/deal-ops";
/** The most requests one read returns (src/server/data/v1/crm.ts). */
const LIMIT = 300;
const TOP = 8;
const STATUS_TONE: Record<string, Tone> = { open: "gray", chasing: "amber", overdue: "red", sent: "green", received: "green", done: "green" };
const STATUS_COLOR: Record<string, string> = { open: "#98a6bb", chasing: COL[1], overdue: COL[4], sent: "#5ba3d6", received: "#6dc958", done: COL[2] };
const ORDER = Object.keys(STATUS_COLOR);

const statusOf = (r: { status: string | null }) => (r.status ?? "open").toLowerCase();

/** CRM Deal Ops (sheet: DEAL_OPS): documents investors asked for that the team is chasing. Read-only. */
export default async function CrmDealOpsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireAdmin();
  const [{ rows, names }, sp] = await Promise.all([getCrmDocRequests(), searchParams]);
  const byStatus = tally(rows, statusOf);
  const picked = sp.status && byStatus[sp.status] ? sp.status : null;
  const shown = picked ? rows.filter((r) => statusOf(r) === picked) : rows;
  const rank = (s: string) => (ORDER.indexOf(s) < 0 ? 99 : ORDER.indexOf(s));
  const items = Object.entries(tally(rows, (r) => r.item ?? r.kind)).sort((a, b) => b[1] - a[1]);
  const latest = rows.length >= LIMIT ? `The latest ${LIMIT} requests. ` : "";

  return (
    <>
      <h2 className="sr-only">Deal Ops</h2>
      {rows.length ? (
        <div className="g eq" style={{ marginBottom: 16 }}>
          <Panel className="c7" title="Requests by status" sub={`${latest}Click a status to filter`}>
            <Strip
              rows={Object.entries(byStatus)
                .sort((a, b) => rank(a[0]) - rank(b[0]))
                .map(([s, n]) => ({ label: s, value: n, color: colorOf(STATUS_COLOR, s), href: withParams(PATH, {}, { status: s === picked ? undefined : s }) }))}
            />
          </Panel>
          <Panel className="c5" title="What investors ask for" sub={items.length > TOP ? `The ${TOP} most asked of ${items.length}` : undefined}>
            <HBars rows={items.slice(0, TOP).map(([label, value]) => ({ label, value }))} />
          </Panel>
        </div>
      ) : null}
      <Panel title="Document requests" sub="What investors asked for and the team is chasing from the startup" right={<SheetTag>DEAL_OPS</SheetTag>}>
        {picked ? (
          <p className="row" style={{ marginBottom: 10 }}>
            Showing {shown.length} with the status <Badge tone={STATUS_TONE[picked] ?? "gray"}>{picked}</Badge>
            <a href={withParams(PATH, {}, {})}>Show all {rows.length}</a>
          </p>
        ) : null}
        {rows.length === 0 ? (
          <Empty
            title="Deal Ops isn't in the database yet"
            message="DEAL_OPS is not part of the nightly copy yet. Keep using the sheet tab for now; requests show here once that tab is loaded."
          />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Startup</TH>
                <TH>Investor</TH>
                <TH>Item asked</TH>
                <TH>Asked on</TH>
                <TH className="nu">Chases</TH>
                <TH>Status</TH>
              </tr>
            </THead>
            <TBody>
              {shown.map((r) => (
                <TR key={r.id}>
                  <TD>
                    <span className="nm">{r.startup_id ? (names.startups.get(r.startup_id) ?? "—") : "—"}</span>
                  </TD>
                  <TD>{r.investor_id ? (names.investors.get(r.investor_id) ?? "—") : "—"}</TD>
                  <TD>{r.item ?? r.kind ?? "—"}</TD>
                  <TD className="nw1">{formatDate(r.asked_on)}</TD>
                  <TD className="nu">{r.chases ?? 0}</TD>
                  <TD>
                    <Badge tone={STATUS_TONE[statusOf(r)] ?? "gray"}>{r.status ?? "open"}</Badge>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Panel>
    </>
  );
}
