import { ChartCard } from "@/client/components/admin/charts/chart";
import { PageHead, Panel } from "@/client/components/admin/ui/kit";
import { LiveTable } from "@/client/components/admin/ui/live-table";
import { Tabs } from "@/client/components/admin/ui/tabs";
import { Badge } from "@/client/components/ui/badge";
import { requireAdmin } from "@/server/auth/session";
import { listNames, listPortalAccess, listUnlinkedConclusions, listUnresolvedEngagements } from "@/server/data/admin";
import { formatDateTime } from "@/shared/lib/utils";
import { addLoginEmail, grantAccess, linkConclusion, removeLoginEmail, revokeAccess } from "./actions";
import { GrantForm } from "./grant-form";
import { SaveForm } from "./save-form";

export const dynamic = "force-dynamic";

/**
 * Investor portal access (clauses 2.1, 2.11, 2.12): who has access and how they
 * got it, engaged replies that need a hand grant, and Fireflies records that
 * couldn't be tied to a meeting.
 */
export default async function AdminPortalAccess() {
  await requireAdmin();
  const [{ rows, ready }, unresolved, unlinked, investors, startups] = await Promise.all([
    listPortalAccess(),
    listUnresolvedEngagements(),
    listUnlinkedConclusions(),
    listNames("investors"),
    listNames("startups"),
  ]);
  const held = new Map(rows.map((r) => [r.investor_id, r.revoked_at ? "access revoked" : "access open"]));
  const accessNote = (id: number) => held.get(id);
  const open = rows.filter((r) => !r.revoked_at);
  const steps = [
    { label: "Access open", value: open.length, color: "#0a5a98" },
    { label: "Invite sent", value: open.filter((r) => r.invite_status === "sent").length, color: "#1f84c9" },
    { label: "Signed in", value: open.filter((r) => r.signed_in).length, color: "#3c8f2d" },
  ];

  const access = (
    <>
      <div className="g eq">
        <ChartCard
          className="c5 max-[1180px]:!col-span-12"
          title="From access to first sign-in"
          sub="Investors whose access is open now"
          spec={{ type: "funnel", h: 180, rows: steps }}
          figures={{ head: ["Step", "Investors"], rows: steps.map((s) => [s.label, s.value]) }}
          empty={open.length ? null : "No open access to show yet."}
        />
        <Panel
          className="c7"
          title="Grant access by hand"
          sub="For an engaged reply the system couldn't tie to an investor, or to re-open a revoked one."
        >
          <GrantForm
            investors={investors?.map((i) => ({ key: String(i.id), name: i.name, note: accessNote(i.id) ?? `ID ${i.id}` })) ?? null}
            startups={startups?.map((x) => ({ key: String(x.id), name: x.name, note: x.note })) ?? null}
          />
        </Panel>
      </div>
      <Panel title="Investors with portal access" sub={`${open.length} open · ${rows.filter((r) => r.signed_in).length} signed in`}>
        <LiveTable
          search={rows.length > 10 ? "Search investor, startup or email" : undefined}
          columns={[
            { label: "Investor", sort: true },
            { label: "Opened by", sort: true },
            { label: "Startup", sort: true },
            { label: "Invite", sort: true },
            { label: "First sign-in", sort: true, className: "nw1" },
            { label: "Extra login emails" },
            { label: "Status", sort: true },
          ]}
          rows={rows.map((r) => ({
            key: String(r.investor_id),
            text: [r.investor_name, r.investor_id, r.startup_name, ...(r.login_emails ?? [])].filter(Boolean).join(" "),
            sort: [r.investor_name, r.granted_at, r.startup_name, r.invite_status, r.first_signin_at, null, r.revoked_at ? "revoked" : "open"],
            cells: [
              <div key="i">
                <span className="nm">{r.investor_name}</span>
                <small>ID {r.investor_id}</small>
              </div>,
              <div key="o">
                {r.granted_via}
                <small className="whitespace-nowrap">{formatDateTime(r.granted_at)}</small>
              </div>,
              r.startup_id && r.startup_name ? (
                <a key="s" className="nm" href={`/admin/startups/${r.startup_id}`}>
                  {r.startup_name}
                </a>
              ) : (
                r.startup_name
              ),
              r.invite_status === "sent" ? (
                <Badge key="v" tone="green">
                  sent
                </Badge>
              ) : (
                <Badge key="v" tone="amber">
                  pending
                </Badge>
              ),
              r.first_signin_at ? formatDateTime(r.first_signin_at) : null,
              <div key="e" className="space-y-1">
                {(r.login_emails ?? []).map((e) => (
                  <SaveForm key={e} action={removeLoginEmail} className="flex items-center gap-2 whitespace-nowrap text-[13.5px]">
                    <input type="hidden" name="investorId" value={r.investor_id} />
                    <input type="hidden" name="email" value={e} />
                    {e}
                    <button type="submit" className="bad hover:underline" aria-label={`Remove ${e}`}>
                      remove
                    </button>
                  </SaveForm>
                ))}
                <SaveForm action={addLoginEmail} className="flex gap-1.5">
                  <input type="hidden" name="investorId" value={r.investor_id} />
                  <input
                    name="email"
                    type="email"
                    placeholder="name@gmail.com"
                    aria-label="Extra login email"
                    className="!min-h-[32px] w-[160px] !py-0.5"
                  />
                  <button type="submit" className="btn s">
                    Add
                  </button>
                </SaveForm>
              </div>,
              r.revoked_at ? (
                <SaveForm key="a" action={grantAccess} className="flex items-center gap-2">
                  <input type="hidden" name="investorId" value={r.investor_id} />
                  <Badge tone="red">revoked</Badge>
                  <button type="submit" className="btn s">
                    Re-open
                  </button>
                </SaveForm>
              ) : (
                <SaveForm key="a" action={revokeAccess} className="flex items-center gap-2">
                  <input type="hidden" name="investorId" value={r.investor_id} />
                  <Badge tone="green">open</Badge>
                  <button type="submit" className="btn s r">
                    Revoke
                  </button>
                </SaveForm>
              ),
            ],
          }))}
          empty={
            !ready ? (
              <>
                <b>Access table not created yet</b>
                Run MIGRATIONS/011-investor-portal-access.sql in Supabase.
              </>
            ) : (
              <>
                <b>No investor has access yet</b>
                Access opens when a reply asks for documents or a meeting is fixed.
              </>
            )
          }
        />
      </Panel>
    </>
  );

  const review = (
    <Panel
      title="Engaged replies to review"
      sub="Documents requested or a meeting fixed, but the investor or startup couldn't be identified. Grant by hand on the first tab."
    >
      <LiveTable
        columns={[
          { label: "Deal", sort: true },
          { label: "Investor (as written)", sort: true },
          { label: "Startup (as written)", sort: true },
          { label: "Reply", sort: true },
        ]}
        rows={unresolved.map((u, i) => ({
          key: `${u.deal_id}-${i}`,
          sort: [u.deal_id, u.investor_name, u.startup_name, u.via],
          cells: [
            u.deal_id,
            u.investor_name,
            u.startup_name,
            <Badge key="v" tone="blue">
              {u.via}
            </Badge>,
          ],
        }))}
        empty={<b>Nothing to review</b>}
      />
    </Panel>
  );

  const fireflies = (
    <Panel title="Fireflies records not linked to a meeting" sub={`Enter the meeting ID from Meetings to link one by hand.${unlinked.length === 200 ? " Showing the latest 200." : ""}`}>
      <LiveTable
        columns={[
          { label: "Call", sort: true },
          { label: "When", sort: true, className: "nw1" },
          { label: "Guessed startup / investor" },
          { label: "Conclusion" },
          { label: "Link" },
        ]}
        rows={unlinked.map((c) => ({
          key: c.ff_id,
          sort: [c.title ?? c.ff_id, c.meeting_date, null, null, null],
          cells: [
            <span key="t" className="nm">
              {c.title ?? c.ff_id}
            </span>,
            formatDateTime(c.meeting_date),
            [c.startup_guess, c.investor_guess].filter(Boolean).join(" / ") || null,
            <span key="o" className="line-clamp-3 min-w-[220px]" title={c.overview ?? undefined}>
              {c.overview ?? "—"}
            </span>,
            <SaveForm key="l" action={linkConclusion} className="flex gap-1.5">
              <input type="hidden" name="ffId" value={c.ff_id} />
              <input
                name="meetingId"
                inputMode="numeric"
                placeholder="Meeting ID"
                aria-label="Meeting ID"
                className="!min-h-[32px] w-[110px] !py-0.5"
              />
              <button type="submit" className="btn s">
                Link
              </button>
            </SaveForm>,
          ],
        }))}
        empty={<b>Every Fireflies record is linked</b>}
      />
    </Panel>
  );

  return (
    <>
      <PageHead title="Investor access" sub="Which investors can sign in to the investor portal." />
      <Tabs
        label="Investor access"
        items={[
          { key: "access", label: "Investors with access", count: rows.length, content: access },
          { key: "review", label: "Replies to review", count: unresolved.length, content: review },
          { key: "fireflies", label: "Fireflies records", count: unlinked.length, content: fireflies },
        ]}
      />
    </>
  );
}
