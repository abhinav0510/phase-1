import { requireAdmin } from "@/server/auth/session";
import { AdminShell } from "@/client/components/admin/shell";
import { ADMIN_MENU } from "@/client/components/layout/nav";
import { getAdminNavCounts } from "@/server/data/admin";
import { getAnnouncementsForUser } from "@/server/data/notifications";
import { canChangeAnything, teamAccessOrViewOnly } from "@/server/auth/team-access";
import "./admin.css";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Protects this layout only. Next.js renders a page alongside its layout, so every
  // admin page must call requireAdmin() itself before it loads any data.
  const session = await requireAdmin();
  const [announcements, counts, access] = await Promise.all([
    getAnnouncementsForUser(session.authId, "team"),
    getAdminNavCounts(),
    teamAccessOrViewOnly(session.authId),
  ]);
  return (
    <AdminShell
      menu={ADMIN_MENU}
      counts={counts}
      userName={session.appUser?.full_name ?? null}
      userEmail={session.email}
      announcements={announcements}
    >
      {canChangeAnything(access) ? null : (
        <p className="adm-viewonly" role="status" data-view-only>
          Your access is <b>view only</b>: you can see everything here but can&apos;t change anything. Ask the super admin
          if you need to make changes.
        </p>
      )}
      {children}
    </AdminShell>
  );
}
