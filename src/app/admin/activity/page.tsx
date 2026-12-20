import { addDays, fullDay, shortDay, tally } from "@/client/components/admin/charts/build";
import { ChartCard } from "@/client/components/admin/charts/chart";
import { HBars, Legend } from "@/client/components/admin/charts/marks";
import { Empty, PageHead, Panel } from "@/client/components/admin/ui/kit";
import { Table, TBody, TD, TH, THead, TR } from "@/client/components/admin/ui/table";
import { Badge } from "@/client/components/ui/badge";
import { requireAdmin } from "@/server/auth/session";
import { ACTION_LABELS } from "@/server/data/activity";
import { getActivityShape, listPortalActivity } from "@/server/data/admin";
import { COL, GREY } from "@/shared/lib/chart-colors";
import { istToday } from "@/shared/lib/deal-sharing";
import { PASS_REASON_LABEL, TRIGGER_LABEL } from "@/shared/lib/deal-signals";
import { formatDateTime } from "@/shared/lib/utils";

export const dynamic = "force-dynamic";

const PORTALS = ["all", "investor", "founder", "system", "admin"] as const;
const TONE = { investor: "blue", founder: "green", system: "gray", admin: "violet" } as const;
const COLOR = { investor: COL[0], founder: COL[2], system: GREY, admin: COL[3] } as const;
const DAYS = 14;
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Every portal action, newest first (clause 2.11). */
export default async function AdminActivity({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireAdmin();
  const sp = await searchParams;
  const portal = PORTALS.find((p) => p === sp.portal) ?? "all";
  const page = Math.max(1, Number(sp.page ?? "1") || 1);
  const pageSize = 50;
  const [{ rows, total, ready }, shape] = await Promise.all([
    listPortalActivity({ page, pageSize, portal: portal === "all" ? null : portal }),
    getActivityShape(DAYS),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const href = (p: string, n: number) => `/admin/activity?portal=${p}&page=${n}`;

  const today = istToday(Date.now());
  const days = Array.from({ length: DAYS }, (_, i) => addDays(today, i - DAYS + 1));
  const drawn = PORTALS.filter((p) => p !== "all" && (portal === "all" || p === portal)) as (keyof typeof COLOR)[];
  const recent = (shape?.recent ?? []).filter((a) => portal === "all" || a.portal === portal);
  const perDay = tally(recent, (a) => `${a.portal} ${a.day}`);
  const series = drawn.map((p) => ({ name: cap(p), color: COLOR[p], v: days.map((d) => perDay[`${p} ${d}`] ?? 0) }));
  const common = Object.entries(tally(recent, (a) => ACTION_LABELS[a.action] ?? a.action))
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([label, value]) => ({ label, value, color: portal === "all" ? COL[0] : COLOR[portal] }));
  const nothing = !shape ? "Couldn't load these figures right now. Reload to try again." : recent.length ? null : `No activity in the last ${DAYS} days.`;

  return (
    <>
      <PageHead title="Portal activity" sub={`${total.toLocaleString("en-IN")} actions`} />
      <nav className="tabs" aria-label="Portal">
        {PORTALS.map((p) => (
          <a key={p} href={href(p, 1)} aria-current={portal === p ? "page" : undefined}>
            {cap(p)}
            {shape ? <em>{shape.counts[p].toLocaleString("en-IN")}</em> : null}
          </a>
        ))}
      </nav>
      {ready ? (
        <div className="g eq">
          <ChartCard
            className="c7"
            title="Actions per day"
            sub={`Last ${DAYS} days`}
            spec={{ type: "bars", h: 260, x: days.map(shortDay), titles: days.map(fullDay), series }}
            figures={{ head: ["Day", ...series.map((s) => s.name)], rows: days.map((d, i) => [fullDay(d), ...series.map((s) => s.v[i])]) }}
            after={nothing ? null : <Legend items={series.map((s) => ({ label: s.name, color: s.color }))} />}
            empty={nothing}
          />
          <ChartCard
            className="c5 max-[1180px]:!col-span-12"
            title="Most common actions"
            sub={`Last ${DAYS} days`}
            chart={<HBars rows={common} />}
            figures={{ head: ["Action", "Times"], rows: common.map((c) => [c.label, c.value]) }}
            empty={nothing}
          />
        </div>
      ) : null}
      <Panel>
        {!ready ? (
          <Empty title="Activity log not created yet" message="Run MIGRATIONS/017-portal-activity-and-grant.sql in Supabase." />
        ) : rows.length === 0 ? (
          <Empty title="No activity yet" />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>When</TH>
                <TH>Portal</TH>
                <TH>Who</TH>
                <TH>What</TH>
                <TH>Investor</TH>
                <TH>Startup</TH>
              </tr>
            </THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.id}>
                  <TD className="nw1">{formatDateTime(r.at)}</TD>
                  <TD>
                    <Badge tone={TONE[r.portal]}>{r.portal}</Badge>
                  </TD>
                  <TD className="min-w-[230px] [overflow-wrap:anywhere]">{r.actor_label ?? "—"}</TD>
                  <TD className="min-w-[200px] [overflow-wrap:anywhere]">
                    {ACTION_LABELS[r.action] ?? r.action}
                    {describe(r.action, r.meta)}
                  </TD>
                  <TD>{r.investor_name ?? "—"}</TD>
                  <TD>
                    {r.startup_id && r.startup_name ? (
                      <a className="nm" href={`/admin/startups/${r.startup_id}`}>
                        {r.startup_name}
                      </a>
                    ) : (
                      (r.startup_name ?? "—")
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
        <div className="pg">
          Page {page} of {totalPages}
          <PageLink href={href(portal, Math.max(1, page - 1))} disabled={page <= 1}>
            Previous
          </PageLink>
          <PageLink href={href(portal, Math.min(totalPages, page + 1))} disabled={page >= totalPages}>
            Next
          </PageLink>
        </div>
      </Panel>
    </>
  );
}

const RESET_OUTCOME_LABEL: Record<string, string> = {
  sent: "link emailed",
  not_registered: "email not registered, nothing sent",
  ambiguous: "email on more than one startup, nothing sent",
  no_active_login: "no active founder login, nothing sent",
  rate_limited: "too many requests, nothing sent",
  invalid_email: "not a valid email, nothing sent",
  mail_not_configured: "NOT sent: email sending isn't set up on the server",
  failed: "NOT sent: sending failed",
};

/** A short detail from the action's meta, e.g. which sectors were added. Never chat text. */
function describe(action: string, meta: Record<string, unknown>): string {
  const list = (v: unknown) => (Array.isArray(v) && v.length ? v.join(", ") : null);
  if (action === "thesis_changed") {
    const parts = [list(meta.added_sectors) && `added ${list(meta.added_sectors)}`, list(meta.removed_sectors) && `removed ${list(meta.removed_sectors)}`].filter(Boolean);
    return parts.length ? `: ${parts.join("; ")}` : "";
  }
  if (action === "access_granted" && typeof meta.via === "string") return ` (${meta.via})`;
  if (action === "password_reset_requested" && typeof meta.outcome === "string") {
    return ` (${RESET_OUTCOME_LABEL[meta.outcome] ?? meta.outcome})`;
  }
  if (action === "deal_passed" && typeof meta.reason === "string") {
    const changed = meta.thesis_changes && Object.keys(meta.thesis_changes as object).length ? "; thesis updated" : "";
    return `: ${PASS_REASON_LABEL[meta.reason as keyof typeof PASS_REASON_LABEL] ?? meta.reason}${changed}`;
  }
  if ((action === "trigger_set" || action === "trigger_met") && typeof meta.metric === "string") {
    return `: ${TRIGGER_LABEL[meta.metric as keyof typeof TRIGGER_LABEL]?.label.toLowerCase() ?? meta.metric} ${Number(meta.threshold)}`;
  }
  if (action === "meeting_scheduled" && typeof meta.at === "string") return ` for ${formatDateTime(meta.at)}`;
  if (action === "profile_updated" && Array.isArray(meta.changes)) {
    const c = meta.changes as { label: string; before: string; after: string }[];
    return `: ${c
      .slice(0, 4)
      .map((x) => `${x.label} “${x.before || "—"}” → “${x.after || "—"}”`)
      .join("; ")}${c.length > 4 ? `; and ${c.length - 4} more` : ""}`;
  }
  if ((action === "founder_synced" || action === "thesis_synced") && Array.isArray(meta.changes)) return `: ${(meta.changes as string[]).length} cell(s) changed`;
  if ((action === "founder_sync_failed" || action === "thesis_sync_failed") && (meta.why || meta.reason)) return `: ${String(meta.why ?? meta.reason)}`;
  return "";
}

function PageLink({ href, disabled, children }: { href: string; disabled?: boolean; children: React.ReactNode }) {
  if (disabled) return <span className="btn s off">{children}</span>;
  return (
    <a href={href} className="btn s">
      {children}
    </a>
  );
}
