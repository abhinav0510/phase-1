import { Panel } from "@/client/components/admin/ui/kit";
import { requireAdmin } from "@/server/auth/session";
import { getCrmEditAccess, getCrmRecordEdit } from "@/server/data/admin";
import { BUSINESS_MODEL_CODES, SECTORS, STAGES } from "@/shared/lib/sector-taxonomy";
import { BackLink } from "../../back-link";
import { OnboardForm } from "./form";

export const dynamic = "force-dynamic";

/** Onboard a new startup: everything WF1 and WF2 need, then the founder's login (shown once). */
export default async function OnboardStartupPage() {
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
  const { team } = await getCrmRecordEdit("startups", "0", true);
  return (
    <>
      {back}
      <OnboardForm
        team={team}
        sectors={SECTORS.map((s) => ({ code: s.code, label: s.label, group: s.group }))}
        stages={STAGES}
        models={BUSINESS_MODEL_CODES}
      />
    </>
  );
}
