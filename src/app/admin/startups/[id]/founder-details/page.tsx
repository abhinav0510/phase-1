import { notFound } from "next/navigation";
import { Note, PageHead } from "@/client/components/admin/ui/kit";
import { Tabs } from "@/client/components/admin/ui/tabs";
import { FiguresEditor } from "@/app/(founder)/financials/_components/figures-editor";
import { requireAdmin } from "@/server/auth/session";
import { getCrmEditAccess, getProfileForReview } from "@/server/data/admin";
import { getFinancials } from "@/server/data/financials";
import { editorPeriods } from "@/shared/lib/figures-due";
import type { Answers } from "@/shared/lib/profile-fields";
import { teamSaveFigures } from "./actions";
import { FounderProfileEdit } from "./profile-edit";

export const dynamic = "force-dynamic";

/** How many past months the team can correct (founders are asked for four). */
const TEAM_MONTHS = 24;

/**
 * Edit founder details: the team corrects anything a founder entered in the portal (every
 * My Profile answer, and the monthly and yearly figures). Saves have the same effect as the
 * founder's own. Needs the "Edit records" permission; everyone else on the team can view.
 */
export default async function FounderDetailsEdit({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const session = await requireAdmin();
  const { id } = await params;
  const { tab } = await searchParams;
  const startupId = Number(id);
  if (!Number.isInteger(startupId) || startupId <= 0) notFound();
  const [{ startup, profile }, fin, access] = await Promise.all([getProfileForReview(startupId), getFinancials(startupId), getCrmEditAccess(session.authId)]);
  if (!startup) notFound();
  const canEdit = access.records;

  return (
    <>
      <PageHead
        back={{ href: `/admin/startups/${startupId}`, label: startup.name ?? `Startup #${startupId}` }}
        title="Edit founder details"
        sub={`Everything ${startup.name ?? "this startup"}'s founder entered in the portal. A save here works like the founder's own: it shows in every portal and goes to the sheet, and the change is logged under your name.`}
        actions={
          profile ? (
            <a href={`/admin/profiles/${startupId}`} className="btn s">
              Profile review
            </a>
          ) : null
        }
      />
      {!profile ? <Note>The founder hasn&apos;t saved their profile yet. Anything you fill in here starts it for them as a draft.</Note> : null}
      <Tabs
        label="Founder details"
        initial={tab === "figures" ? "figures" : "profile"}
        items={[
          {
            key: "profile",
            label: "Profile answers",
            content: (
              <FounderProfileEdit
                startupId={startupId}
                initial={(profile?.answers ?? {}) as Answers}
                updatedAt={profile?.updated_at ?? null}
                canEdit={canEdit}
              />
            ),
          },
          {
            key: "figures",
            label: "Monthly and yearly figures",
            content: canEdit ? (
              <FiguresEditor
                team
                months={fin.months}
                years={fin.years}
                periods={editorPeriods(fin, new Date(), TEAM_MONTHS)}
                ready={fin.ready}
                save={teamSaveFigures.bind(null, startupId)}
              />
            ) : (
              <Note>You can see the figures on the startup record. The super admin can give you the &quot;Edit records&quot; permission to change them.</Note>
            ),
          },
        ]}
      />
    </>
  );
}
