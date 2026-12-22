import { notFound } from "next/navigation";
import { Ring } from "@/client/components/admin/charts/marks";
import { MisFiles } from "@/client/components/admin/mis-files";
import { ProfileAnswers } from "@/client/components/admin/profile-answers";
import { Note, PageHead, Panel } from "@/client/components/admin/ui/kit";
import { Tabs } from "@/client/components/admin/ui/tabs";
import { Badge } from "@/client/components/ui/badge";
import { requireAdmin } from "@/server/auth/session";
import { getProfileForReview } from "@/server/data/admin";
import { listMisFiles } from "@/server/data/mis";
import { profileProgress } from "@/shared/lib/profile-fields";
import { formatDateTime } from "@/shared/lib/utils";
import { PROFILE_STATUS_META } from "../status";
import { ReviewActions } from "./review-actions";

export const dynamic = "force-dynamic";

export default async function AdminProfileReview({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireAdmin();
  const { id } = await params;
  const startupId = Number(id);
  if (!Number.isInteger(startupId) || startupId <= 0) notFound();
  const [{ startup, profile }, mis] = await Promise.all([getProfileForReview(startupId), listMisFiles(startupId)]);
  if (!profile) notFound();

  const meta = PROFILE_STATUS_META[profile.status];
  const progress = profileProgress(startup, profile.answers);

  return (
    <>
      <PageHead
        back={{ href: "/admin/profiles", label: "All profile reviews" }}
        title={startup?.name ?? `Startup #${startupId}`}
        badges={<Badge tone={meta.tone}>{meta.label}</Badge>}
        sub={
          <>
            Submitted {formatDateTime(profile.submitted_at)} · last updated {formatDateTime(profile.updated_at)} · {progress.done} of {progress.total} details
            complete
            {profile.reviewed_at ? ` · last reviewed ${formatDateTime(profile.reviewed_at)} by ${profile.reviewed_by_email ?? "team"}` : ""}
          </>
        }
        actions={
          <div className="row">
            <a href={`/admin/startups/${startupId}/founder-details`} className="btn" data-founder-details-link>
              Edit founder details
            </a>
            <a href={`/admin/startups/${startupId}`} className="btn">
              Open startup record
            </a>
          </div>
        }
      />
      <div className="g">
        <div className="c8">
          <Tabs
            label="Profile review"
            items={[
              { key: "answers", label: "Answers", count: progress.done, content: <ProfileAnswers startup={startup} answers={profile.answers} /> },
              {
                key: "mis",
                label: "MIS from the founder",
                count: mis.files.length,
                content: (
                  <Panel title="MIS from the founder" sub="Uploaded from Complete Profile. These don't wait for review.">
                    <MisFiles files={mis.files} ready={mis.ready} />
                  </Panel>
                ),
              },
            ]}
          />
        </div>
        <div className="c4 max-[1180px]:!col-span-12 min-[1181px]:sticky min-[1181px]:top-[76px]">
          <Panel
            title="Decision"
            sub="Approving keeps this as the founder's reviewed profile. It does not change the startup record or the Pilot sheet."
            right={<Ring pct={progress.pct} text={`${progress.done}/${progress.total}`} size={64} />}
          >
            {profile.review_note ? <Note tone="warn">Last note: “{profile.review_note}”</Note> : null}
            <ReviewActions startupId={startupId} status={profile.status} />
          </Panel>
        </div>
      </div>
    </>
  );
}
