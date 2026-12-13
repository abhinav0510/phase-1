import { Card, CardHeader, CardBody } from "@/client/components/admin/ui/card";
import { Table, THead, TH, TBody, TR, TD, EmptyState } from "@/client/components/admin/ui/table";
import { Badge } from "@/client/components/ui/badge";
import { requireAdmin } from "@/server/auth/session";
import { getFounderNumbersCheck, type FounderNumbersRow } from "@/server/data/admin";

export const dynamic = "force-dynamic";

/**
 * Team-only check before founders' dashboards switch to the database numbers: each startup's
 * "Investors outreached" and "Replied" counted from the sheet (what founders see today) and from
 * the v1 database. Nothing here changes what founders see.
 */
export default async function FounderNumbersPage() {
  await requireAdmin();
  const { source, rows } = await getFounderNumbersCheck();
  const differ = rows.filter((r) => gap(r) !== 0);

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader title="Founder dashboard numbers" />
        <CardBody className="space-y-2 text-sm text-navy-600">
          <p>
            Founders now see numbers from:{" "}
            <Badge tone={source === "database" ? "violet" : "gray"}>{source === "database" ? "the database" : "the sheet"}</Badge>
          </p>
          <p>
            The database only refreshes when a catch-up reload runs, so it falls behind the sheet between reloads. Keep
            founders on the sheet until it refreshes on its own.
          </p>
          <p>
            {rows.length} startups · {differ.length} with a different count. Small gaps are expected: the database leaves out
            out-of-office replies and bounces, and counts each investor once.
          </p>
        </CardBody>
      </Card>
      <Card>
        <CardBody className="p-0">
          {rows.length === 0 ? (
            <EmptyState title="Nothing to compare yet" message="No startup has outreach in the sheet or the database." />
          ) : (
            <Table>
              <THead>
                <tr>
                  <TH>Startup</TH>
                  <TH className="text-right">Outreached · sheet</TH>
                  <TH className="text-right">Outreached · database</TH>
                  <TH className="text-right">Replied · sheet</TH>
                  <TH className="text-right">Replied · database</TH>
                </tr>
              </THead>
              <TBody>
                {rows.map((r) => (
                  <TR key={r.startupId} className={gap(r) !== 0 ? "bg-amber-50/60" : undefined}>
                    <TD>{r.name}</TD>
                    <TD className="text-right">{r.sheet?.outreached ?? "—"}</TD>
                    <TD className="text-right">{r.database?.outreached ?? "—"}</TD>
                    <TD className="text-right">{r.sheet?.replied ?? "—"}</TD>
                    <TD className="text-right">{r.database?.replied ?? "—"}</TD>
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

function gap(r: FounderNumbersRow): number {
  if (!r.sheet || !r.database) return 1;
  return Math.abs(r.sheet.outreached - r.database.outreached) + Math.abs(r.sheet.replied - r.database.replied);
}
