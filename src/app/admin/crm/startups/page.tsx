import { ExternalLink, Plus, Search } from "lucide-react";
import { CrmDrawer } from "@/client/components/admin/crm/drawer";
import { Chips, Facts, Pager, SheetTag, crore, list, withParams } from "@/client/components/admin/crm/ui";
import { Empty, Note, Panel } from "@/client/components/admin/ui/kit";
import { Table, TBody, TD, TH, THead, TR } from "@/client/components/admin/ui/table";
import { Tabs } from "@/client/components/admin/ui/tabs";
import { Badge } from "@/client/components/ui/badge";
import { requireAdmin } from "@/server/auth/session";
import { getCrmEditAccess, getCrmStartup, getCrmStartups, getReplyShare, getStartupDrafts } from "@/server/data/admin";
import { leftInStep, leftToFill, ONBOARD_STEPS } from "@/shared/lib/startup-draft";
import { COL } from "@/shared/lib/chart-colors";
import { formatDate, formatDateTime } from "@/shared/lib/utils";
import { DealList, Numbers, RepliesSoFar } from "../deal-list";
import { recordTabs } from "../record-edit";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 48;
const PATH = "/admin/crm/startups";
const BUCKETS = ["HOT10", "A", "C", "UNASSIGNED"];
const LIFECYCLE: Record<string, [label: string, color: string]> = {
  active: ["Active", "#3c8f2d"],
  paused: ["Paused", "#f08c2e"],
  onboarding: ["Onboarding", "#1f84c9"],
};

