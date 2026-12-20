import { ChartCard } from "@/client/components/admin/charts/chart";
import { Legend } from "@/client/components/admin/charts/marks";
import { Empty, Note, PageHead, Panel } from "@/client/components/admin/ui/kit";
import { LiveTable } from "@/client/components/admin/ui/live-table";
import { Tabs } from "@/client/components/admin/ui/tabs";
import { Badge } from "@/client/components/ui/badge";
import { requireAdmin } from "@/server/auth/session";
import { getFounderNumbersCheck, type FounderNumbersRow } from "@/server/data/admin";
import { COL } from "@/shared/lib/chart-colors";

export const dynamic = "force-dynamic";

const TOP = 12;
const LEGEND = [
  { label: "Sheet", color: COL[1] },
  { label: "Database", color: COL[0] },
];

/**
 * Team-only check before founders' dashboards switch to the database numbers: each startup's
 * "Investors outreached" and "Replied" counted from the sheet (what founders see today) and from
 * the v1 database. Nothing here changes what founders see.
 */
export default async function FounderNumbersPage() {
  await requireAdmin();
  const { source, rows } = await getFounderNumbersCheck();
  const differ = rows.filter((r) => gap(r) !== 0);
  const top = rows.slice(0, TOP); // the list comes biggest first

  return (
    <>
      <PageHead
        title="Founder dashboard numbers"
        back={{ href: "/admin/settings", label: "Back to settings" }}
        badges={
          <span>
            Founders now see numbers from:{" "}
            <Badge tone={source === "database" ? "violet" : "blue"}>{source === "database" ? "the database" : "the sheet"}</Badge>
          </span>
        }
      />
      <Note>
        The database only refreshes when a catch-up reload runs, so it falls behind the sheet between reloads. Keep
        founders on the sheet until it refreshes on its own.
      </Note>
      {top.length ? (
        <ChartCard
          title="Investors outreached, sheet and database"
          sub={rows.length > TOP ? `The ${TOP} startups with the most outreach` : "Every startup with outreach"}
          spec={{
            type: "bars",
            group: true,
            h: 250,
            x: top.map((r) => clip(r.name)),
            titles: top.map((r) => `${r.name}${r.sheet ? "" : " (not in the sheet)"}${r.database ? "" : " (not in the database)"}`),
            series: [
              { name: "Sheet", color: COL[1], v: top.map((r) => r.sheet?.outreached ?? 0) },
              { name: "Database", color: COL[0], v: top.map((r) => r.database?.outreached ?? 0) },
            ],
          }}
          figures={{
            head: ["Startup", "Sheet", "Database"],
            rows: top.map((r) => [r.name, r.sheet?.outreached ?? "—", r.database?.outreached ?? "—"]),
          }}
          after={<Legend items={LEGEND} />}
        />
      ) : null}
      <p className="sub" style={{ margin: "14px 0" }}>
        {rows.length} startups · {differ.length} with a different count. Small gaps are expected: the database leaves out
        out-of-office replies and bounces, and counts each investor once.
      </p>
      <Tabs
        label="Startups"
        items={[
          { key: "all", label: "All startups", count: rows.length, content: <Comparison rows={rows} /> },
          { key: "different", label: "Different", count: differ.length, content: <Comparison rows={differ} none={rows.length ? "No differences" : undefined} /> },
        ]}
      />
    </>
  );
}

function Comparison({ rows, none }: { rows: FounderNumbersRow[]; none?: string }) {
  if (rows.length === 0) {
    return (
      <Panel>
        {none ? (
          <Empty title={none} message="The sheet and the database agree for every startup." />
        ) : (
          <Empty title="Nothing to compare yet" message="No startup has outreach in the sheet or the database." />
        )}
      </Panel>
    );
  }
  return (
    <Panel>
      <LiveTable
        per={25}
        columns={[
          { label: "Startup", sort: true, className: "min-w-[130px]" },
          { label: "Outreached · sheet", sort: true, num: true },
          { label: "Outreached · database", sort: true, num: true },
          { label: "Replied · sheet", sort: true, num: true },
          { label: "Replied · database", sort: true, num: true },
        ]}
        rows={rows.map((r) => {
          const { sheet: a, database: b } = r;
          return {
            key: String(r.startupId),
            sort: [r.name, a?.outreached ?? null, b?.outreached ?? null, a?.replied ?? null, b?.replied ?? null],
            cells: [
              <a key="n" className="nm" href={`/admin/startups/${r.startupId}`}>
                {r.name}
              </a>,
              a?.outreached ?? "—",
              <Against key="o" value={b?.outreached} other={a?.outreached} />,
              a?.replied ?? "—",
              <Against key="r" value={b?.replied} other={a?.replied} />,
            ],
          };
        })}
      />
    </Panel>
  );
}

/** The database figure, in yellow when the sheet says something else. */
function Against({ value, other }: { value?: number; other?: number }) {
  const text = value ?? "—";
  return value === other ? <>{text}</> : <Badge tone="amber">{text}</Badge>;
}

const clip = (name: string) => (name.length > 10 ? `${name.slice(0, 9).trim()}…` : name);

function gap(r: FounderNumbersRow): number {
  if (!r.sheet || !r.database) return 1;
  return Math.abs(r.sheet.outreached - r.database.outreached) + Math.abs(r.sheet.replied - r.database.replied);
}
