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
    <div className="space-y-4">
      <div className="rounded-2xl border border-navy-100/80 bg-white px-5 pt-4 shadow-soft">
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-semibold text-navy-900">CRM</h1>
            <p className="text-xs text-navy-500" data-refreshed>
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
          </div>
          <span
            data-pause-copy
            title="The copy of CONFIG!B19 from the last refresh. The live switch is still the cell in the Pilot sheet."
            className={`rounded-full px-2.5 py-1 text-xs font-medium ${paused ? "bg-red-100 text-red-700" : "bg-emerald-100 text-emerald-700"}`}
          >
            {paused === null ? "Pause: not loaded" : `${paused ? "Sharing paused" : "Sharing on"}${editing ? "" : " (sheet copy)"}`}
          </span>
          <form action="/admin/crm/search" className="flex w-full items-center gap-2 sm:w-72">
            <label className="relative flex-1">
              <span className="sr-only">Search the CRM</span>
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-navy-400" />
              <input
                name="q"
                placeholder="Search startups, investors, deals…"
                className="w-full rounded-lg border border-navy-200 py-2 pl-8 pr-3 text-sm outline-none focus:border-navy-500"
              />
            </label>
          </form>
        </div>
        <div className="mt-3">
          <CrmTabs />
        </div>
      </div>
      {children}
    </div>
  );
}
