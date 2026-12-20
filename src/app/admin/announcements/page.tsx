import { PageHead, Panel } from "@/client/components/admin/ui/kit";
import { LiveTable } from "@/client/components/admin/ui/live-table";
import { Tabs } from "@/client/components/admin/ui/tabs";
import { AUDIENCE_META, KIND_META } from "@/client/components/announcements/kinds";
import { Badge } from "@/client/components/ui/badge";
import { requireAdmin } from "@/server/auth/session";
import { listAppUsers } from "@/server/data/admin";
import { listAnnouncementsAdmin } from "@/server/data/notifications";
import { COL } from "@/shared/lib/chart-colors";
import { ADMIN_ROLES } from "@/shared/types/db";
import { formatDate, formatDateTime } from "@/shared/lib/utils";
import { AnnouncementForm } from "./announcement-form";
import { AnnouncementRowActions } from "./row-actions";

export const dynamic = "force-dynamic";

export default async function AdminAnnouncements() {
  await requireAdmin();
  const [items, users] = await Promise.all([listAnnouncementsAdmin(), listAppUsers()]);
  const now = Date.now();
  // Who can see an announcement today: the full length of its "Seen by" bar.
  const active = users.filter((u) => u.active);
  const founders = active.filter((u) => u.role === "founder").length;
  const team = active.filter((u) => ADMIN_ROLES.includes(u.role)).length;
  const reach = { founders, team, all: founders + team };

  return (
    <>
      <PageHead
        title="Announcements"
        sub="Pops up once on every matching dashboard and stays in the bell menu until it expires"
      />
      <Tabs
        label="Announcements"
        items={[
          {
            key: "list",
            label: "Published",
            count: items.length,
            content: (
              <Panel title="Announcements" sub={`${items.length} total`}>
                <LiveTable
                  columns={[
                    { label: "Title", sort: true },
                    { label: "Type", sort: true },
                    { label: "Shown to", sort: true, className: "nw1" },
                    { label: "Status", sort: true },
                    { label: "Seen by", sort: true },
                    { label: "Published", sort: true, className: "nw1" },
                    { label: "Actions" },
                  ]}
                  rows={items.map((a) => {
                    const expired = !!a.expires_at && new Date(a.expires_at).getTime() <= now;
                    const status = !a.is_active ? "inactive" : expired ? "expired" : "live";
                    const of = reach[a.audience];
                    return {
                      key: String(a.id),
                      sort: [a.title, KIND_META[a.kind].label, AUDIENCE_META[a.audience], status, a.seenBy, a.publish_at, null],
                      cells: [
                        <div key="t" className="min-w-[200px] max-w-[420px] [overflow-wrap:anywhere]">
                          <span className="nm">{a.title}</span>
                          <small className="line-clamp-2" title={a.body}>
                            {a.body}
                          </small>
                        </div>,
                        <Badge key="k" tone={KIND_META[a.kind].tone}>
                          {KIND_META[a.kind].label}
                        </Badge>,
                        AUDIENCE_META[a.audience],
                        <div key="s">
                          <Badge tone={status === "live" ? "green" : "gray"}>{status}</Badge>
                          {a.expires_at && !expired ? <small className="whitespace-nowrap">until {formatDate(a.expires_at)}</small> : null}
                        </div>,
                        <div key="n" className="whitespace-nowrap" title={`Seen by ${a.seenBy}. ${of} active accounts can see it today.`}>
                          {a.seenBy} user{a.seenBy === 1 ? "" : "s"}
                          <span className="trk mt-1 block !h-[7px] w-[90px]">
                            <i style={{ width: `${of ? Math.min(100, (a.seenBy / of) * 100) : 0}%`, minWidth: 0, background: COL[0] }} />
                          </span>
                        </div>,
                        formatDateTime(a.publish_at),
                        <AnnouncementRowActions key="a" id={a.id} active={a.is_active} />,
                      ],
                    };
                  })}
                  empty={
                    <>
                      <b>No announcements yet</b>
                      Publish one to notify founders and/or the team about software updates and changes.
                    </>
                  }
                />
              </Panel>
            ),
          },
          { key: "new", label: "New announcement", content: <AnnouncementForm /> },
        ]}
      />
    </>
  );
}
