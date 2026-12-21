import { Building2, ShieldCheck, Users } from "lucide-react";
import { Ring } from "@/client/components/admin/charts/marks";
import { Note, PageHead, Panel, StatTile } from "@/client/components/admin/ui/kit";
import { LiveTable, type LiveRow } from "@/client/components/admin/ui/live-table";
import { Tabs } from "@/client/components/admin/ui/tabs";
import { Badge } from "@/client/components/ui/badge";
import { requireAdmin } from "@/server/auth/session";
import { getAdminKpis, getContactEmailsByStartup, listAppUsers } from "@/server/data/admin";
import { ADMIN_ROLES, type AppUser } from "@/shared/types/db";
import { formatDate } from "@/shared/lib/utils";
import { ResetPasswordButton } from "./reset-password-button";
import { TeamAccessPanel } from "./team-access";
import { can, listTeam, teamAccessOrViewOnly } from "@/server/auth/team-access";

export const dynamic = "force-dynamic";

const COLUMNS = [
  { label: "Name", sort: true },
  { label: "Email", sort: true },
  { label: "Role", sort: true },
  { label: "Linked to", sort: true, className: "nw1" },
  { label: "Active", sort: true },
  { label: "Created", sort: true, className: "nw1" },
  { label: "Actions" },
];

export default async function AdminUsers() {
  const session = await requireAdmin();
  const [users, kpis, contactEmails, access, team] = await Promise.all([
    listAppUsers(),
    getAdminKpis(),
    getContactEmailsByStartup(),
    teamAccessOrViewOnly(session.authId),
    listTeam().catch(() => null),
  ]);
  const founders = users.filter((u) => u.role === "founder");
  const admins = users.filter((u) => ADMIN_ROLES.includes(u.role));
  const pct = kpis.startupsTotal ? Math.round((founders.length / kpis.startupsTotal) * 100) : 0;

  const row = (u: AppUser): LiveRow => {
    const mails = (u.startup_id && contactEmails.get(u.startup_id)) || [];
    const email = mails.length ? mails.join(", ") : u.email;
    const linked = u.startup_id ? `startup #${u.startup_id}` : u.investor_id ? `investor #${u.investor_id}` : null;
    const state = u.active ? "active" : "inactive";
    return {
      key: u.id,
      text: [u.full_name, email, u.role, linked].filter(Boolean).join(" "),
      sort: [u.full_name, email, u.role, u.startup_id ?? u.investor_id, state, u.created_at, null],
      cells: [
        <span key="n" className="nm">
          {u.full_name ?? "—"}
        </span>,
        email ? (
          <span key="e" className="block min-w-[220px] [overflow-wrap:anywhere]">
            {email}
          </span>
        ) : null,
        <Badge key="r" tone={ADMIN_ROLES.includes(u.role) ? "violet" : "blue"}>
          {u.role}
        </Badge>,
        linked,
        <Badge key="a" tone={u.active ? "green" : "gray"}>
          {state}
        </Badge>,
        formatDate(u.created_at),
        <ResetPasswordButton key="p" userId={u.id} userName={u.full_name} />,
      ],
    };
  };
  const accounts = (list: AppUser[]) => (
    <Panel>
      <LiveTable per={25} search="Search name, email or startup" columns={COLUMNS} rows={list.map(row)} empty="No accounts match" />
    </Panel>
  );

  const how = (
    <Panel title="Founder account provisioning">
      <div className="max-w-[80ch]">
        <p>
          Founder logins are provisioned by a trusted server-side script that creates a Supabase Auth user per startup and
          inserts a matching <code className="sh">app_users</code> row (role <code className="sh">founder</code>, linked to
          the startup). It is <strong>additive only</strong> — it never modifies or deletes existing startups, investors, or
          rows.
        </p>
        <ul className="my-3 !list-disc space-y-1 !pl-5">
          <li>Login ID = the startup&apos;s numeric id.</li>
          <li>Initial password = a one-time activation code the founder must change on first login.</li>
          <li>Idempotent: re-running skips startups that already have an account.</li>
        </ul>
        <Note tone="warn">
          Not run automatically. Execute <code className="sh">npm run provision:founders</code> after you confirm, so no
          accounts are created without your approval.
        </Note>
      </div>
    </Panel>
  );

  return (
    <>
      <PageHead title="Users & access" sub="Accounts in app_users, mapped to Supabase Auth" />
      <div className="tiles">
        <StatTile
          label="App users"
          value={users.length}
          detail={`${users.filter((u) => u.active).length} active`}
          icon={<Users className="ic" aria-hidden />}
        />
        <StatTile
          label="Founder accounts"
          value={`${founders.length} / ${kpis.startupsTotal}`}
          detail="Provisioned vs. total startups"
          icon={<Building2 className="ic" aria-hidden />}
          extra={kpis.startupsTotal ? <Ring pct={Math.min(100, pct)} text={`${pct}%`} size={54} /> : null}
        />
        <StatTile
          label="Team / admin accounts"
          value={admins.length}
          detail="Owners and team members"
          icon={<ShieldCheck className="ic" aria-hidden />}
        />
      </div>
      <Tabs
        className="mt-4"
        label="Users & access"
        items={[
          { key: "all", label: "All accounts", count: users.length, content: accounts(users) },
          { key: "team", label: "Team", count: admins.length, content: accounts(admins) },
          {
            key: "access",
            label: "Team access",
            count: team?.filter((m) => m.hasLogin && m.active).length,
            content: team ? (
              <TeamAccessPanel members={team} canManage={can(access, "admins.manage")} meId={access.memberId} />
            ) : (
              <Note tone="warn">Couldn&apos;t read the team. Reload to try again.</Note>
            ),
          },
          { key: "founders", label: "Founders", count: founders.length, content: accounts(founders) },
          { key: "how", label: "How founder logins are made", content: how },
        ]}
      />
    </>
  );
}
