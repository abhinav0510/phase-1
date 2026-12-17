import { Badge } from "@/client/components/ui/badge";
import { DEAL_STATUS_TONE } from "@/client/components/admin/crm/ui";
import type { DealBoardRow } from "@/server/data/v1/numbers";
import { formatDate } from "@/shared/lib/utils";

/** A short list of deals inside a startup or investor panel; each opens on the Deals tab. */
export function DealList({ deals, other }: { deals: DealBoardRow[]; other: "startup" | "investor" }) {
  if (deals.length === 0) return <p className="text-navy-500">No deals in the database yet.</p>;
  return (
    <ul className="divide-y divide-navy-50 rounded-lg border border-navy-100" data-panel-deals>
      {deals.map((d) => (
        <li key={d.deal_id} className="flex items-center gap-2 px-3 py-2">
          <a href={`/admin/crm/deals?view=all&open=${d.deal_code}`} className="font-mono text-xs text-navy-500 hover:underline">
            {d.deal_code}
          </a>
          <span className="min-w-0 flex-1 truncate text-navy-800">{other === "investor" ? d.investor_name : d.startup_name}</span>
          <Badge tone={DEAL_STATUS_TONE[d.status] ?? "gray"}>{d.status}</Badge>
          <span className="w-24 text-right text-xs text-navy-400">{formatDate(d.last_contact_at ?? d.first_shared_at)}</span>
        </li>
      ))}
    </ul>
  );
}

/** The shared numbers for a startup or investor, as small figures. */
export function Numbers({ items }: { items: [string, number | undefined][] }) {
  return (
    <div className="grid grid-cols-3 gap-2" data-panel-numbers>
      {items.map(([label, n]) => (
        <div key={label} className="rounded-lg bg-navy-50/60 px-3 py-2">
          <div className="text-lg font-semibold tabular-nums text-navy-900">{n ?? "—"}</div>
          <div className="text-xs text-navy-500">{label}</div>
        </div>
      ))}
    </div>
  );
}
