import { Search } from "lucide-react";
import { LinkRow } from "@/client/components/admin/crm/row";
import { Chips, DEAL_STATUS_TONE, Pager, withParams } from "@/client/components/admin/crm/ui";
import { Empty, Panel } from "@/client/components/admin/ui/kit";
import { Table, THead, TH, TBody, TD } from "@/client/components/admin/ui/table";
import { Badge } from "@/client/components/ui/badge";
import { requireAdmin } from "@/server/auth/session";
import { getCrmDeal, getCrmDeals } from "@/server/data/admin";
import type { DealBoardRow } from "@/server/data/v1/numbers";
import { DealPanel } from "./deal-panel";
import { cn, formatDate } from "@/shared/lib/utils";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;
const PATH = "/admin/crm/deals";
/** The board's columns, in the order a deal moves. One is shown only when the page has a deal in it. */
const STAGES = ["planned", "active", "replied", "interested", "meeting", "passed", "bounced", "closed"];

/**
 * CRM Deals board, read-only (DELIVERY-PHASES Phase 3). Reads the v1 tables through the shared
 * deal_board function, so it shows the database as of the last refresh, not the live sheet.
 */
export default async function CrmDealsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await requireAdmin();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page ?? "1") || 1);
  const ownerId = sp.owner ? Number(sp.owner) || undefined : undefined;
  const view = sp.view === "all" || sp.view === "overdue" ? sp.view : "active";
  const board = sp.look === "board";
  const { page: data, owners, totals } = await getCrmDeals({
    ownerId,
    onlyActive: view === "active" || view === "overdue", // overdue means active and late
    onlyOverdue: view === "overdue",
    search: sp.q,
    page,
    pageSize: PAGE_SIZE,
  });
  const openDeal = sp.open ? await getCrmDeal(sp.open) : null;
  const totalPages = Math.max(1, Math.ceil(data.total / PAGE_SIZE));
  // `panel` is the open tab of the side panel: a new or closed panel starts on its first tab again.
  const href = (changes: Record<string, string | undefined>) => withParams(PATH, sp, { open: undefined, panel: undefined, ...changes });

  return (
    <>
      <h2 className="sr-only">Deals</h2>
      <div className="row sp" style={{ marginBottom: 12 }}>
        <div data-totals>
          <Chips
            current={view}
            options={[
              { key: "active", label: "Active", count: totals.active, href: href({ view: "active", page: undefined }) },
              { key: "overdue", label: "Overdue", count: totals.overdue, href: href({ view: "overdue", page: undefined }) },
              { key: "all", label: "All deals", count: totals.all, href: href({ view: "all", page: undefined }) },
            ]}
          />
        </div>
        <nav className="seg" aria-label="Show as" data-look>
          <a href={href({ look: undefined })} aria-current={board ? undefined : "true"} className={cn("seg-a", !board && "on")}>
            Table
          </a>
          <a href={href({ look: "board" })} aria-current={board ? "true" : undefined} className={cn("seg-a", board && "on")}>
            Board
          </a>
        </nav>
      </div>
      <Panel>
        <form className="filters" action={PATH}>
          <input type="hidden" name="view" value={view} />
          {board ? <input type="hidden" name="look" value="board" /> : null}
          <label className="q">
            <span className="sr-only">Search</span>
            <Search className="ic" aria-hidden />
            <input name="q" defaultValue={sp.q ?? ""} placeholder="Startup, investor or deal code…" />
          </label>
          <label className="row">
            Owner
            <select name="owner" defaultValue={sp.owner ?? ""}>
              <option value="">Everyone</option>
              {owners.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          <button className="btn p">Apply</button>
          <a href={PATH} className="btn">
            Reset
          </a>
          <span className="n">
            {data.total.toLocaleString("en-IN")} deal{data.total === 1 ? "" : "s"}
          </span>
        </form>
        {data.rows.length === 0 ? (
          <Empty title="No deals match" message="Try another view, owner or search." />
        ) : board ? (
          <Board rows={data.rows} total={data.total} href={(code) => href({ open: code })} />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Deal</TH>
                <TH>Startup</TH>
                <TH>Investor</TH>
                <TH>Owner</TH>
                <TH>Status</TH>
                <TH className="nu" style={{ whiteSpace: "normal", width: 90 }}>Days since contact</TH>
                <TH>Next action</TH>
                <TH>Next due</TH>
                <TH>Next email</TH>
              </tr>
            </THead>
            <TBody>
              {data.rows.map((d) => (
                <LinkRow key={d.deal_id} href={href({ open: d.deal_code })}>
                  <TD className="nw1">
                    {/* Plain links: Next.js's in-page navigation can hang in the admin area (see Profiles). */}
                    <a href={href({ open: d.deal_code })}>{d.deal_code}</a>
                  </TD>
                  <TD style={{ minWidth: 130 }}>
                    <a href={href({ open: d.deal_code })} className="nm">
                      {d.startup_name}
                    </a>
                  </TD>
                  <TD style={{ minWidth: 120 }}>{d.investor_name}</TD>
                  <TD>{d.owner_name ?? "—"}</TD>
                  <TD className="nw1">
                    <Badge tone={DEAL_STATUS_TONE[d.status] ?? "gray"}>{d.status}</Badge> {d.is_paused ? <Badge tone="amber">paused</Badge> : null}{" "}
                    {d.replied ? <span title="The investor has replied" className="sub">replied</span> : null}
                  </TD>
                  <TD className="nu">{d.days_since_contact ?? "—"}</TD>
                  <TD>
                    <span className="clip" style={{ maxWidth: 200 }} title={d.next_action ?? undefined}>
                      {d.next_action ?? "—"}
                    </span>
                  </TD>
                  <TD className="nw1">
                    <Due d={d} />
                  </TD>
                  <TD className="nw1">{d.next_message_step ? `${d.next_message_step}${d.next_message_on ? ` · ${formatDate(d.next_message_on)}` : ""}` : "—"}</TD>
                </LinkRow>
              ))}
            </TBody>
          </Table>
        )}
        <Pager page={page} totalPages={totalPages} href={(p) => href({ page: String(p) })} />
      </Panel>
      {openDeal ? <DealPanel deal={openDeal} closeHref={href({})} authId={session.authId} /> : null}
    </>
  );
}