/** CRM Startups (sheet: STARTUPS + STARTUP_PROFILE + Founders Info), read-only. */
export default async function CrmStartupsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await requireAdmin();
  const sp = await searchParams;
  const view = sp.view === "paused" || sp.view === "all" || sp.view === "onboarding" ? sp.view : "active";
  const page = Math.max(1, Number(sp.page ?? "1") || 1);
  const openId = sp.open ? Number(sp.open) : NaN;
  const [{ page: data, counts, owners }, open, access] = await Promise.all([
    getCrmStartups({ view, bucket: sp.bucket || undefined, owner: sp.owner || undefined, search: sp.q, page, pageSize: PAGE_SIZE }),
    Number.isInteger(openId) ? getCrmStartup(openId) : Promise.resolve(null),
    getCrmEditAccess(session.authId),
  ]);
  const [replies, drafts] = await Promise.all([
    getReplyShare(data.rows.map((s) => s.id)),
    access.on && access.onboard ? getStartupDrafts() : Promise.resolve([]),
  ]);
  // `panel` is the open tab of the side panel: a new or closed panel starts on its first tab again.
  const href = (changes: Record<string, string | undefined>) => withParams(PATH, sp, { open: undefined, panel: undefined, ...changes });
  const totalPages = Math.max(1, Math.ceil(data.total / PAGE_SIZE));

  return (
    <>
      <h2 className="sr-only">Startups</h2>
      <div className="row sp" style={{ marginBottom: 12 }}>
        <Chips
          current={view}
          options={[
            { key: "active", label: "Active", count: counts.active, href: href({ view: "active", page: undefined }) },
            { key: "paused", label: "Paused", count: counts.paused, href: href({ view: "paused", page: undefined }) },
            ...(counts.onboarding > 0 ? [{ key: "onboarding", label: "Onboarding", count: counts.onboarding, href: href({ view: "onboarding", page: undefined }) }] : []),
            { key: "all", label: "All", count: counts.all, href: href({ view: "all", page: undefined }) },
          ]}
        />
        {access.on && access.onboard ? (
          // A plain link (see the tab links): Next.js client navigation can drop clicks in the CRM.
          <a href={`${PATH}/new`} data-add-startup className="btn p">
            <Plus className="ic" aria-hidden />
            Add a startup
          </a>
        ) : null}
      </div>
      {drafts === null ? (
        <Note tone="warn" style={{ marginBottom: 12 }}>Couldn&apos;t read the drafts of new startups. Reload to try again.</Note>
      ) : drafts.length ? (
        <div data-drafts style={{ marginBottom: 14 }}>
          <Panel title={`Drafts of new startups (${drafts.length})`} sub="Saved part-way through Add a startup. Anyone on the team can open one and finish it.">
            <Table>
              <THead>
                <TR>
                  <TH>Startup</TH>
                  <TH>Founder</TH>
                  <TH>Filled in</TH>
                  <TH>Started by</TH>
                  <TH>Last saved</TH>
                  <TH />
                </TR>
              </THead>
              <TBody>
                {drafts.map((d) => {
                  const stepsDone = ONBOARD_STEPS.filter((_s, i) => !leftInStep(d.form, i)).length;
                  const left = leftToFill(d.form);
                  return (
                    <TR key={d.id} data-draft-row>
                      <TD>{d.form.name.trim() || <span className="sub">No name yet</span>}</TD>
                      <TD>{[d.form.founder_name, d.form.founder_email].filter((x) => x.trim()).join(" · ") || "—"}</TD>
                      <TD>
                        {stepsDone} of {ONBOARD_STEPS.length} steps
                        <small className="sub" style={{ display: "block" }}>{left ? `${left} field${left === 1 ? "" : "s"} left` : "Ready to create"}</small>
                      </TD>
                      <TD>{d.createdBy}</TD>
                      <TD>
                        {formatDateTime(d.updatedAt)}
                        <small className="sub" style={{ display: "block" }}>by {d.updatedBy}</small>
                      </TD>
                      <TD>
                        {/* A plain link, like the other CRM links. */}
                        <a className="btn" href={`${PATH}/new?draft=${d.id}`} data-continue-draft>
                          Continue
                        </a>
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          </Panel>
        </div>
      ) : null}
      <form className="filters" action={PATH}>
        <input type="hidden" name="view" value={view} />
        <label className="q">
          <span className="sr-only">Search</span>
          <Search className="ic" aria-hidden />
          <input name="q" defaultValue={sp.q ?? ""} placeholder="Startup name or sector…" />
        </label>
        <label className="row">
          Bucket
          <select name="bucket" defaultValue={sp.bucket ?? ""}>
            <option value="">Any</option>
            {BUCKETS.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </label>
        <label className="row">
          Owner
          <select name="owner" defaultValue={sp.owner ?? ""}>
            <option value="">Everyone</option>
            {owners.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        </label>
        <button className="btn p">Apply</button>
        <a href={PATH} className="btn">
          Reset
        </a>
        <span className="n">
          {data.total.toLocaleString("en-IN")} startup{data.total === 1 ? "" : "s"}
        </span>
      </form>
      {replies ? null : (
        <Note tone="warn" style={{ marginBottom: 12 }}>
          The reply bars couldn&apos;t be loaded. Reload the page to try again.
        </Note>
      )}
      {data.rows.length === 0 ? (
        <Empty title="No startups match" message="Try another view, bucket, owner or search." />
      ) : (
        <div className="deck" data-startup-cards>
          {data.rows.map((s) => {
            const r = replies?.get(s.id);
            const [life, dot] = LIFECYCLE[s.lifecycle_status ?? ""] ?? ["Not set", "#98a6bb"];
            return (
              <a key={s.id} href={href({ open: String(s.id) })} className={s.id === openId ? "sc on" : "sc"}>
                <span className="row sp" style={{ flexWrap: "nowrap", alignItems: "flex-start" }}>
                  <h3>{s.name}</h3>
                  {s.bucket ? <Badge tone={s.bucket === "HOT10" ? "red" : "gray"}>{s.bucket}</Badge> : null}
                </span>
                <p>{[s.sector, s.stage, s.ask_as_written ? `raising ${s.ask_as_written}` : null].filter(Boolean).join(" · ") || "—"}</p>
                <p>{s.owner_name ?? "No owner"}</p>
                {r ? (
                  <>
                    <span className="trk" style={{ height: 8, display: "block" }}>
                      <i style={{ width: `${r.shared ? (r.replied / r.shared) * 100 : 0}%`, background: COL[2], ...(r.replied ? {} : { minWidth: 0 }) }} />
                    </span>
                    <span className="sub">{r.shared ? `${r.replied.toLocaleString("en-IN")} of ${r.shared.toLocaleString("en-IN")} shared deals got a reply` : "No deals shared yet"}</span>
                  </>
                ) : null}
                <span className="row">
                  <span className="row" style={{ gap: 6 }}>
                    <i style={{ width: 9, height: 9, borderRadius: "50%", background: dot }} />
                    {life}
                  </span>
                  {s.status === "blocked" ? (
                    s.lifecycle_status === "onboarding" ? <Badge tone="gray">portal not open yet</Badge> : <Badge tone="red">blocked in portal</Badge>
                  ) : null}
                </span>
              </a>
            );
          })}
        </div>
      )}
      <Pager page={page} totalPages={totalPages} href={(p) => href({ page: String(p) })} />

      {open ? <StartupPanel d={open} closeHref={href({})} authId={session.authId} /> : null}
    </>
  );
}

async function StartupPanel({ d, closeHref, authId }: { d: NonNullable<Awaited<ReturnType<typeof getCrmStartup>>>; closeHref: string; authId: string }) {
  const s = d.startup;
  const p = d.profile;
  const n = d.summary;
  const { tabs, login } = await recordTabs({
    kind: "startup",
    authId,
    id: s.id,
    version: s.version ?? 1,
    current: { lifecycle_status: s.lifecycle_status, pause_reason: s.pause_reason, bucket: s.bucket, owner_id: s.owner_id ?? null, notes: s.notes, deck_link: d.deckLink },
  });

  const overview = (
    <>
      {s.lifecycle_status === "paused" && s.pause_reason ? <Note tone="warn" style={{ marginBottom: 12 }}>Paused: {s.pause_reason}</Note> : null}
      <Panel>
        <Facts
          items={[
            ["Owner", s.owner_name],
            ["Raising", s.ask_as_written ?? crore(s.raise_inr_cr)],
            ["Revenue", s.revenue_note],
            ["Runway", s.runway_months != null ? `${s.runway_months} months` : null],
            ["Mandate signed", formatDate(s.mandate_signed_on)],
            ["Mandate closed", s.mandate_closed_on ? formatDate(s.mandate_closed_on) : null],
            [
              "Pitch deck",
              d.deckLink && /^https?:\/\//i.test(d.deckLink) ? (
                <a href={d.deckLink} target="_blank" rel="noopener noreferrer" data-deck-link>
                  {d.deckLink}
                </a>
              ) : null,
            ],
          ]}
        />
      </Panel>
      {n ? (
        <>
          <h3 className="h3">Numbers</h3>
          <Numbers
            items={[
              ["Investors shared with", n.investors_shared_with],
              ["Active deals", n.active_deals],
              ["Replies", n.replies],
              ["Upcoming meetings", n.scheduled_meetings],
              ["Meetings held", n.meetings_held],
              ["Second meetings", n.second_meetings],
            ]}
          />
          <RepliesSoFar shared={n.investors_shared_with} replies={n.replies} />
        </>
      ) : null}
      <Panel title="Founders" right={<SheetTag>Founders Info</SheetTag>}>
        {d.contacts.length === 0 ? (
          <p className="sub">No founder contacts on file.</p>
        ) : (
          <ul data-panel-founders>
            {d.contacts.map((c, i) => (
              <li key={i} className="li">
                <div style={{ overflowWrap: "anywhere" }}>
                  <b>{c.founder_name ?? "—"}</b>
                  {c.email || c.phone ? <small>{[c.email, c.phone].filter(Boolean).join(" · ")}</small> : null}
                </div>
                {c.is_primary ? <Badge tone="blue">primary</Badge> : null}
              </li>
            ))}
          </ul>
        )}
      </Panel>
      {login}
      {s.notes ? (
        <Panel title="Notes">
          <p className="pre">{s.notes}</p>
        </Panel>
      ) : null}
      <div className="row" style={{ marginTop: 14 }}>
        {/* A plain link: Next.js's client navigation can drop a click into a detail page (see Profiles). */}
        <a href={`/admin/startups/${s.id}`} className="btn">
          <ExternalLink className="ic" aria-hidden />
          Open the admin startup page
        </a>
      </div>
    </>
  );

  const matching = (
    <Panel title="Matching profile" right={<SheetTag>STARTUP_PROFILE</SheetTag>}>
      {p ? (
        <>
          {p.review_flags ? <Note tone="warn" style={{ marginBottom: 12 }}>Review: {p.review_flags}</Note> : null}
          <Facts
            items={[
              ["Sectors", list(p.sector_codes)],
              ["Business model", p.business_model],
              ["Stage", p.stage_code],
              ["Raise", crore(p.raise_cr)],
              ["ARR", crore(p.arr_cr)],
              ["Geography", p.geography],
              ["In matching", p.active === false ? "No" : "Yes"],
              ["Confirmed", p.confirmed],
            ]}
          />
          <p className="sub" style={{ marginTop: 10 }}>The match engine uses this profile to pick investors.</p>
        </>
      ) : (
        <p className="sub">No matching profile on file.</p>
      )}
    </Panel>
  );

  return (
    <CrmDrawer
      bare
      closeHref={closeHref}
      eyebrow="sheet: STARTUPS + STARTUP_PROFILE + Founders Info"
      title={s.name}
      subtitle={[s.sector, s.subsector, s.stage].filter(Boolean).join(" · ")}
      badges={
        <>
          {s.bucket ? <Badge tone={s.bucket === "HOT10" ? "red" : "gray"}>{s.bucket}</Badge> : null}
          <Badge tone={s.lifecycle_status === "paused" ? "amber" : "green"}>{s.lifecycle_status ?? "not set"}</Badge>
          {s.status === "blocked" ? (
            s.lifecycle_status === "onboarding" ? <Badge tone="gray">portal not open yet</Badge> : <Badge tone="red">blocked in portal</Badge>
          ) : null}
        </>
      }
    >
      <Tabs
        name="panel"
        look="drawer"
        label="Startup"
        items={[
          { key: "overview", label: "Overview", content: overview },
          { key: "matching", label: "Matching", content: matching },
          { key: "deals", label: "Deals", count: d.deals.length, content: <DealList deals={d.deals} other="investor" /> },
          ...tabs,
        ]}
      />
    </CrmDrawer>
  );
}
