import { Search } from "lucide-react";
import Link from "next/link";
import { grid, words } from "@/client/components/admin/charts/build";
import { ChartCard } from "@/client/components/admin/charts/chart";
import { Legend, Matrix, Strip } from "@/client/components/admin/charts/marks";
import { PageHead, Panel } from "@/client/components/admin/ui/kit";
import { EmptyState, Table, TBody, TD, TH, THead, TR } from "@/client/components/admin/ui/table";
import { Tabs } from "@/client/components/admin/ui/tabs";
import { StatusBadge } from "@/client/components/ui/badge";
import { requireAdmin } from "@/server/auth/session";
import { getStartupFigures, getStartupStatusDistribution, listStartups } from "@/server/data/admin";
import { COL, colorOf, STARTUP_STATUS_COLOR } from "@/shared/lib/chart-colors";
import { askDisplay } from "@/shared/lib/currency";
import { STAGES } from "@/shared/lib/sector-taxonomy";
import { formatDate } from "@/shared/lib/utils";

export const dynamic = "force-dynamic";

const STATUSES = ["live", "a1_ready", "a2_waiting", "term_sheet", "closed", "silent", "blocked", "mandate_closed"];
const BUCKETS = ["HOT10", "A", "B", "C", "UNASSIGNED"];
/** Headings that sort. Sector, stage and ask can come from the founder, which the database can't sort by. */
const SORTS: Record<string, string> = { Name: "name", Bucket: "bucket", Status: "status", Updated: "updated_at" };

const cr = (v: number) => `₹${v.toLocaleString("en-IN", { maximumFractionDigits: 2 })} Cr`;

