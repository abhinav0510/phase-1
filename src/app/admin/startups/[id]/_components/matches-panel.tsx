"use client";

import { LiveTable } from "@/client/components/admin/ui/live-table";
import { Badge } from "@/client/components/ui/badge";
import { CATEGORY_LABEL, MATCH_STATUS_LABEL, type FirmMatch, type MatchStatus } from "@/shared/lib/deal-sharing";
import { cn, formatDate } from "@/shared/lib/utils";
import { useUrlFilter } from "./use-url-filter";

const ORDER: MatchStatus[] = ["shared", "queued", "hold", "paused", "check", "other", "dropped"];
const TONE: Record<MatchStatus, "green" | "blue" | "amber" | "violet" | "gray" | "red"> = {
  shared: "green",
  queued: "blue",
  hold: "amber",
  paused: "violet",
  check: "amber",
  other: "gray",
  dropped: "red",
};
const COLOR: Record<MatchStatus, string> = {
  shared: "#3c8f2d",
  queued: "#1f84c9",
  hold: "#f08c2e",
  paused: "#7a5bd6",
  check: "#b98a1e",
  other: "#98a6bb",
  dropped: "#e2557a",
};

/** Every investor firm matched in PIPELINE. The bar on top filters the table to one status. */
export function MatchesPanel({ firms }: { firms: FirmMatch[] }) {
  const [filter, setFilter] = useUrlFilter("match", ORDER);
  const parts = ORDER.map((k) => ({ k, n: firms.filter((f) => f.status === k).length })).filter((p) => p.n);
  const shown = filter ? firms.filter((f) => f.status === filter) : firms;
  const toggle = (k: MatchStatus) => setFilter(filter === k ? null : k);
  return (
    <>
      <div className="strip" aria-hidden>
        {parts.map((p) => (
          <button
            key={p.k}
            type="button"
            tabIndex={-1}
            title={`${MATCH_STATUS_LABEL[p.k]}: ${p.n}`}
            onClick={() => toggle(p.k)}
            style={{ flex: p.n, background: COLOR[p.k], opacity: filter && filter !== p.k ? 0.35 : 1 }}
          />
        ))}
      </div>
      <ul className="legend" aria-label="Filter by status" style={{ marginBottom: 14 }}>
        {parts.map((p) => (
          <li key={p.k}>
            <button type="button" aria-pressed={filter === p.k} onClick={() => toggle(p.k)} className={cn(filter && filter !== p.k && "opacity-60")}>
              <i style={{ background: COLOR[p.k] }} />
              {MATCH_STATUS_LABEL[p.k]}
              <b>{p.n}</b>
            </button>
          </li>
        ))}
        {filter ? (
          <li>
            <button type="button" onClick={() => setFilter(null)} style={{ color: "var(--blue)" }}>
              Show all
            </button>
          </li>
        ) : null}
      </ul>
      <LiveTable
        per={15}
        search="Search investors"
        empty="No investors match"
        columns={[
          { label: "Investor", sort: true },
          { label: "Match", sort: true },
          { label: "Status", sort: true },
          { label: "Shared on / reason", sort: true },
          { label: "Owner", sort: true },
        ]}
        rows={shown.map((m) => ({
          key: m.key,
          text: [m.firm, ...m.people, m.owner, m.reason].join(" "),
          sort: [m.firm.toLowerCase(), m.matchType || null, ORDER.indexOf(m.status), m.pair ? m.pair.date : m.reason || null, m.owner || null],
          cells: [
            <div key="f">
              <div className="nm" data-match-status={m.status}>
                {m.firm}
              </div>
              {m.people.length ? <small>{m.people.join(", ")}</small> : null}
            </div>,
            m.matchType || "—",
            <div key="s">
              <Badge tone={TONE[m.status]}>{MATCH_STATUS_LABEL[m.status]}</Badge>
              {m.pair ? <small>{CATEGORY_LABEL[m.pair.category]}</small> : null}
            </div>,
            m.pair ? formatDate(m.pair.date) : m.reason || "—",
            m.owner || "—",
          ],
        }))}
      />
    </>
  );
}
