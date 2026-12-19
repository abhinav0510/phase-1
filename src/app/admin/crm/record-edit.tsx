import { Section } from "@/client/components/admin/crm/ui";
import { getCrmEditAccess, getCrmRecordEdit } from "@/server/data/admin";
import { CreateLoginButton, DealEdit, History, InvestorEdit, StartupEdit } from "./edit";

/**
 * The edit box and change history at the foot of a CRM panel. Shows nothing until editing is
 * switched on (app_config crm_editing) and the person may edit records; the history shows once
 * editing is on.
 */
type Props = { boxed?: boolean } & (
  | { kind: "startup"; authId: string; id: number; version: number; current: React.ComponentProps<typeof StartupEdit>["current"] }
  | { kind: "investor"; authId: string; id: number; version: number; current: React.ComponentProps<typeof InvestorEdit>["current"] }
  | { kind: "deal"; authId: string; id: number; code: string; version: number; current: React.ComponentProps<typeof DealEdit>["current"] }
);

export async function RecordEdit(p: Props) {
  const access = await getCrmEditAccess(p.authId);
  if (!access.on) return null;
  const table = p.kind === "startup" ? "startups" : p.kind === "investor" ? "investors" : "deals";
  const { history, team, hasLogin } = await getCrmRecordEdit(table, String(p.id), p.kind === "startup");
  const body = (
    <>
      {access.records ? (
        <div data-record-edit={p.kind}>
          {p.kind === "startup" ? <StartupEdit id={p.id} version={p.version} current={p.current} team={team} /> : null}
          {p.kind === "investor" ? <InvestorEdit id={p.id} version={p.version} current={p.current} /> : null}
          {p.kind === "deal" ? <DealEdit code={p.code} version={p.version} current={p.current} /> : null}
        </div>
      ) : null}
      {p.kind === "startup" && hasLogin === false && access.onboard ? (
        <Section title="Founder login">
          <p className="mb-2 text-sm text-navy-600">This startup has no founder login yet.</p>
          <CreateLoginButton startupId={p.id} />
        </Section>
      ) : null}
      <Section title="Change history">
        <History entries={history} />
      </Section>
    </>
  );
  return p.boxed ? <div className="space-y-3 rounded-xl border border-navy-200 bg-white p-5">{body}</div> : body;
}
