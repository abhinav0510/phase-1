import { SheetTag, ist } from "@/client/components/admin/crm/ui";
import { Empty, Note, Panel } from "@/client/components/admin/ui/kit";
import { Table, THead, TH, TBody, TR, TD } from "@/client/components/admin/ui/table";
import { Tabs } from "@/client/components/admin/ui/tabs";
import { Badge } from "@/client/components/ui/badge";
import { requireAdmin } from "@/server/auth/session";
import { getCrmEditAccess, getCrmSettingEditor, getCrmSettings } from "@/server/data/admin";
import { STEP_LABEL } from "@/shared/lib/deal-timeline";
import { History, SettingsEditor } from "../edit";

export const dynamic = "force-dynamic";

/** Plain-words names for the CONFIG keys the team looks at most. Anything else shows its key. */
const CONFIG_LABEL: Record<string, string> = {
  global_pause: "Global pause",
  daily_new_sends_per_mailbox: "New investors per mailbox per day",
  daily_total_cap_per_mailbox: "Total emails per mailbox per day",
  safe_ceiling_per_mailbox: "Safety ceiling per mailbox",
  send_window: "Send window",
  send_gap_seconds: "Gap between emails (seconds)",
  followup_gaps_days: "Days between follow-ups",
  max_followups: "Follow-ups per deal",
  investor_lock_days: "Days an investor is locked after a send",
  onboarding_daily_caps: "Onboarding caps per mailbox",
  fx_usd_inr: "USD to INR rate",
  manual_startups: "Startups sent by hand",
};

function show(key: string, v: unknown): string {
  if (key === "send_window" && v && typeof v === "object") {
    const w = v as { start?: string; end?: string; days?: number[]; tz?: string };
    const names = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    return `${w.start ?? "?"}–${w.end ?? "?"} ${w.tz === "Asia/Kolkata" ? "IST" : (w.tz ?? "")}, ${(w.days ?? []).map((d) => names[d % 7]).join(" ")}`;
  }
  if (Array.isArray(v)) return v.join(", ");
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (v && typeof v === "object") return Object.entries(v).map(([k, x]) => `${k} ${x}`).join(" · ");
  return v === null || v === undefined || v === "" ? "—" : String(v);
}

const REPLACES: [string, string][] = [
  ["Deals", "PIPELINE"],
  ["Startups", "STARTUPS + STARTUP_PROFILE + Founders Info"],
  ["Investors", "INVESTORS + INVESTOR_CRITERIA"],
  ["Follow-ups", "FOLLOWUP_DIARY and the deals' next actions"],
  ["Deal Ops", "DEAL_OPS"],
  ["Settings", "CONFIG + TEMPLATES"],
];

