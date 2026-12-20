import { Strip } from "@/client/components/admin/charts/marks";
import { Donut } from "@/client/components/admin/charts/chart";
import { Panel } from "@/client/components/admin/ui/kit";
import { Badge } from "@/client/components/ui/badge";
import { DEAL_STATUS_COLOR, DEAL_STATUS_TONE, SheetTag } from "@/client/components/admin/crm/ui";
import type { DealBoardRow } from "@/server/data/v1/numbers";
import { COL, colorOf, GREY } from "@/shared/lib/chart-colors";
import { formatDate } from "@/shared/lib/utils";

/** How many deals a panel lists at most (the reads in src/server/data/v1/crm.ts). */
const LIMIT = 25;

/** The deals of a startup or investor panel; each opens on the Deals tab. */
export function DealList({ deals, other }: { deals: DealBoardRow[]; other: "startup" | "investor" }) {
  const status = [...new Set(deals.map((d) => d.status))].map((s) => ({ label: s, value: deals.filter((d) => d.status === s).length, color: colorOf(DEAL_STATUS_COLOR, s) }));
  return (
    <>
      {deals.length > 1 ? (
        <Panel title="Deals by status" sub={deals.length >= LIMIT ? `The ${LIMIT} with the latest contact` : undefined}>
          <Strip rows={status} />
        </Panel>
      ) : null}
      <Panel title="Deals" right={<SheetTag>PIPELINE</SheetTag>}>
        {deals.length === 0 ? (
          <p className="sub">No deals in the database yet.</p>
        ) : (
          <ul data-panel-deals>
            {deals.map((d) => (
              <li key={d.deal_id} className="li">
                <div>
                  <b>{other === "investor" ? d.investor_name : d.startup_name}</b>
                  <small>
                    <a href={`/admin/crm/deals?view=all&open=${d.deal_code}`}>{d.deal_code}</a>
                  </small>
                </div>
                <Badge tone={DEAL_STATUS_TONE[d.status] ?? "gray"}>{d.status}</Badge>
                <small className="crm-date">{formatDate(d.last_contact_at ?? d.first_shared_at)}</small>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}

/** The shared numbers for a startup or investor, as small tiles. */
export function Numbers({ items }: { items: [string, number | undefined][] }) {
  return (
    <div className="tiles crm-nums" data-panel-numbers>
      {items.map(([label, n]) => (
        <div key={label} className="tile">
          <span className="l">{label}</span>
          <span className="v">{n ?? "—"}</span>
        </div>
      ))}
    </div>
  );
}

/** How many shared deals got a reply, from the same summary as the numbers above it. */
export function RepliesSoFar({ shared, replies }: { shared: number | undefined; replies: number | undefined }) {
  // A closed and a new deal with the same firm are one share but can be two replies: no ring then.
  if (!shared || replies === undefined || replies > shared) return null;
  return (
    <Panel title="Replies so far">
      <Donut
        rows={[
          { label: "Replied", value: replies, color: COL[2] },
          { label: "No reply yet", value: shared - replies, color: GREY },
        ]}
        center={[shared.toLocaleString("en-IN"), "shared"]}
        h={150}
      />
    </Panel>
  );
}
