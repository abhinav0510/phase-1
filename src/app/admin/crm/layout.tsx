import { Search } from "lucide-react";
import { CrmTabs } from "@/client/components/admin/crm/tabs";
import { ist } from "@/client/components/admin/crm/ui";
import { requireAdmin } from "@/server/auth/session";
import { getCrmFrame } from "@/server/data/admin";

/**
 * The read-only CRM (DELIVERY-PHASES Phase 3), laid out as the agreed walkthrough design: one tab per
 * group of Pilot sheet tabs, one search box across them, and a panel that slides in for a row. Every
 * page under here still calls requireAdmin() itself.
 */
export default async function CrmLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();
  const { refreshedAt, paused, editing } = await getCrmFrame();
  return (
    <>
      <div className="crmbar">
        <h1>CRM</h1>
        <p data-refreshed>
          {editing ? (
            <>Editing on. Changes saved here reach the workflows on their next run.</>
          ) : (
            <>
              Read-only.{" "}
              {refreshedAt
                ? `Database as of ${ist(refreshedAt.at)} IST (${refreshedAt.how === "nightly" ? "nightly refresh" : "last reload"}).`
                : "Not loaded from the sheet yet."}{" "}
              Changes are still made in the Pilot sheet; they show here after the next refresh.
            </>
          )}
        </p>
        <span
          data-pause-copy
          title="The copy of CONFIG!B19 from the last refresh. The live switch is still the cell in the Pilot sheet."
          className={`b ${paused ? "red" : "green"}`}
        >
          {paused === null ? "Pause: not loaded" : `${paused ? "Sharing paused" : "Sharing on"}${editing ? "" : " (sheet copy)"}`}
        </span>
        <form action="/admin/crm/search" role="search">
          <label>
            <span className="sr-only">Search the CRM</span>
            <Search className="ic" aria-hidden />
            <input name="q" type="search" placeholder="Search startups, investors, deals…" />
          </label>
        </form>
      </div>
      <CrmTabs />
      {children}
    </>
  );
}
