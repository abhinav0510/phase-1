import { Panel } from "@/client/components/admin/ui/kit";
import type { TabItem } from "@/client/components/admin/ui/tabs";
import { getCrmEditAccess, getCrmRecordEdit } from "@/server/data/admin";
import { CreateLoginButton, DealEdit, History, InvestorEdit, StartupEdit } from "./edit";

type Props =
  | { kind: "startup"; authId: string; id: number; version: number; current: React.ComponentProps<typeof StartupEdit>["current"] }
  | { kind: "investor"; authId: string; id: number; version: number; current: React.ComponentProps<typeof InvestorEdit>["current"] }
  | { kind: "deal"; authId: string; id: number; code: string; version: number; current: React.ComponentProps<typeof DealEdit>["current"] };

/**
 * The Edit and change history tabs of a CRM record, and the "no founder login yet" card. Nothing until
 * editing is switched on (app_config crm_editing); Edit only for people who may edit records, the
 * history for everyone once editing is on.
 */
export async function recordTabs(p: Props, historyLabel = "History"): Promise<{ tabs: TabItem[]; login: React.ReactNode }> {
  const access = await getCrmEditAccess(p.authId);
  if (!access.on) return { tabs: [], login: null };
  const table = p.kind === "startup" ? "startups" : p.kind === "investor" ? "investors" : "deals";
  const { history, team, hasLogin } = await getCrmRecordEdit(table, String(p.id), p.kind === "startup");
  const tabs: TabItem[] = [];
  if (access.records) {
    tabs.push({
      key: "edit",
      label: "Edit",
      content: (
        <div data-record-edit={p.kind}>
          {p.kind === "startup" ? <StartupEdit id={p.id} version={p.version} current={p.current} team={team} /> : null}
          {p.kind === "investor" ? <InvestorEdit id={p.id} version={p.version} current={p.current} /> : null}
          {p.kind === "deal" ? <DealEdit code={p.code} version={p.version} current={p.current} /> : null}
        </div>
      ),
    });
  }
  tabs.push({
    key: "history",
    label: historyLabel,
    content: (
      <Panel title="Change history">
        <History entries={history} />
      </Panel>
    ),
  });
  const login =
    p.kind === "startup" && hasLogin === false && access.onboard ? (
      <Panel title="Founder login" sub="This startup has no founder login yet.">
        <CreateLoginButton startupId={p.id} />
      </Panel>
    ) : null;
  return { tabs, login };
}
