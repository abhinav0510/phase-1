import { Search } from "lucide-react";
import { CrmDrawer } from "@/client/components/admin/crm/drawer";
import { LinkRow } from "@/client/components/admin/crm/row";
import { Chips, Facts, Pager, SheetTag, crore, list, withParams } from "@/client/components/admin/crm/ui";
import { Empty, Note, Panel } from "@/client/components/admin/ui/kit";
import { Table, THead, TH, TBody, TD } from "@/client/components/admin/ui/table";
import { Tabs } from "@/client/components/admin/ui/tabs";
import { Badge } from "@/client/components/ui/badge";
import { requireAdmin } from "@/server/auth/session";
import { getCrmInvestor, getCrmInvestors } from "@/server/data/admin";
import type { InvestorView } from "@/server/data/v1/crm";
import { formatDate } from "@/shared/lib/utils";
import { DealList, Numbers, RepliesSoFar } from "../deal-list";
import { recordTabs } from "../record-edit";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;
const PATH = "/admin/crm/investors";
const VIEWS: [InvestorView, string][] = [
  ["all", "All"],
  ["active", "Active"],
  ["paused", "Paused"],
  ["pending", "Pending"],
  ["dnc", "Do not contact"],
];
const TYPES: [string, string][] = [
  ["institutional_vc", "VC"],
  ["micro_vc", "Micro VC"],
  ["seed_fund", "Seed fund"],
  ["angel", "Angel"],
  ["angel_network", "Angel network"],
  ["family_office", "Family office"],
  ["other", "Other"],
];
const TYPE_LABEL = Object.fromEntries(TYPES);

const isDnc = (v: { do_not_contact: boolean | null; status: string | null }) => v.do_not_contact === true || v.status === "do_not_contact";