function Due({ d }: { d: DealBoardRow }) {
  if (!d.next_due) return <>—</>;
  return (
    <span className={d.is_active && d.days_overdue ? "late" : undefined}>
      {formatDate(d.next_due)}
      {d.is_active && d.days_overdue ? ` · ${d.days_overdue}d late` : ""}
    </span>
  );
}

/** The same rows as the table, one column per status. Only this page of the list: the rest is behind Next. */
function Board({ rows, total, href }: { rows: DealBoardRow[]; total: number; href: (_code: string) => string }) {
  const columns = [...STAGES, ...new Set(rows.map((r) => r.status).filter((s) => !STAGES.includes(s)))]
    .map((status) => ({ status, deals: rows.filter((r) => r.status === status) }))
    .filter((c) => c.deals.length);
  return (
    <>
      {total > rows.length ? (
        <p className="sub" style={{ marginBottom: 10 }}>
          The board shows the {rows.length} deals on this page of {total.toLocaleString("en-IN")}. Use Next for more.
        </p>
      ) : null}
      <div className="scroll">
        <div className="board" data-board>
          {columns.map((c) => (
            <section key={c.status}>
              <header className="row sp">
                <h3 style={{ textTransform: "capitalize" }}>{c.status}</h3>
                <Badge tone={DEAL_STATUS_TONE[c.status] ?? "gray"}>{c.deals.length}</Badge>
              </header>
              {c.deals.map((d) => (
                <a key={d.deal_id} className="sc" href={href(d.deal_code)}>
                  <b>{d.startup_name}</b>
                  <p>{d.investor_name}</p>
                  <p>
                    {d.next_action ?? "—"}
                    <br />
                    <Due d={d} />
                  </p>
                  <span className="row">
                    <span className="sub">
                      {d.owner_name ?? "No owner"} · {d.deal_code}
                    </span>
                    {d.is_paused ? <Badge tone="amber">paused</Badge> : null}
                  </span>
                </a>
              ))}
            </section>
          ))}
        </div>
      </div>
    </>
  );
}
