import Link from "next/link";
import { Card, CardBody } from "@/client/components/admin/ui/card";
import { Table, THead, TH, TBody, TR, TD, EmptyState } from "@/client/components/admin/ui/table";
import { Badge } from "@/client/components/ui/badge";
import { requireAdmin } from "@/server/auth/session";
import { getCrmDeals } from "@/server/data/admin";
import { formatDate } from "@/shared/lib/utils";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;
const STATUS_TONE: Record<string, "green" | "blue" | "violet" | "amber" | "red" | "gray"> = {
  active: "blue",
  replied: "violet",
  interested: "green",
  meeting: "green",
  passed: "red",
  closed: "gray",
};

/**
 * CRM Deals board, read-only (DELIVERY-PHASES Phase 3). Reads the v1 tables through the shared
 * deal_board function, so it shows the database as of the last refresh, not the live sheet.
 */
export default async function CrmDealsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page ?? "1") || 1);
  const ownerId = sp.owner ? Number(sp.owner) || undefined : undefined;
  const view = sp.view === "all" || sp.view === "overdue" ? sp.view : "active";
  const { page: data, owners, totals, refreshedAt } = await getCrmDeals({
    ownerId,
    onlyActive: view === "active" || view === "overdue", // overdue means active and late
    onlyOverdue: view === "overdue",
    search: sp.q,
    page,
    pageSize: PAGE_SIZE,
  });
  const totalPages = Math.max(1, Math.ceil(data.total / PAGE_SIZE));
  const href = (changes: Record<string, string | undefined>) => {
    const u = new URLSearchParams();
    Object.entries({ ...sp, ...changes }).forEach(([k, v]) => v && u.set(k, v));
    return `/admin/crm/deals?${u.toString()}`;
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardBody className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h1 className="text-lg font-semibold text-navy-900">Deals</h1>
            <p data-refreshed className="text-xs text-navy-500">
              {refreshedAt
                ? `Database as of ${new Date(refreshedAt.at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" })} IST (${refreshedAt.how === "nightly" ? "nightly refresh" : "last reload"}). The Pilot sheet may be newer.`
                : "Not loaded from the sheet yet."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2 text-sm" data-totals>
            {(
              [
                ["active", "Active", totals.active],
                ["overdue", "Overdue", totals.overdue],
                ["all", "All deals", totals.all],
              ] as const
            ).map(([key, label, n]) => (
              <Link
                key={key}
                href={href({ view: key, page: undefined })}
                className={`rounded-lg border px-3 py-1.5 ${view === key ? "border-navy-900 bg-navy-900 text-white" : "border-navy-200 text-navy-700 hover:bg-navy-50"}`}
              >
                {label} <span className="font-semibold">{n.toLocaleString("en-IN")}</span>
              </Link>
            ))}
          </div>
          <form className="flex flex-wrap items-end gap-3" action="/admin/crm/deals">
            <input type="hidden" name="view" value={view} />
            <div className="min-w-[220px] flex-1">
              <label className="mb-1 block text-xs font-medium text-navy-600">Search</label>
              <input
                name="q"
                defaultValue={sp.q ?? ""}
                placeholder="Startup, investor or deal code…"
                className="w-full rounded-lg border border-navy-200 px-3 py-2 text-sm outline-none focus:border-navy-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-navy-600">Owner</label>
              <select
                name="owner"
                defaultValue={sp.owner ?? ""}
                className="rounded-lg border border-navy-200 px-3 py-2 text-sm outline-none focus:border-navy-500"
              >
                <option value="">Everyone</option>
                {owners.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </div>
            <button className="rounded-lg bg-navy-900 px-4 py-2 text-sm font-medium text-white hover:bg-navy-800">Apply</button>
            <Link href="/admin/crm/deals" className="rounded-lg border border-navy-200 px-4 py-2 text-sm font-medium text-navy-600 hover:bg-navy-50">
              Reset
            </Link>
          </form>
        </CardBody>
      </Card>

      <Card>
        <CardBody className="p-0">
          <div className="flex items-center justify-between px-5 py-3 text-xs text-navy-500">
            <span>
              {data.total.toLocaleString("en-IN")} deal{data.total === 1 ? "" : "s"}
            </span>
            <span>
              Page {page} of {totalPages}
            </span>
          </div>
          {data.rows.length === 0 ? (
            <div className="p-5">
              <EmptyState title="No deals match" message="Try another view, owner or search." />
            </div>
          ) : (
            <Table>
              <THead>
                <tr>
                  <TH>Deal</TH>
                  <TH>Startup</TH>
                  <TH>Investor</TH>
                  <TH>Owner</TH>
                  <TH>Status</TH>
                  <TH className="text-right">Days since contact</TH>
                  <TH>Next action</TH>
                  <TH>Next due</TH>
                  <TH>Next email</TH>
                </tr>
              </THead>
              <TBody>
                {data.rows.map((d) => (
                  <TR key={d.deal_id}>
                    <TD className="font-mono text-xs">
                      {/* Plain links into the deal page: Next.js's client navigation can drop a click
                          into a detail page when a background prefetch was cancelled (as on Profiles). */}
                      <a href={`/admin/crm/deals/${d.deal_code}`} className="text-navy-600 underline-offset-2 hover:underline">
                        {d.deal_code}
                      </a>
                    </TD>
                    <TD className="font-medium text-navy-800">
                      <a href={`/admin/crm/deals/${d.deal_code}`} className="hover:underline">
                        {d.startup_name}
                      </a>
                    </TD>
                    <TD>{d.investor_name}</TD>
                    <TD className="text-navy-500">{d.owner_name ?? "—"}</TD>
                    <TD>
                      <span className="flex items-center gap-1.5">
                        <Badge tone={STATUS_TONE[d.status] ?? "gray"}>{d.status}</Badge>
                        {d.is_paused ? <Badge tone="amber">paused</Badge> : null}
                        {d.replied ? <span title="The investor has replied" className="text-xs text-navy-400">replied</span> : null}
                      </span>
                    </TD>
                    <TD className="text-right">{d.days_since_contact ?? "—"}</TD>
                    <TD className="text-navy-600">
                      <span className="block max-w-[260px] truncate" title={d.next_action ?? undefined}>
                        {d.next_action ?? "—"}
                      </span>
                    </TD>
                    <TD>
                      {d.next_due ? (
                        <span className={d.is_active && d.days_overdue ? "font-medium text-red-600" : "text-navy-600"}>
                          {formatDate(d.next_due)}
                          {d.is_active && d.days_overdue ? ` · ${d.days_overdue}d late` : ""}
                        </span>
                      ) : (
                        "—"
                      )}
                    </TD>
                    <TD className="text-navy-500">
                      {d.next_message_step ? `${d.next_message_step}${d.next_message_on ? ` · ${formatDate(d.next_message_on)}` : ""}` : "—"}
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
          <div className="flex items-center justify-end gap-2 px-5 py-3">
            <PageLink href={href({ page: String(Math.max(1, page - 1)) })} disabled={page <= 1}>
              Previous
            </PageLink>
            <PageLink href={href({ page: String(Math.min(totalPages, page + 1)) })} disabled={page >= totalPages}>
              Next
            </PageLink>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}

function PageLink({ href, disabled, children }: { href: string; disabled: boolean; children: React.ReactNode }) {
  if (disabled) {
    return <span className="rounded-lg border border-navy-100 px-3 py-1.5 text-sm text-navy-300">{children}</span>;
  }
  return (
    <Link href={href} className="rounded-lg border border-navy-200 px-3 py-1.5 text-sm text-navy-700 hover:bg-navy-50">
      {children}
    </Link>
  );
}
