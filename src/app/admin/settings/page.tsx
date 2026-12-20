import Link from "next/link";
import { Kv, Note, PageHead, Panel } from "@/client/components/admin/ui/kit";
import { Tabs } from "@/client/components/admin/ui/tabs";
import { Badge } from "@/client/components/ui/badge";
import { requireAdmin } from "@/server/auth/session";
import { initials } from "@/shared/lib/utils";

export const dynamic = "force-dynamic";

export default async function AdminSettings() {
  const session = await requireAdmin();

  const account = (
    <Panel title="Account">
      <div className="row" style={{ gap: 18 }}>
        <span className="av" style={{ width: 56, height: 56, fontSize: 19 }} aria-hidden>
          {initials(session.appUser?.full_name ?? session.email)}
        </span>
        <div style={{ flex: 1 }}>
          <Kv
            items={[
              ["Name", session.appUser?.full_name],
              ["Email", session.email],
              ["Role", <Badge key="role" tone="violet">{session.appUser?.role ?? "—"}</Badge>],
            ]}
          />
        </div>
      </div>
    </Panel>
  );

  const tools = (
    <div className="g eq">
      <Panel className="c6" title="Founder dashboard numbers">
        <p>Compare each founder&apos;s dashboard numbers from the sheet and from the database before switching.</p>
        <div className="row" style={{ marginTop: 14 }}>
          <Link href="/admin/founder-numbers" className="btn p">
            Open the check
          </Link>
        </div>
      </Panel>
      <Panel className="c6" title="CRM">
        <p>
          Deals, startups, investors, follow-ups and settings from the database, laid out like the Pilot sheet tabs.
          Also in the left menu.
        </p>
        <div className="row" style={{ marginTop: 14 }}>
          <Link href="/admin/crm" className="btn p">
            Open the CRM
          </Link>
        </div>
      </Panel>
    </div>
  );

  const security = (
    <Panel title="Security">
      <p>
        Password changes and resets use Supabase Auth. Reset links are issued
        from the login screen.
      </p>
      <Note>
        The shared bootstrap admin password is a temporary Phase-1 convenience
        and should be rotated to per-user passwords before wider rollout.
      </Note>
    </Panel>
  );

  return (
    <>
      <PageHead title="Settings" sub="Your account and the panel's own settings." />
      <Tabs
        label="Settings"
        items={[
          { key: "account", label: "Account", content: account },
          { key: "tools", label: "Founder numbers & CRM", content: tools },
          { key: "security", label: "Security", content: security },
        ]}
      />
    </>
  );
}
