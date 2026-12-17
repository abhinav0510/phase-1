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
export function Facts({ items, cols = 2 }: { items: [string, React.ReactNode][]; cols?: 2 | 3 }) {
  return (
    <dl className={cn("grid gap-x-6 gap-y-3", cols === 3 ? "sm:grid-cols-3" : "grid-cols-2")}>
      {items.map(([k, v]) => (
        <div key={k}>
          <dt className="text-xs text-navy-500">{k}</dt>
          <dd className="text-sm text-navy-800">{v === null || v === undefined || v === "" ? "—" : v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Section({ title, sheet, children }: { title: string; sheet?: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-navy-500">
        {title}
        {sheet ? <SheetTag>{sheet}</SheetTag> : null}
      </h3>
      {children}
    </section>
  );
}

/** Shows which Pilot sheet tab a block comes from. */
export function SheetTag({ children }: { children: React.ReactNode }) {
  return (
    <span className="rounded border border-dashed border-navy-200 bg-navy-50/60 px-1.5 py-0.5 font-mono text-[10px] font-normal normal-case tracking-normal text-navy-500">
      sheet: {children}
    </span>
  );
}

/** Filter chips: one link per option, the current one filled. */
export function Chips({ options, current }: { options: { key: string; label: string; count?: number; href: string }[]; current: string }) {
  return (
    <div className="flex flex-wrap gap-2 text-sm" data-chips>
      {options.map((o) => (
        <a
          key={o.key}
          href={o.href}
          aria-current={o.key === current ? "true" : undefined}
          className={cn(
            "rounded-full border px-3 py-1",
            o.key === current ? "border-navy-900 bg-navy-900 text-white" : "border-navy-200 text-navy-700 hover:bg-navy-50",
          )}
        >
          {o.label}
          {o.count !== undefined ? " " : null}
          {o.count !== undefined ? <span className="font-semibold">{o.count.toLocaleString("en-IN")}</span> : null}
        </a>
      ))}
    </div>
  );
}

/** A number tile for the Overview. */
export function Tile({ label, value, detail, testId }: { label: string; value: number | string; detail?: string; testId?: string }) {
  return (
    <div className="rounded-2xl border border-navy-100/80 bg-white p-4 shadow-soft" data-tile={testId}>
      <div className="text-xs uppercase tracking-wide text-navy-500">{label}</div>
      <div className="mt-1 text-3xl font-semibold tabular-nums text-navy-900">{typeof value === "number" ? value.toLocaleString("en-IN") : value}</div>
      {detail ? <div className="mt-0.5 text-xs text-navy-500">{detail}</div> : null}
    </div>
  );
}

/** Previous / Next links under a list. */
export function Pager({ page, totalPages, href }: { page: number; totalPages: number; href: (_page: number) => string }) {
  const cls = "rounded-lg border border-navy-200 px-3 py-1.5 text-sm";
  return (
    <div className="flex items-center justify-end gap-2 px-5 py-3 text-xs text-navy-500">
      <span className="mr-auto">
        Page {page} of {totalPages}
      </span>
      {page > 1 ? (
        <a href={href(page - 1)} className={cn(cls, "text-navy-700 hover:bg-navy-50")}>
          Previous
        </a>
      ) : (
        <span className={cn(cls, "text-navy-300")}>Previous</span>
      )}
      {page < totalPages ? (
        <a href={href(page + 1)} className={cn(cls, "text-navy-700 hover:bg-navy-50")}>
          Next
        </a>
      ) : (
        <span className={cn(cls, "text-navy-300")}>Next</span>
      )}
    </div>
  );
}
