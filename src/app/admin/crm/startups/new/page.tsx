import { Panel } from "@/client/components/admin/ui/kit";
import { requireAdmin } from "@/server/auth/session";
import { getCrmEditAccess, getCrmRecordEdit, getStartupDraft } from "@/server/data/admin";
import { BUSINESS_MODEL_CODES, SECTORS, STAGES } from "@/shared/lib/sector-taxonomy";
import { BackLink } from "../../back-link";
import { OnboardForm } from "./form";

export const dynamic = "force-dynamic";

/**
 * Onboard a new startup: everything WF1 and WF2 need, then the founder's login (shown once).
 * With ?draft=<id>, continue a saved draft: anyone on the team may pick it up.
 */
export default async function OnboardStartupPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await requireAdmin();
  const access = await getCrmEditAccess(session.authId);
  const back = <BackLink href="/admin/crm/startups">Back to startups</BackLink>;
  if (!access.on || !access.onboard) {
    return (
      <>
        {back}
        <Panel title="Add a startup">
          <p data-onboard-off>
            {access.on
              ? "You need the onboarding permission to add startups. A super admin can grant it."
              : "Adding startups here switches on with the rest of CRM editing on the shift day. Until then, add the startup to the Pilot sheet."}
          </p>
        </Panel>
      </>
    );
  }
  const draftId = Number((await searchParams).draft);
  const [{ team }, draft] = await Promise.all([
    getCrmRecordEdit("startups", "0", true),
    Number.isInteger(draftId) && draftId > 0 ? getStartupDraft(draftId) : Promise.resolve(undefined),
  ]);
  return (
    <>
      {back}
      <OnboardForm
        // The form stays on screen when the draft is gone: right after "Create" it is gone because it was
        // used, and the form is showing the founder's one-time password, which must not be replaced.
        draft={draft && draft !== "failed" ? draft : null}
        missing={draft === null ? "gone" : draft === "failed" ? "failed" : null}
        team={team}
        sectors={SECTORS.map((s) => ({ code: s.code, label: s.label, group: s.group }))}
        stages={STAGES}
        models={BUSINESS_MODEL_CODES}
      />
    </>
  );
}
