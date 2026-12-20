import { ChartCard, Donut } from "@/client/components/admin/charts/chart";
import { Empty, Note, PageHead, Panel } from "@/client/components/admin/ui/kit";
import { LiveTable } from "@/client/components/admin/ui/live-table";
import { Tabs } from "@/client/components/admin/ui/tabs";
import { Badge } from "@/client/components/ui/badge";
import { requireAdmin } from "@/server/auth/session";
import { count, listProfileSubmissions } from "@/server/data/admin";
import { COL } from "@/shared/lib/chart-colors";
import { profileProgress } from "@/shared/lib/profile-fields";
import { formatDateTime } from "@/shared/lib/utils";
import type { ProfileStatus } from "@/shared/types/db";
import { PROFILE_STATUS_META as STATUS_META } from "./status";

export const dynamic = "force-dynamic";

const STATUSES = Object.keys(STATUS_META) as ProfileStatus[];

export default async function AdminProfiles() {
  await requireAdmin();
  const [{ rows, problem }, startups] = await Promise.all([listProfileSubmissions(), count("startups")]);
  const waiting = rows.filter((r) => r.status === "submitted").length;

  const list = rows.map((r) => ({ ...r, progress: profileProgress(null, r.answers) }));
  const total = profileProgress(null, null).total;
  const most = Math.ceil(total * 0.75);
  const between = (lo: number, hi: number) => list.filter((r) => r.progress.done >= lo && r.progress.done <= hi).length;
  const started = between(1, total);
  const complete = [
    { label: `All ${total} details`, value: between(total, total), color: COL[2] },
    { label: `${most} to ${total - 1}`, value: between(most, total - 1), color: COL[0] },
    { label: `1 to ${most - 1}`, value: between(1, most - 1), color: COL[1] },
    { label: "Not started", value: Math.max(0, startups - started), color: "#c9d3dd" },
  ];
  const donut = (
    <ChartCard
      className="c4 max-[1180px]:!col-span-12"
      title="How complete profiles are"
      sub="All startups, by questions the founder has answered"
      chart={<Donut rows={complete} center={[startups.toLocaleString("en-IN"), "startups"]} h={170} />}
      figures={{ head: ["Answered", "Startups"], rows: complete.map((c) => [c.label, c.value]) }}
      empty={startups ? null : "Couldn't count the startups right now."}
    />
  );

  const table = (shown: typeof list, empty: React.ReactNode) => (
    <div className="g">
      <Panel className="c8">
        <LiveTable
          empty={empty}
          columns={[
            { label: "Startup", sort: true, className: "min-w-[120px]" },
            { label: "Status", sort: true },
            { label: "Answered", sort: true },
            { label: "Submitted", sort: true, className: "min-w-[116px]" },
            { label: "Last updated", sort: true, className: "min-w-[116px]" },
            { label: "" },
          ]}
          rows={shown.map((r) => {
            const meta = STATUS_META[r.status];
            const p = r.progress;
            const href = `/admin/profiles/${r.startup_id}`;
            return {
              key: String(r.startup_id),
              href,
              sort: [(r.startup_name ?? "").toLowerCase(), STATUSES.indexOf(r.status), p.done, r.submitted_at, r.updated_at, null],
              cells: [
                <span key="n" className="nm">
                  {r.startup_name ?? `#${r.startup_id}`}
                </span>,
                <Badge key="s" tone={meta.tone}>
                  {meta.label}
                </Badge>,
                <span key="a" className="row" style={{ flexWrap: "nowrap" }}>
                  <span className="trk" style={{ width: 40, height: 8, flex: "none" }}>
                    <i style={{ width: `${p.pct}%`, background: COL[2] }} />
                  </span>
                  <span className="tabular-nums">
                    {p.done}/{p.total}
                  </span>
                </span>,
                formatDateTime(r.submitted_at),
                formatDateTime(r.updated_at),
                // A plain link: Next.js's client navigation could drop this click when
                // a background prefetch of the review was cancelled.
                <a key="o" href={href} className={r.status === "submitted" ? "btn s p" : "btn s"}>
                  {r.status === "submitted" ? "Review" : "Open"}
                </a>,
              ],
            };
          })}
        />
      </Panel>
      {donut}
    </div>
  );

  return (
    <>
      <PageHead
        title="Founder profile reviews"
        sub={waiting ? `${waiting} profile${waiting === 1 ? "" : "s"} waiting for review` : "Profiles founders have filled in from the portal"}
      />
      {problem ? (
        <Note tone="bad" role="alert">
          {problem === "not_created"
            ? "Profile reviews aren't switched on: the startup_profiles table doesn't exist yet. Run MIGRATIONS/startup-profiles.sql in Supabase."
            : "Couldn't load founder submissions. Reload the page; if it keeps happening, check the server logs."}
        </Note>
      ) : (
        <Tabs
          label="Founder profile reviews"
          name="status"
          items={[
            {
              key: "all",
              label: "All",
              count: rows.length,
              content: table(
                list,
                <Empty
                  title="No founder profiles yet"
                  message="When founders complete their profile from the portal, their submissions appear here for review."
                />,
              ),
            },
            ...STATUSES.map((s) => {
              const some = list.filter((r) => r.status === s);
              return { key: s, label: STATUS_META[s].label, count: some.length, content: table(some, <Empty title="No profiles with this status" />) };
            }),
          ]}
        />
      )}
    </>
  );
}
