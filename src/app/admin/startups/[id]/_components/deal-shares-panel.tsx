"use client";

import { Chart } from "@/client/components/admin/charts/chart";
import { Empty, Panel, StatTile } from "@/client/components/admin/ui/kit";
import { LiveTable } from "@/client/components/admin/ui/live-table";
import { Badge } from "@/client/components/ui/badge";
import { toRupees } from "@/shared/lib/currency";
import { DEAL_STATUS_LABEL, type DealShare, type DealStatus } from "@/shared/lib/deal-shares";
import { formatDate } from "@/shared/lib/utils";
import { DEAL_COLOR, DEAL_ORDER } from "./deal-status";
import { useUrlFilter } from "./use-url-filter";

const TONE: Record<DealStatus, "green" | "blue" | "red" | "gray"> = {
  invite: "green",
  interested: "blue",
  pass: "red",
  no_reply: "gray",
};

/**
 * Who the deal went to and how each investor answered: totals, a donut of the replies,
 * and the table, which the donut's legend filters to one status at a time.
 */
export function DealSharesPanel({ shares, failed, subtitle }: { shares: DealShare[]; failed: boolean; subtitle: string }) {
  const [filter, setFilter] = useUrlFilter("reply", DEAL_ORDER);
  const count = (s: DealStatus) => shares.filter((d) => d.status === s).length;
  const slices = DEAL_ORDER.map((s) => ({ key: s, label: DEAL_STATUS_LABEL[s], value: count(s), color: DEAL_COLOR[s] }));
  const shown = filter ? shares.filter((d) => d.status === filter) : shares;

  if (shares.length === 0) {
    return (
      <Panel title="Deals shared with investors" sub={subtitle}>
        <Empty title={failed ? "Couldn't load the PIPELINE deals" : "This deal hasn't been shared with any investor yet"} />
      </Panel>
    );
  }

  return (
    <>
      <div className="tiles" data-deal-totals>
        <StatTile label="Deals shared" value={shares.length} detail={`${shares.length - count("no_reply")} replied`} />
        <StatTile label="Investors interested" value={count("invite") + count("interested")} detail="Interested or asked to meet" />
        <StatTile label="Passed" value={count("pass")} detail={`${count("no_reply")} no reply yet`} />
      </div>
      <div className="g">
        <Panel className="c4 max-[1180px]:!col-span-12" title="Replies so far" sub="Click a status to filter">
          <div className="dn">
            <Chart spec={{ type: "donut", rows: slices.map(({ label, value, color }) => ({ label, value, color })), center: [String(shares.length), "deals shared"], h: 170 }} />
            <ul className="legend" aria-label="Filter by reply">
              {slices.map((s) => (
                <li key={s.key}>
                  <button
                    type="button"
                    onClick={() => setFilter(filter === s.key ? null : s.key)}
                    aria-pressed={filter === s.key}
                    style={{ fontWeight: filter === s.key ? 650 : undefined, opacity: filter && filter !== s.key ? 0.55 : undefined }}
                  >
                    <i style={{ background: s.color }} />
                    {s.label}
                    <b>{s.value}</b>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </Panel>
        <Panel className="c8" title="Deals shared with investors" sub={subtitle}>
          <div className="filters">
            <b>{filter ? `${shown.length} ${DEAL_STATUS_LABEL[filter].toLowerCase()}` : `All ${shares.length} investors`}</b>
            {filter ? (
              <button type="button" className="btn s" onClick={() => setFilter(null)}>
                Show all
              </button>
            ) : null}
          </div>
          <LiveTable
            empty="No investors with this reply"
            columns={[
              { label: "Investor", sort: true },
              { label: "Shared", sort: true, className: "nw1" },
              { label: "Status", sort: true },
              { label: "What the sheet says" },
              { label: "Meeting", sort: true, className: "nw1" },
            ]}
            rows={shown.map((d, i) => ({
              key: `${d.investorId ?? d.investorName}-${i}`,
              sort: [d.investorName.toLowerCase(), d.firstSentAt, DEAL_ORDER.indexOf(d.status), null, d.meetingAt],
              cells: [
                <span key="n" className="nm">
                  {d.investorName}
                </span>,
                <span key="s">
                  {formatDate(d.firstSentAt)}
                  {d.emails > 1 ? (
                    <small>
                      Shared {d.emails} times, last {formatDate(d.lastSentAt)}
                    </small>
                  ) : null}
                </span>,
                <span key="r">
                  <Badge tone={TONE[d.status]}>{DEAL_STATUS_LABEL[d.status]}</Badge>
                  {d.repliedAt && d.status !== "no_reply" ? <small>{formatDate(d.repliedAt)}</small> : null}
                </span>,
                <span key="g" className="whitespace-pre-wrap break-words">
                  {d.gist ? toRupees(d.gist) : "—"}
                </span>,
                d.meetingAt ? `${d.meetingPast ? "Met" : "Scheduled"} ${formatDate(d.meetingAt)}` : "—",
              ],
            }))}
          />
        </Panel>
      </div>
    </>
  );
}
