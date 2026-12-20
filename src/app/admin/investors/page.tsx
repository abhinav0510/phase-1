import { Search } from "lucide-react";
import Link from "next/link";
import { tally, words } from "@/client/components/admin/charts/build";
import { ChartCard } from "@/client/components/admin/charts/chart";
import { HBars, Matrix, Strip } from "@/client/components/admin/charts/marks";
import { PageHead, Panel } from "@/client/components/admin/ui/kit";
import { EmptyState, Table, TBody, TD, TH, THead, TR } from "@/client/components/admin/ui/table";
import { Tabs } from "@/client/components/admin/ui/tabs";
import { Badge, StatusBadge } from "@/client/components/ui/badge";
import { requireAdmin } from "@/server/auth/session";
import { getInvestorShapes, listInvestors } from "@/server/data/admin";
import { COL, colorOf, INVESTOR_STATUS_COLOR } from "@/shared/lib/chart-colors";
import { hasDollars, toRupees } from "@/shared/lib/currency";
import { ANY_SECTOR, expandSector, SECTOR_GROUPS, SECTORS, STAGES, toCode } from "@/shared/lib/sector-taxonomy";
import { formatDate } from "@/shared/lib/utils";

export const dynamic = "force-dynamic";

const STATUSES = ["active", "engaged", "pending", "paused", "passed_all", "do_not_contact"];
const TYPES = ["angel", "angel_network", "syndicate", "micro_vc", "seed_fund", "institutional_vc", "family_office", "other"];
/** ₹ crore amounts on the cheque graph. */
const SIZES = [0.25, 0.5, 1, 2, 3, 5, 8, 12];

const GROUP_OF = new Map(SECTORS.map((s) => [s.code, s.group]));
const sectorGroups = (sectors: string[] | null): string[] => {
  const codes = (sectors ?? []).flatMap(expandSector);
  if (codes.includes(ANY_SECTOR)) return [...SECTOR_GROUPS];
  return [...new Set(codes.map((c) => GROUP_OF.get(c)).filter((g): g is string => !!g))];
};
const stageCodes = (stages: string[] | null) => {
  const codes = new Set((stages ?? []).map(toCode));
  return STAGES.filter((s) => codes.has(s.code)).map((s) => s.code);
};