/** CRM Settings (sheet: CONFIG + TEMPLATES): what the senders run with, read-only. */
export default async function CrmSettingsPage() {
  const session = await requireAdmin();
  const [{ config, workflows, templates }, access] = await Promise.all([getCrmSettings(), getCrmEditAccess(session.authId)]);
  const editor = access.on ? await getCrmSettingEditor() : null;
  const pause = config.find((c) => c.key === "global_pause");
  const paused = pause?.value === true || pause?.value === "true";
  const ordered = [
    ...Object.keys(CONFIG_LABEL).map((k) => config.find((c) => c.key === k)).filter((c): c is (typeof config)[number] => !!c),
    ...config.filter((c) => !(c.key in CONFIG_LABEL)),
  ].filter((c) => c.key !== "global_pause");

  const rowLabels = editor ? Object.fromEntries(editor.rows.map((r) => [r.key, r.label])) : {};

  const settings = editor ? (
    <Panel title="Settings" sub="Changes save to the database and the sheet copy; the workflows use them from their next run" right={<SheetTag>CONFIG</SheetTag>}>
      {editor.rows.length > 0 ? <SettingsEditor rows={editor.rows} access={access} names={editor.names} /> : <Empty title="The settings couldn't be loaded" message="Reload the page to try again." />}
    </Panel>
  ) : (
    <Panel title="Deal sharing pause" right={<SheetTag>CONFIG!B19</SheetTag>}>
      <div data-pause-setting className="row">
        <Badge tone={pause ? (paused ? "red" : "green") : "gray"}>{pause ? (paused ? "Paused" : "Sharing on") : "Not loaded"}</Badge>
        <span>in the database copy{pause?.updated_at ? `, as of ${ist(pause.updated_at)} IST` : ""}.</span>
      </div>
      <p className="sub" style={{ marginTop: 10, maxWidth: "80ch" }}>
        The switch the senders obey today is still cell B19 on the CONFIG tab of the Pilot sheet. To pause or resume sharing, change
        that cell; this page shows the copy after the next refresh. The switch moves here when the senders read the database.
      </p>
    </Panel>
  );

  const rules = (
    <Panel title="Sending rules" sub="As copied from CONFIG at the last refresh" right={<SheetTag>CONFIG</SheetTag>}>
      {ordered.length === 0 ? (
        <Empty title="CONFIG isn't loaded yet" />
      ) : (
        <Table>
          <THead>
            <tr>
              <TH>Setting</TH>
              <TH>Value</TH>
            </tr>
          </THead>
          <TBody>
            {ordered.map((c) => (
              <TR key={c.key}>
                <TD>
                  <span className="nm">{CONFIG_LABEL[c.key] ?? c.key}</span>
                  {c.description ? <small>{c.description}</small> : null}
                </TD>
                <TD>
                  <span style={{ display: "block", maxWidth: 520, overflowWrap: "anywhere" }}>{show(c.key, c.value)}</span>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </Panel>
  );

  const emailTemplates = (
    <Panel title="Email templates" sub="The first email and follow-ups the senders use" right={<SheetTag>TEMPLATES</SheetTag>}>
      {templates.length === 0 ? (
        <Empty title="No templates loaded yet" />
      ) : (
        <Table>
          <THead>
            <tr>
              <TH>Template</TH>
              <TH>Subject</TH>
              <TH className="nu">Version</TH>
            </tr>
          </THead>
          <TBody>
            {templates.map((t) => (
              <TR key={t.key}>
                <TD>
                  <span className="nm">{t.key}</span>
                  {STEP_LABEL[t.key] ? <small>{STEP_LABEL[t.key]}</small> : null}
                </TD>
                <TD>{t.subject ?? "—"}</TD>
                <TD className="nu">{t.version ?? "—"}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </Panel>
  );

  const flows = (
    <Panel title="Workflows" sub="Which automations are switched on">
      <Table>
        <THead>
          <tr>
            <TH>Workflow</TH>
            <TH>State</TH>
            <TH>Schedule</TH>
          </tr>
        </THead>
        <TBody>
          {workflows.map((w) => (
            <TR key={w.workflow}>
              <TD>
                <span className="nm">{w.label ?? w.workflow}</span>
                {w.paused_reason ? <small>{w.paused_reason}</small> : null}
              </TD>
              <TD>
                <Badge tone={w.enabled ? "green" : "amber"}>{w.enabled ? "on" : "off"}</Badge>
              </TD>
              <TD>{w.schedule_note ?? "—"}</TD>
            </TR>
          ))}
        </TBody>
      </Table>
    </Panel>
  );

  const about = (
    <Panel title="What this CRM shows" sub="Each tab and the Pilot sheet tabs it comes from">
      <ul data-replaces>
        {REPLACES.map(([tab, sheet]) => (
          <li key={tab} className="li">
            <div>
              <b>{tab}</b>
            </div>
            <span className="sh" style={{ whiteSpace: "normal" }}>
              ← {sheet}
            </span>
          </li>
        ))}
      </ul>
      <Note>
        {access.on
          ? "Settings, startups, investors and deals can be edited here; changes reach the workflows through the database copy of the sheet."
          : "Read-only for now. Editing switches on when the workflows read the database instead of the sheet."}
      </Note>
    </Panel>
  );

  return (
    <>
      <h2 className="sr-only">Settings</h2>
      <Tabs
        label="CRM settings"
        items={[
          { key: "settings", label: "Settings", content: settings },
          { key: "rules", label: "Sending rules", content: rules },
          { key: "templates", label: "Email templates", count: templates.length, content: emailTemplates },
          workflows.length > 0 && { key: "workflows", label: "Workflows", count: workflows.length, content: flows },
          editor && {
            key: "changes",
            label: "Recent changes",
            count: editor.history.length,
            content: (
              <Panel title="Recent setting changes">
                <History entries={editor.history} rowLabels={rowLabels} />
              </Panel>
            ),
          },
          { key: "about", label: "What this CRM shows", content: about },
        ]}
      />
    </>
  );
}
