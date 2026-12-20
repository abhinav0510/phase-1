import { Kv, StatTile } from "@/client/components/admin/ui/kit";
import { cn } from "@/shared/lib/utils";

/** Small building blocks shared by the CRM tabs (server-safe, no client code). */

export type Tone = "green" | "blue" | "violet" | "amber" | "red" | "gray";

export const DEAL_STATUS_TONE: Record<string, Tone> = {
  active: "blue",
  replied: "violet",
  interested: "green",
  meeting: "green",
  passed: "red",
  bounced: "red",
  closed: "gray",
};

/** The same statuses in graphs. */
export const DEAL_STATUS_COLOR: Record<string, string> = {
  planned: "#c9d3dd",
  active: "#1f84c9",
  replied: "#7a5bd6",
  interested: "#86c46f",
  meeting: "#3c8f2d",
  passed: "#e2557a",
  bounced: "#7d8a99",
  closed: "#43536c",
};

/** What happened on a deal, in the activity feed and the timelines. */
export const EVENT_TONE: Record<string, Tone> = {
  shared: "blue",
  followup_sent: "gray",
  reply: "violet",
  interested: "green",
  meeting_booked: "green",
  meeting_held: "green",
  passed: "red",
  bounced: "red",
  paused: "amber",
  resumed: "amber",
};

/** A time in IST, e.g. "16 Dec 2026, 12:12 pm". */
export function ist(at: string | null | undefined): string {
  if (!at) return "—";
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
}

/** "INR 2-10 Cr", "₹5 Cr", or "—". */
export function crore(n: number | null | undefined): string {
  return n === null || n === undefined ? "—" : `₹${Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 })} Cr`;
}

export function list(xs: (string | null)[] | null | undefined): string {
  const v = (xs ?? []).filter(Boolean);
  return v.length ? v.join(", ") : "—";
}

/** Builds a link to the same page with some query values changed (undefined removes one). */
export function withParams(path: string, sp: Record<string, string | undefined>, changes: Record<string, string | undefined>): string {
  const u = new URLSearchParams();
  Object.entries({ ...sp, ...changes }).forEach(([k, v]) => v && u.set(k, v));
  const q = u.toString();
  return q ? `${path}?${q}` : path;
}

/** A labelled grid of facts. Empty values show as a dash. */
export function Facts({ items }: { items: [string, React.ReactNode][]; cols?: 2 | 3 }) {
  return <Kv items={items} />;
}

export function Section({ title, sheet, children }: { title: string; sheet?: string; children: React.ReactNode }) {
  return (
    <section className="sec">
      <h3 className="row">
        {title}
        {sheet ? <SheetTag>{sheet}</SheetTag> : null}
      </h3>
      {children}
    </section>
  );
}

/** Shows which Pilot sheet tab a block comes from. */
export function SheetTag({ children }: { children: React.ReactNode }) {
  return <span className="sh">sheet: {children}</span>;
}

/** Filter chips: one link per option, the current one filled. */
export function Chips({ options, current }: { options: { key: string; label: string; count?: number; href: string }[]; current: string }) {
  return (
    <div className="chips" data-chips>
      {options.map((o) => (
        <a key={o.key} href={o.href} aria-current={o.key === current ? "true" : undefined} className={cn("chip", o.key === current && "on")}>
          {o.label}
          {o.count !== undefined ? " " : null}
          {o.count !== undefined ? <b>{o.count.toLocaleString("en-IN")}</b> : null}
        </a>
      ))}
    </div>
  );
}

/** A number tile for the Overview. */
export function Tile({ label, value, detail, testId, ...rest }: { label: string; value: number | string; detail?: string; testId?: string; icon?: React.ReactNode; mini?: React.ReactNode; extra?: React.ReactNode; href?: string }) {
  return <StatTile label={label} value={value} detail={detail} data-tile={testId} {...rest} />;
}

/** Previous / Next links under a list. */
export function Pager({ page, totalPages, href }: { page: number; totalPages: number; href: (_page: number) => string }) {
  return (
    <div className="pg">
      <span>
        Page {page} of {totalPages}
      </span>
      {page > 1 ? (
        <a href={href(page - 1)} className="btn s">
          Previous
        </a>
      ) : (
        <span className="btn s off">Previous</span>
      )}
      {page < totalPages ? (
        <a href={href(page + 1)} className="btn s">
          Next
        </a>
      ) : (
        <span className="btn s off">Next</span>
      )}
    </div>
  );
}