/** CRM Investors (sheet: INVESTORS + INVESTOR_CRITERIA), read-only. */
export default async function CrmInvestorsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const session = await requireAdmin();
  const sp = await searchParams;
  const view = (VIEWS.find(([k]) => k === sp.view)?.[0] ?? "all") as InvestorView;
  const page = Math.max(1, Number(sp.page ?? "1") || 1);
  const openId = sp.open ? Number(sp.open) : NaN;
  const [{ page: data, counts }, open] = await Promise.all([
    getCrmInvestors({ view, type: sp.type || undefined, search: sp.q, page, pageSize: PAGE_SIZE }),
    Number.isInteger(openId) ? getCrmInvestor(openId) : Promise.resolve(null),
  ]);
  // `panel` is the open tab of the side panel: a new or closed panel starts on its first tab again.
  const href = (changes: Record<string, string | undefined>) => withParams(PATH, sp, { open: undefined, panel: undefined, ...changes });
  const totalPages = Math.max(1, Math.ceil(data.total / PAGE_SIZE));

  return (
    <>
      <h2 className="sr-only">Investors</h2>
      <div style={{ marginBottom: 12 }}>
        <Chips current={view} options={VIEWS.map(([key, label]) => ({ key, label, count: counts[key], href: href({ view: key, page: undefined }) }))} />
      </div>
      <Panel>
        <form className="filters" action={PATH}>
          <input type="hidden" name="view" value={view} />
          <label className="q">
            <span className="sr-only">Search</span>
            <Search className="ic" aria-hidden />
            <input name="q" defaultValue={sp.q ?? ""} placeholder="Firm or contact name…" />
          </label>
          <label className="row">
            Type
            <select name="type" defaultValue={sp.type ?? ""}>
              <option value="">Any</option>
              {TYPES.map(([k, l]) => (
                <option key={k} value={k}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <button className="btn p">Apply</button>
          <a href={PATH} className="btn">
            Reset
          </a>
          <span className="n">
            {data.total.toLocaleString("en-IN")} investor{data.total === 1 ? "" : "s"}
          </span>
        </form>
        {data.rows.length === 0 ? (
          <Empty title="No investors match" message="Try another view, type or search." />
        ) : (
          <Table>
            <THead>
              <tr>
                <TH>Firm</TH>
                <TH>Contact</TH>
                <TH>Type</TH>
                <TH>Sectors</TH>
                <TH>Stage</TH>
                <TH>Cheque</TH>
                <TH>Last contacted</TH>
              </tr>
            </THead>
            <TBody>
              {data.rows.map((v) => (
                <LinkRow key={v.id} href={href({ open: String(v.id) })}>
                  <TD>
                    <a href={href({ open: String(v.id) })} className="nm">
                      {v.name}
                    </a>{" "}
                    {isDnc(v) ? <Badge tone="red">DNC</Badge> : null} {v.status === "paused" ? <Badge tone="amber">paused</Badge> : null}
                  </TD>
                  <TD>{v.contact_person ?? "—"}</TD>
                  <TD className="nw1">{v.type ? (TYPE_LABEL[v.type] ?? v.type) : "—"}</TD>
                  <TD>
                    <span className="clip" style={{ maxWidth: 260 }} title={list(v.sectors)}>
                      {list(v.sectors)}
                    </span>
                  </TD>
                  <TD>{list(v.stage_pref)}</TD>
                  <TD>{v.cheque_as_written ?? "—"}</TD>
                  <TD className="nw1">{formatDate(v.last_contacted_on)}</TD>
                </LinkRow>
              ))}
            </TBody>
          </Table>
        )}
        <Pager page={page} totalPages={totalPages} href={(p) => href({ page: String(p) })} />
      </Panel>

      {open ? <InvestorPanel d={open} closeHref={href({})} authId={session.authId} /> : null}
    </>
  );
}

async function InvestorPanel({ d, closeHref, authId }: { d: NonNullable<Awaited<ReturnType<typeof getCrmInvestor>>>; closeHref: string; authId: string }) {
  const v = d.investor;
  const c = d.criteria;
  const n = d.summary;
  const dnc = isDnc(v);
  const { tabs } = await recordTabs({
    kind: "investor",
    authId,
    id: v.id,
    version: v.version ?? 1,
    current: { status: v.status ?? "pending", do_not_contact: !!v.do_not_contact, contact_person: v.contact_person, notes: v.notes },
  });

  const overview = (
    <>
      {dnc ? (
        <Note tone="bad" style={{ marginBottom: 12 }} data-dnc>
          <b>Do not contact.</b> The senders skip this investor.
        </Note>
      ) : null}
      {v.suppressed && v.suppressed_reason ? <Note tone="bad" style={{ marginBottom: 12 }}>Suppressed: {v.suppressed_reason}</Note> : null}
      <Panel>
        <Facts
          items={[
            ["Email", v.email],
            ["Sectors", list(v.sectors)],
            ["Stage", list(v.stage_pref)],
            ["Cheque", v.cheque_as_written ?? (v.cheque_min_cr != null || v.cheque_max_cr != null ? `${crore(v.cheque_min_cr)} – ${crore(v.cheque_max_cr)}` : null)],
            ["Geography", v.geography],
            ["Last contacted", v.last_contacted_on ? `${formatDate(v.last_contacted_on)}${v.contacted_by ? ` by ${v.contacted_by}` : ""}` : null],
            ["Thesis call", formatDate(v.thesis_call_on)],
          ]}
        />
      </Panel>
      {n ? (
        <>
          <h3 className="h3">Numbers</h3>
          <Numbers
            items={[
              ["Startups shared", n.startups_shared],
              ["Active deals", n.active_deals],
              ["Replies", n.replies],
              ["Upcoming meetings", n.scheduled_meetings],
              ["Meetings held", n.meetings_held],
              ["Second meetings", n.second_meetings],
            ]}
          />
          <RepliesSoFar shared={n.startups_shared} replies={n.replies} />
        </>
      ) : null}
      <Panel title="Contacts">
        {d.contacts.length === 0 ? (
          <p className="sub">No contacts on file.</p>
        ) : (
          <ul>
            {d.contacts.map((p, i) => (
              <li key={i} className="li">
                <div style={{ overflowWrap: "anywhere" }}>
                  <b>{p.name ?? "—"}</b>
                  {p.email ? <small>{p.email}</small> : null}
                </div>
                {p.is_primary ? <Badge tone="blue">primary</Badge> : null}
              </li>
            ))}
          </ul>
        )}
      </Panel>
      {v.why_line ? (
        <Panel title="Why we pitch them">
          <p>{v.why_line}</p>
        </Panel>
      ) : null}
      {v.notes ? (
        <Panel title="Notes">
          <p className="pre">{v.notes}</p>
        </Panel>
      ) : null}
    </>
  );

  const matching = (
    <Panel title="Matching criteria" right={<SheetTag>INVESTOR_CRITERIA</SheetTag>}>
      {c ? (
        <div data-panel-criteria>
          {c.thesis_summary ? <p style={{ marginBottom: 12 }}>{c.thesis_summary}</p> : null}
          {c.review_reason ? <Note tone="warn" style={{ marginBottom: 12 }}>Review: {c.review_reason}</Note> : null}
          <Facts
            items={[
              ["Status", c.status],
              ["Sectors in", c.sector_mode === "ANY" ? "Any sector" : list(c.sectors_in)],
              ["Sectors out", list(c.sectors_excluded)],
              ["Models in", list(c.models_in)],
              ["Models out", list(c.models_excluded)],
              ["Stage", c.stage_min || c.stage_max ? `${c.stage_min ?? "?"} – ${c.stage_max ?? "?"}` : null],
              ["Cheque", c.cheque_min_cr != null || c.cheque_max_cr != null ? `${crore(c.cheque_min_cr)} – ${crore(c.cheque_max_cr)}` : null],
              ["ARR minimum", crore(c.arr_min_cr)],
              ["Revenue required", c.revenue_required == null ? null : c.revenue_required ? "Yes" : "No"],
              ["Women-led only", c.women_only ? "Yes" : null],
              ["Geography", c.geography_scope],
              ["Confidence", c.confidence],
            ]}
          />
        </div>
      ) : (
        <p className="sub">No criteria on file.</p>
      )}
    </Panel>
  );

  return (
    <CrmDrawer
      bare
      closeHref={closeHref}
      eyebrow="sheet: INVESTORS + INVESTOR_CRITERIA"
      title={v.name}
      subtitle={[v.contact_person, v.type ? (TYPE_LABEL[v.type] ?? v.type) : null].filter(Boolean).join(" · ")}
      badges={
        <>
          {v.status ? <Badge tone={v.status === "active" ? "green" : v.status === "paused" ? "amber" : "gray"}>{v.status.replace(/_/g, " ")}</Badge> : null}
          {dnc ? <Badge tone="red">do not contact</Badge> : null}
          {v.suppressed ? <Badge tone="red">suppressed</Badge> : null}
        </>
      }
    >
      <Tabs
        name="panel"
        look="drawer"
        label="Investor"
        items={[
          { key: "overview", label: "Overview", content: overview },
          { key: "matching", label: "Matching", content: matching },
          { key: "deals", label: "Deals", count: d.deals.length, content: <DealList deals={d.deals} other="startup" /> },
          ...tabs,
        ]}
      />
    </CrmDrawer>
  );
}