export default async function AdminInvestors({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  await requireAdmin();
  const sp = await searchParams;
  const page = Number(sp.page ?? "1") || 1;
  const pageSize = 25;
  const [{ rows, total }, shapes] = await Promise.all([
    listInvestors({
      search: sp.q,
      status: sp.status,
      type: sp.type,
      page,
      pageSize,
    }),
    getInvestorShapes(),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  // The same page with some filters changed. `tab` is left out: these links belong to the list.
  const link = (change: Record<string, string | undefined>) => {
    const u = new URLSearchParams();
    Object.entries({ ...sp, tab: undefined, ...change }).forEach(([k, v]) => v && u.set(k, v));
    const qs = u.toString();
    return qs ? `/admin/investors?${qs}` : "/admin/investors";
  };
  const mk = (p: number) => link({ page: String(p) });

  const investors = shapes ?? [];
  const rank = (s: string) => (STATUSES.indexOf(s) < 0 ? 99 : STATUSES.indexOf(s));
  const status = Object.entries(tally(investors, (i) => i.status ?? "unknown"))
    .sort((a, b) => rank(a[0]) - rank(b[0]))
    .map(([k, v]) => ({
      label: words(k),
      value: v,
      color: colorOf(INVESTOR_STATUS_COLOR, k),
      // Clicking the status that is already picked clears it.
      href: k === "unknown" ? undefined : link({ status: sp.status === k ? undefined : k, page: undefined }),
    }));

  const list = (
    <>
      {status.length ? (
        <Panel aria-label="Investors by status">
          <Strip rows={status} />
        </Panel>
      ) : null}
      <Panel>
        <form className="filters" action="/admin/investors" style={{ alignItems: "flex-end" }}>
          <label className="f" style={{ flex: "1 1 200px", maxWidth: 320 }}>
            Search
            <span className="q" style={{ display: "block", marginTop: 4, maxWidth: "none" }}>
              <Search className="ic" aria-hidden />
              <input name="q" defaultValue={sp.q ?? ""} placeholder="Investor name…" style={{ fontWeight: 400 }} />
            </span>
          </label>
          <Select name="status" label="Status" value={sp.status} options={STATUSES} />
          <Select name="type" label="Type" value={sp.type} options={TYPES} />
          <button className="btn p">Apply</button>
          <Link href="/admin/investors" className="btn">
            Reset
          </Link>
          <span className="n" style={{ lineHeight: "38px" }}>
            {total.toLocaleString("en-IN")} investors
          </span>
        </form>
        {rows.length === 0 ? (
          <EmptyState title="No investors match" />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Name</TH>
                <TH>Type</TH>
                <TH>Status</TH>
                <TH>Cheque (Cr)</TH>
                <TH>Geography</TH>
                <TH>Last contacted</TH>
              </tr>
            </THead>
            <TBody>
              {rows.map((inv) => (
                <TR key={inv.id}>
                  <TD>
                    <a className="nm" href={`/admin/crm/investors?open=${inv.id}`} title="Open in the CRM">
                      {inv.name ?? `#${inv.id}`}
                    </a>
                  </TD>
                  <TD>{inv.type ?? "—"}</TD>
                  <TD>
                    <StatusBadge value={inv.status} kind="investor" />
                  </TD>
                  <TD>
                    {hasDollars(inv.cheque_as_written)
                      ? toRupees(inv.cheque_as_written)
                      : inv.cheque_min_cr || inv.cheque_max_cr
                        ? `${inv.cheque_min_cr ?? "?"}–${inv.cheque_max_cr ?? "?"}`
                        : (inv.cheque_as_written ?? "—")}
                  </TD>
                  <TD>{inv.geography ?? "—"}</TD>
                  <TD className="nw1">
                    {formatDate(inv.last_contacted_on)}
                    {inv.do_not_contact ? (
                      <Badge tone="red" className="ml-2">
                        DNC
                      </Badge>
                    ) : null}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        <div className="pg">
          Page {page} of {totalPages}
          <PageLink href={mk(Math.max(1, page - 1))} disabled={page <= 1}>
            Previous
          </PageLink>
          <PageLink href={mk(Math.min(totalPages, page + 1))} disabled={page >= totalPages}>
            Next
          </PageLink>
        </div>
      </Panel>
    </>
  );

  const failed = shapes ? null : "Couldn't load the investors for this graph. Reload to try again.";
  const ranges = investors.flatMap((i) => (i.cheque_min_cr != null && i.cheque_max_cr != null ? [[Number(i.cheque_min_cr), Number(i.cheque_max_cr)]] : []));
  const covers = SIZES.map((x) => ranges.filter(([lo, hi]) => lo <= x && x <= hi).length);
  const sizes = SIZES.map((x) => `₹${x} Cr`);
  const types = Object.entries(tally(investors, (i) => i.type ?? "not set"))
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => ({ label: words(k), value: v, href: k === "not set" ? undefined : `/admin/investors?type=${encodeURIComponent(k)}` }));
  const wants = investors.map((i) => ({ groups: sectorGroups(i.sectors), stages: stageCodes(i.stage_pref) })).filter((w) => w.groups.length && w.stages.length);
  const stages = STAGES.filter((s) => wants.some((w) => w.stages.includes(s.code)));
  const cells = SECTOR_GROUPS.map((g) => stages.map((s) => wants.filter((w) => w.groups.includes(g) && w.stages.includes(s.code)).length));

  const graphs = (
    <>
      <div className="g eq">
        <ChartCard
          className="c7"
          title="Who can write which cheque"
          sub={`Investors whose range covers each amount. ${ranges.length} of ${investors.length} have a full range on record.`}
          spec={{ type: "bars", h: 270, x: sizes, series: [{ name: "Investors", color: COL[0], v: covers }] }}
          figures={{ head: ["Cheque", "Investors"], rows: sizes.map((s, i) => [s, covers[i]]) }}
          empty={failed ?? (ranges.length ? null : "No cheque ranges on record yet.")}
        />
        <ChartCard
          className="c5"
          title="Investors by type"
          sub="Click a type to list them"
          chart={<HBars rows={types} />}
          figures={{ head: ["Type", "Investors"], rows: types.map((t) => [t.label, t.value]) }}
          empty={failed ?? (types.length ? null : "No investors yet")}
        />
      </div>
      <div className="g">
        <ChartCard
          className="c12"
          title="What investors look for"
          sub={`Investors per sector group and stage. ${wants.length} of ${investors.length} have both on record; one open to any sector counts in every row.`}
          chart={<Matrix rows={[...SECTOR_GROUPS]} cols={stages.map((s) => s.label)} cells={cells} />}
          figures={{ head: ["", ...stages.map((s) => s.label)], rows: SECTOR_GROUPS.map((g, i) => [g, ...cells[i]]) }}
          empty={failed ?? (wants.length ? null : "No sectors and stages on record yet.")}
        />
      </div>
    </>
  );

  return (
    <>
      <PageHead title="Investors" sub="Every firm and angel in the network." />
      <Tabs
        label="Investors"
        items={[
          { key: "list", label: "List", count: shapes?.length, content: list },
          { key: "graphs", label: "Graphs", content: graphs },
        ]}
      />
    </>
  );
}

function Select({ name, label, value, options }: { name: string; label: string; value?: string; options: string[] }) {
  return (
    <label className="f">
      {label}
      <select name={name} defaultValue={value ?? ""}>
        <option value="">All</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o.replace(/_/g, " ")}
          </option>
        ))}
      </select>
    </label>
  );
}

function PageLink({ href, disabled, children }: { href: string; disabled?: boolean; children: React.ReactNode }) {
  return disabled ? (
    <span className="btn s off" aria-disabled="true">
      {children}
    </span>
  ) : (
    <a className="btn s" href={href}>
      {children}
    </a>
  );
}
