"use client";

import { Search } from "lucide-react";
import { useState } from "react";
import { cn } from "@/shared/lib/utils";

export interface LiveColumn {
  label: string;
  /** Lets people sort by this column (give each row a `sort` value for it). */
  sort?: boolean;
  /** Right-aligned number. */
  num?: boolean;
  className?: string;
}

export interface LiveRow {
  key: string;
  cells: React.ReactNode[];
  /** One value per column, for sorting. Dates as ISO text sort correctly. */
  sort?: (string | number | null)[];
  /** The text the search box looks in. */
  text?: string;
  /** Clicking the row (not a link or button inside it) opens this page. */
  href?: string;
  attrs?: Record<string, string>;
}

/**
 * A table for a list that is already fully loaded: search, sorting and pages happen in the browser.
 * Lists that the database pages (Startups, Investors, CRM) keep their own links instead.
 */
export function LiveTable({
  columns,
  rows,
  per = 10,
  search,
  empty = "Nothing here yet",
  toolbar,
  ...rest
}: {
  columns: LiveColumn[];
  rows: LiveRow[];
  per?: number;
  /** Placeholder of the search box. Leave out for no search. */
  search?: string;
  empty?: React.ReactNode;
  /** Beside the search box. */
  toolbar?: React.ReactNode;
} & React.HTMLAttributes<HTMLDivElement>) {
  const [q, setQ] = useState("");
  const [by, setBy] = useState<[col: number, dir: 1 | -1] | null>(null);
  const [page, setPage] = useState(1);

  const needle = q.trim().toLowerCase();
  let shown = needle ? rows.filter((r) => (r.text ?? "").toLowerCase().includes(needle)) : rows;
  if (by) {
    const [col, dir] = by;
    shown = [...shown].sort((a, b) => {
      const x = a.sort?.[col] ?? null;
      const y = b.sort?.[col] ?? null;
      if (x === null || y === null) return Number(x === null) - Number(y === null);
      return (x > y ? 1 : x < y ? -1 : 0) * dir;
    });
  }
  const pages = Math.max(1, Math.ceil(shown.length / per));
  const at = Math.min(page, pages);

  return (
    <div {...rest}>
      {search || toolbar ? (
        <div className="filters">
          {search ? (
            <span className="q">
              <Search className="ic" aria-hidden />
              <input
                type="search"
                placeholder={search}
                aria-label={search}
                value={q}
                onChange={(e) => {
                  setQ(e.target.value);
                  setPage(1);
                }}
              />
            </span>
          ) : null}
          {toolbar}
          {search ? (
            <span className="n">
              {shown.length.toLocaleString("en-IN")} of {rows.length.toLocaleString("en-IN")}
            </span>
          ) : null}
        </div>
      ) : null}
      {shown.length ? (
        <div className="scroll">
          <table>
            <thead>
              <tr>
                {columns.map((c, i) => (
                  <th key={i} className={cn(c.num && "nu", c.className)} aria-sort={by?.[0] === i ? (by[1] > 0 ? "ascending" : "descending") : undefined}>
                    {c.sort ? (
                      <button type="button" title={`Sort by ${c.label}`} onClick={() => setBy(by?.[0] === i ? [i, by[1] === 1 ? -1 : 1] : [i, 1])}>
                        {c.label}
                        {by?.[0] === i ? (by[1] > 0 ? " ↑" : " ↓") : ""}
                      </button>
                    ) : (
                      c.label
                    )}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.slice((at - 1) * per, at * per).map((r) => (
                <tr
                  key={r.key}
                  {...r.attrs}
                  className={r.href ? "lk" : undefined}
                  onClick={
                    r.href
                      ? (e) => {
                          if ((e.target as HTMLElement).closest("a,button,input,select,label")) return;
                          window.location.assign(r.href!);
                        }
                      : undefined
                  }
                >
                  {r.cells.map((cell, i) => (
                    <td key={i} className={cn(columns[i]?.num && "nu", columns[i]?.className)}>
                      {cell ?? "—"}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty">{empty}</div>
      )}
      {pages > 1 ? (
        <div className="pg">
          Page {at} of {pages}
          <button type="button" className="btn s" disabled={at < 2} onClick={() => setPage(at - 1)}>
            Previous
          </button>
          <button type="button" className="btn s" disabled={at >= pages} onClick={() => setPage(at + 1)}>
            Next
          </button>
        </div>
      ) : null}
    </div>
  );
}
