import { Card, CardHeader, CardBody } from "@/client/components/admin/ui/card";
import { Table, THead, TH, TBody, TR, TD, EmptyState } from "@/client/components/admin/ui/table";
import { Badge } from "@/client/components/ui/badge";
import { SheetTag, type Tone } from "@/client/components/admin/crm/ui";
import { requireAdmin } from "@/server/auth/session";
import { getCrmDocRequests } from "@/server/data/admin";
import { formatDate } from "@/shared/lib/utils";

export const dynamic = "force-dynamic";

const STATUS_TONE: Record<string, Tone> = { open: "gray", chasing: "amber", overdue: "red", sent: "green", received: "green", done: "green" };

/** CRM Deal Ops (sheet: DEAL_OPS): documents investors asked for that the team is chasing. Read-only. */
export default async function CrmDealOpsPage() {
  await requireAdmin();
  const { rows, names } = await getCrmDocRequests();
  return (
    <Card>
      <CardHeader
        title="Document requests"
        subtitle="What investors asked for and the team is chasing from the startup"
        action={<SheetTag>DEAL_OPS</SheetTag>}
      />
      <CardBody className="p-0">
        <h2 className="sr-only">Deal Ops</h2>
        {rows.length === 0 ? (
          <div className="p-5">
            <EmptyState
              title="Deal Ops isn't in the database yet"
              message="DEAL_OPS is not part of the nightly copy yet. Keep using the sheet tab for now; requests show here once that tab is loaded."
            />
          </div>
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Startup</TH>
                <TH>Investor</TH>
                <TH>Item asked</TH>
                <TH>Asked on</TH>
                <TH className="text-right">Chases</TH>
                <TH>Status</TH>
              </tr>
            </THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.id}>
                  <TD className="font-medium text-navy-800">{r.startup_id ? (names.startups.get(r.startup_id) ?? "—") : "—"}</TD>
                  <TD>{r.investor_id ? (names.investors.get(r.investor_id) ?? "—") : "—"}</TD>
                  <TD className="text-navy-700">{r.item ?? r.kind ?? "—"}</TD>
                  <TD className="text-navy-500">{formatDate(r.asked_on)}</TD>
                  <TD className="text-right tabular-nums">{r.chases ?? 0}</TD>
                  <TD>
                    <Badge tone={STATUS_TONE[(r.status ?? "open").toLowerCase()] ?? "gray"}>{r.status ?? "open"}</Badge>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </CardBody>
    </Card>
  );
}
