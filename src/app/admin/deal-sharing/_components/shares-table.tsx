"use client";

import { Search } from "lucide-react";
import { useMemo, useState } from "react";
import { EmptyState } from "@/client/components/admin/ui/table";
import { LiveTable, type LiveColumn } from "@/client/components/admin/ui/live-table";
import { Badge } from "@/client/components/ui/badge";
import { CATEGORY_LABEL, type DealCategory } from "@/shared/lib/deal-sharing";
import { cn, formatDate } from "@/shared/lib/utils";

export interface ShareRow {
  key: string;
  date: string;
  startup: string;
  startupId: number | null;
  investor: string;
  owner: string;
  category: DealCategory;
  response: string;
  status: string;
  rows: number;
  dealIds: string[];
}

const TONE: Record<DealCategory, "green" | "blue" | "red" | "gray" | "amber" | "violet"> = {
  meeting: "green",
  tobook: "green",
  interested: "blue",
  passed: "red",
  referred: "violet",
  other: "amber",
  bounced: "gray",
  none: "gray",
};
const ORDER: DealCategory[] = ["meeting", "tobook", "interested", "passed", "referred", "other", "bounced", "none"];

/** Every deal shared in the period: who it went to and what they said, filterable. */
export function SharesTable({ rows, showDate }: { rows: ShareRow[]; showDate: boolean }) {
  const [status, setStatus] = useState<DealCategory | "all">("all");
  const [q, setQ] = useState("");
  const counts = useMemo(() => {
    const c = new Map<DealCategory, number>();
    for (const r of rows) c.set(r.category, (c.get(r.category) ?? 0) + 1);
    return c;
  }, [rows]);
  const needle = q.trim().toLowerCase();
  const shown = rows.filter(
    (r) =>
      (status === "all" || r.category === status) &&
      (!needle || r.startup.toLowerCase().includes(needle) || r.investor.toLowerCase().includes(needle) || r.owner.toLowerCase().includes(needle)),
  );

  if (rows.length === 0) return <EmptyState title="No deals were shared in this period" />;

  const columns: LiveColumn[] = [
    ...(showDate ? [{ label: "Shared on", sort: true, className: "nw1" }] : []),
    { label: "Startup", sort: true, className: "min-w-[130px]" },
    { label: "Investor", sort: true, className: "min-w-[140px]" },
    { label: "Owner", sort: true },
    { label: "Response", sort: true },
    { label: "What the sheet says", className: "min-w-[200px] max-w-sm" },
  ];
  return (
    <div data-shares-table>
      <div className="filters">
        <div className="chips">
          <button type="button" onClick={() => setStatus("all")} aria-pressed={status === "all"} className={cn("chip", status === "all" && "on")}>
            All <b>{rows.length}</b>
          </button>
          {ORDER.filter((c) => counts.get(c)).map((c) => (
            <button key={c} type="button" onClick={() => setStatus(status === c ? "all" : c)} aria-pressed={status === c} className={cn("chip", status === c && "on")}>
              {CATEGORY_LABEL[c]} <b>{counts.get(c)}</b>
            </button>
          ))}
        </div>
        <span className="q">
          <Search className="ic" aria-hidden />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search startup, investor or owner" aria-label="Search deals" />
        </span>
        <span className="n" data-shown-count>
          Showing {shown.length} of {rows.length}
        </span>
      </div>
      <LiveTable
        key={`${status}|${needle}`} // a new filter starts on its first page
        per={12}
        empty="No deals match"
        columns={columns}
        rows={shown.map((r) => ({
          key: r.key,
          sort: [...(showDate ? [r.date] : []), r.startup, r.investor, r.owner || null, ORDER.indexOf(r.category), null],
          cells: [
            ...(showDate ? [formatDate(r.date)] : []),
            r.startupId ? (
              <a key="n" className="nm" href={`/admin/startups/${r.startupId}`}>
                {r.startup}
              </a>
            ) : (
              <span key="n" className="nm">{r.startup}</span>
            ),
            <span key="i">
              {r.investor}
              {r.rows > 1 ? <small>Shared {r.rows} times ({r.dealIds.join(", ")})</small> : null}
            </span>,
            r.owner || "—",
            <Badge key="r" tone={TONE[r.category]}>{CATEGORY_LABEL[r.category]}</Badge>,
            <span key="s" className="whitespace-pre-wrap break-words">{[r.response, r.status].filter(Boolean).join(" · ") || "—"}</span>,
          ],
        }))}
      />
    </div>
  );
}