export default async function AdminStartups({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  await requireAdmin();
  const sp = await searchParams;
  const page = Number(sp.page ?? "1") || 1;
  const pageSize = 20;
  const sort = sp.sort ?? "updated_at";
  const dir = (sp.dir as "asc" | "desc") ?? "desc";
  const [{ rows, total }, statusDist, figures] = await Promise.all([
    listStartups({
      search: sp.q,
      status: sp.status,
      bucket: sp.bucket,
      sector: sp.sector,
      page,
      pageSize,
      sort,
      dir,
    }),
    getStartupStatusDistribution(),
    getStartupFigures(),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  // The same page with some filters changed. `tab` is left out: these links belong to the list.
  const link = (change: Record<string, string | undefined>) => {
    const u = new URLSearchParams();
    Object.entries({ ...sp, tab: undefined, ...change }).forEach(([k, v]) => v && u.set(k, v));
    const qs = u.toString();
    return qs ? `/admin/startups?${qs}` : "/admin/startups";
  };
  const mk = (p: number) => link({ page: String(p) });

  const all = statusDist.reduce((a, s) => a + s.count, 0);
  const rank = (s: string) => (STATUSES.indexOf(s) < 0 ? 99 : STATUSES.indexOf(s));
  const status = [...statusDist]
    .sort((a, b) => rank(a.status) - rank(b.status))
    .map((s) => ({
      label: words(s.status),
      value: s.count,
      color: colorOf(STARTUP_STATUS_COLOR, s.status),
      // Clicking the status that is already picked clears it.
      href: s.status === "unknown" ? undefined : link({ status: sp.status === s.status ? undefined : s.status, page: undefined }),
    }));

  const list = (
    <>
      {status.length ? (
        <Panel aria-label="Startups by status">
          <Strip rows={status} />
        </Panel>
      ) : null}
      <Panel>
        <form className="filters" action="/admin/startups" style={{ alignItems: "flex-end" }}>
          <label className="f" style={{ flex: "1 1 200px", maxWidth: 320 }}>
            Search
            <span className="q" style={{ display: "block", marginTop: 4, maxWidth: "none" }}>
              <Search className="ic" aria-hidden />
              <input name="q" defaultValue={sp.q ?? ""} placeholder="Startup name…" style={{ fontWeight: 400 }} />
            </span>
          </label>
          <SelectFilter name="status" label="Status" value={sp.status} options={STATUSES} />
          <SelectFilter name="bucket" label="Bucket" value={sp.bucket} options={BUCKETS} />
          <label className="f" style={{ width: 160 }}>
            Sector
            <input name="sector" defaultValue={sp.sector ?? ""} placeholder="e.g. Fintech" />
          </label>
          {sp.sort ? <input type="hidden" name="sort" value={sp.sort} /> : null}
          {sp.dir ? <input type="hidden" name="dir" value={sp.dir} /> : null}
          <button className="btn p">Apply</button>
          <Link href="/admin/startups" className="btn">
            Reset
          </Link>
          <span className="n" style={{ lineHeight: "38px" }}>
            {total.toLocaleString("en-IN")} startup{total === 1 ? "" : "s"}
          </span>
        </form>
        {rows.length === 0 ? (
          <EmptyState title="No startups match" message="Try clearing filters or a different search." />
        ) : (
          <Table>
            <THead>
              <tr>
                {["Name", "Sector", "Stage", "Bucket", "Status", "Ask", "Updated"].map((h) => {
                  const col = SORTS[h];
                  const on = !!col && sort === col;
                  const next = on ? (dir === "asc" ? "desc" : "asc") : col === "updated_at" ? "desc" : "asc";
                  return (
                    <TH key={h} aria-sort={on ? (dir === "asc" ? "ascending" : "descending") : undefined}>
                      {col ? (
                        <a href={link({ sort: col, dir: next, page: undefined })} title={`Sort by ${h}`} style={{ color: "inherit" }}>
                          {h}
                          {on ? <span aria-hidden>{dir === "asc" ? " ↑" : " ↓"}</span> : null}
                        </a>
                      ) : (
                        h
                      )}
                    </TH>
                  );
                })}
              </tr>
            </THead>
            <TBody>
              {rows.map((s) => (
                <TR key={s.id}>
                  <TD>
                    <a className="nm" href={`/admin/startups/${s.id}`}>
                      {s.name ?? `#${s.id}`}
                    </a>
                  </TD>
                  <TD>{s.sector ?? "—"}</TD>
                  <TD>{s.stage ?? "—"}</TD>
                  <TD>
                    <StatusBadge value={s.bucket} kind="bucket" />
                  </TD>
                  <TD>
                    <StatusBadge value={s.status} kind="startup" />
                  </TD>
                  <TD>{askDisplay(s)}</TD>
                  <TD className="nw1">{formatDate(s.updated_at)}</TD>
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

  const failed = figures ? null : "Couldn't load the startups for this graph. Reload to try again.";
  const pts = (figures ?? []).flatMap((s) => (s.raise_cr && s.revenue_cr != null ? [{ ...s, raise: s.raise_cr, revenue: s.revenue_cr }] : []));
  const shape = grid(figures ?? [], (s) => s.sector, (s) => s.stage, { rows: 10, order: STAGES.map((s) => s.label) });
  const graphs = (
    <div className="g">
      <ChartCard
        className="c6"
        title="Raise against yearly revenue"
        sub={`One dot per startup. Click a dot to open it.${figures ? ` ${pts.length} of ${figures.length} startups have both figures.` : ""}`}
        spec={{
          type: "scatter",
          h: 360,
          xl: "Yearly revenue (₹ Cr)",
          pts: pts.map((s) => ({
            x: s.revenue,
            y: s.raise,
            r: s.bucket === "HOT10" ? 8 : 6,
            c: s.bucket === "HOT10" ? COL[1] : COL[0],
            t: s.name ?? `#${s.id}`,
            href: `/admin/startups/${s.id}`,
            rows: [
              ["raising", cr(s.raise)],
              ["yearly revenue", cr(s.revenue)],
              ["bucket", s.bucket ?? "—"],
            ],
          })),
        }}
        figures={{
          head: ["Startup", "Raising (₹ Cr)", "Revenue (₹ Cr)", "Bucket"],
          rows: pts.map((s) => [s.name ?? `#${s.id}`, s.raise, s.revenue, s.bucket ?? "—"]),
        }}
        before={<p className="sub">Raising (₹ Cr)</p>}
        after={
          <Legend
            items={[
              { label: "HOT10", color: COL[1] },
              { label: "All other buckets", color: COL[0] },
            ]}
          />
        }
        empty={failed ?? (pts.length ? null : "No startup has both a raise and a yearly revenue on record yet.")}
      />
      <ChartCard
        className="c6"
        title="Sector and stage"
        sub="How many startups sit where"
        chart={<Matrix rows={shape.rows} cols={shape.cols} cells={shape.cells} />}
        figures={shape.figures}
        empty={failed ?? (shape.cols.length ? null : "No startups yet")}
      />
    </div>
  );

  return (
    <>
      <PageHead title="Startups" sub="Every company on the platform. Open one to see its profile, deals, meetings and figures." />
      <Tabs
        label="Startups"
        items={[
          { key: "list", label: "List", count: all, content: list },
          { key: "graphs", label: "Graphs", content: graphs },
        ]}
      />
    </>
  );
}

function SelectFilter({ name, label, value, options }: { name: string; label: string; value?: string; options: string[] }) {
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
