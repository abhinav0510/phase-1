import { Card, CardHeader, CardBody } from "@/client/components/admin/ui/card";
import { Table, THead, TH, TBody, TR, TD, EmptyState } from "@/client/components/admin/ui/table";
import { Badge } from "@/client/components/ui/badge";
import { SheetTag, ist } from "@/client/components/admin/crm/ui";
import { requireAdmin } from "@/server/auth/session";
import { getCrmEditAccess, getCrmSettingEditor, getCrmSettings } from "@/server/data/admin";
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

  return (
    <div className="space-y-4">
      <h2 className="sr-only">Settings</h2>
      {editor && editor.rows.length > 0 ? (
        <>
          <Card>
            <CardHeader
              title="Settings"
              subtitle="Changes save to the database and the sheet copy; the workflows use them from their next run"
              action={<SheetTag>CONFIG</SheetTag>}
            />
            <CardBody className="p-0">
              <SettingsEditor rows={editor.rows} access={access} />
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Recent setting changes" />
            <CardBody>
              <History entries={editor.history} rowLabels={Object.fromEntries(editor.rows.map((r) => [r.key, r.label]))} />
            </CardBody>
          </Card>
        </>
      ) : null}

      {editor ? null : (
      <Card>
        <CardHeader title="Deal sharing pause" action={<SheetTag>CONFIG!B19</SheetTag>} />
        <CardBody className="space-y-2 text-sm" >
          <div data-pause-setting className="flex items-center gap-2">
            <Badge tone={pause ? (paused ? "red" : "green") : "gray"}>{pause ? (paused ? "Paused" : "Sharing on") : "Not loaded"}</Badge>
            <span className="text-navy-600">in the database copy{pause?.updated_at ? `, as of ${ist(pause.updated_at)} IST` : ""}.</span>
          </div>
          <p className="text-navy-500">
            The switch the senders obey today is still cell B19 on the CONFIG tab of the Pilot sheet. To pause or resume sharing, change
            that cell; this page shows the copy after the next refresh. The switch moves here when the senders read the database.
          </p>
        </CardBody>
      </Card>

      )}

      <Card>
        <CardHeader title="Sending rules" subtitle="As copied from CONFIG at the last refresh" action={<SheetTag>CONFIG</SheetTag>} />
        <CardBody className="p-0">
          {ordered.length === 0 ? (
            <div className="p-5">
              <EmptyState title="CONFIG isn't loaded yet" />
            </div>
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
                      <div className="font-medium text-navy-800">{CONFIG_LABEL[c.key] ?? c.key}</div>
                      {c.description ? <div className="text-xs text-navy-500">{c.description}</div> : null}
                    </TD>
                    <TD className="text-navy-700">
                      <span className="block max-w-[420px] break-words">{show(c.key, c.value)}</span>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Email templates" subtitle="The first email and follow-ups the senders use" action={<SheetTag>TEMPLATES</SheetTag>} />
        <CardBody className="p-0">
          {templates.length === 0 ? (
            <div className="p-5">
              <EmptyState title="No templates loaded yet" />
            </div>
          ) : (
            <Table>
              <THead>
                <tr>
                  <TH>Template</TH>
                  <TH>Subject</TH>
                  <TH className="text-right">Version</TH>
                </tr>
              </THead>
              <TBody>
                {templates.map((t) => (
                  <TR key={t.key}>
                    <TD className="font-mono text-xs text-navy-700">{t.key}</TD>
                    <TD className="text-navy-700">{t.subject ?? "—"}</TD>
                    <TD className="text-right tabular-nums text-navy-500">{t.version ?? "—"}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </CardBody>
      </Card>

      {workflows.length > 0 ? (
        <Card>
          <CardHeader title="Workflows" subtitle="Which automations are switched on" />
          <CardBody className="p-0">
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
                    <TD className="font-medium text-navy-800">{w.label ?? w.workflow}</TD>
                    <TD>
                      <Badge tone={w.enabled ? "green" : "amber"}>{w.enabled ? "on" : "off"}</Badge>
                      {w.paused_reason ? <span className="ml-2 text-xs text-navy-500">{w.paused_reason}</span> : null}
                    </TD>
                    <TD className="text-navy-500">{w.schedule_note ?? "—"}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader title="What this CRM shows" subtitle="Each tab and the Pilot sheet tabs it comes from" />
        <CardBody>
          <ul className="space-y-1.5 text-sm" data-replaces>
            {REPLACES.map(([tab, sheet]) => (
              <li key={tab}>
                <span className="font-medium text-navy-800">{tab}</span> <span className="text-navy-400">←</span> <span className="text-navy-600">{sheet}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-navy-500">
            {access.on
              ? "Settings, startups, investors and deals can be edited here; changes reach the workflows through the database copy of the sheet."
              : "Read-only for now. Editing switches on when the workflows read the database instead of the sheet."}
          </p>
        </CardBody>
      </Card>
    </div>
  );
}
