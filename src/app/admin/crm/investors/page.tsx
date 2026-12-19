import { Card, CardBody } from "@/client/components/admin/ui/card";
import { Table, THead, TH, TBody, TR, TD, EmptyState } from "@/client/components/admin/ui/table";
import { Badge } from "@/client/components/ui/badge";
import { CrmDrawer } from "@/client/components/admin/crm/drawer";
import { Chips, Facts, Pager, Section, crore, list, withParams } from "@/client/components/admin/crm/ui";
import { requireAdmin } from "@/server/auth/session";
import { getCrmInvestor, getCrmInvestors } from "@/server/data/admin";
import type { InvestorView } from "@/server/data/v1/crm";
import { formatDate } from "@/shared/lib/utils";
import { DealList, Numbers } from "../deal-list";
import { RecordEdit } from "../record-edit";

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
  const href = (changes: Record<string, string | undefined>) => withParams(PATH, sp, changes);
  const totalPages = Math.max(1, Math.ceil(data.total / PAGE_SIZE));

  return (
    <div className="space-y-4">
      <Card>
        <CardBody className="space-y-3">
          <h2 className="sr-only">Investors</h2>
          <Chips
            current={view}
            options={VIEWS.map(([key, label]) => ({ key, label, count: counts[key], href: href({ view: key, page: undefined, open: undefined }) }))}
          />
          <form className="flex flex-wrap items-end gap-3" action={PATH}>
            <input type="hidden" name="view" value={view} />
            <label className="block min-w-[220px] flex-1">
              <span className="mb-1 block text-xs font-medium text-navy-600">Search</span>
              <input name="q" defaultValue={sp.q ?? ""} placeholder="Firm or contact name…" className={INPUT} />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-navy-600">Type</span>
              <select name="type" defaultValue={sp.type ?? ""} className={INPUT}>
                <option value="">Any</option>
                {TYPES.map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <button className="rounded-lg bg-navy-900 px-4 py-2 text-sm font-medium text-white hover:bg-navy-800">Apply</button>
            <a href={PATH} className="rounded-lg border border-navy-200 px-4 py-2 text-sm font-medium text-navy-600 hover:bg-navy-50">
              Reset
            </a>
          </form>
        </CardBody>
      </Card>

      <Card>
        <CardBody className="p-0">
          <div className="px-5 py-3 text-xs text-navy-500">
            {data.total.toLocaleString("en-IN")} investor{data.total === 1 ? "" : "s"}
          </div>
          {data.rows.length === 0 ? (
            <div className="p-5">
              <EmptyState title="No investors match" message="Try another view, type or search." />
            </div>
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
                  <TR key={v.id}>
                    <TD className="font-medium text-navy-800">
                      <a href={href({ open: String(v.id) })} className="hover:underline">
                        {v.name}
                      </a>
                      {isDnc(v) ? <Badge tone="red" className="ml-1.5">DNC</Badge> : null}
                      {v.status === "paused" ? <Badge tone="amber" className="ml-1.5">paused</Badge> : null}
                    </TD>
                    <TD className="text-navy-600">{v.contact_person ?? "—"}</TD>
                    <TD className="text-navy-500">{v.type ? (TYPE_LABEL[v.type] ?? v.type) : "—"}</TD>
                    <TD className="text-navy-600">
                      <span className="block max-w-[220px] truncate" title={list(v.sectors)}>
                        {list(v.sectors)}
                      </span>
                    </TD>
                    <TD className="text-navy-600">{list(v.stage_pref)}</TD>
                    <TD className="text-navy-600">{v.cheque_as_written ?? "—"}</TD>
                    <TD className="text-navy-500">{formatDate(v.last_contacted_on)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
          <Pager page={page} totalPages={totalPages} href={(p) => href({ page: String(p), open: undefined })} />
        </CardBody>
      </Card>

      {open ? <InvestorPanel d={open} closeHref={href({ open: undefined })} authId={session.authId} /> : null}
    </div>
  );
}

const INPUT = "w-full rounded-lg border border-navy-200 px-3 py-2 text-sm outline-none focus:border-navy-500";

function InvestorPanel({ d, closeHref, authId }: { d: NonNullable<Awaited<ReturnType<typeof getCrmInvestor>>>; closeHref: string; authId: string }) {
  const v = d.investor;
  const c = d.criteria;
  const n = d.summary;
  const dnc = isDnc(v);
  return (
    <CrmDrawer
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
      {dnc ? (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-red-800" data-dnc>
          <b>Do not contact.</b> The senders skip this investor.
        </p>
      ) : null}
      {v.suppressed && v.suppressed_reason ? <p className="rounded-lg bg-red-50 px-3 py-2 text-red-800">Suppressed: {v.suppressed_reason}</p> : null}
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
      {n ? (
        <Section title="Numbers">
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
        </Section>
      ) : null}
      <Section title="Matching criteria" sheet="INVESTOR_CRITERIA">
        {c ? (
          <div className="space-y-3" data-panel-criteria>
            {c.thesis_summary ? <p className="rounded-lg border border-navy-100 bg-navy-50/40 p-3 text-navy-700">{c.thesis_summary}</p> : null}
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
            {c.review_reason ? <p className="text-xs text-amber-700">Review: {c.review_reason}</p> : null}
          </div>
        ) : (
          <p className="text-navy-500">No criteria on file.</p>
        )}
      </Section>
      <Section title="Contacts">
        {d.contacts.length === 0 ? (
          <p className="text-navy-500">No contacts on file.</p>
        ) : (
          <ul className="space-y-1">
            {d.contacts.map((p, i) => (
              <li key={i}>
                <span className="font-medium text-navy-800">{p.name ?? "—"}</span>
                {p.email ? <span className="text-navy-600"> · {p.email}</span> : null}
                {p.is_primary ? <Badge tone="blue" className="ml-1.5">primary</Badge> : null}
              </li>
            ))}
          </ul>
        )}
      </Section>
      {v.why_line ? (
        <Section title="Why we pitch them">
          <p className="text-navy-700">{v.why_line}</p>
        </Section>
      ) : null}
      {v.notes ? (
        <Section title="Notes">
          <p className="whitespace-pre-wrap rounded-lg border border-navy-100 bg-navy-50/40 p-3 text-navy-700">{v.notes}</p>
        </Section>
      ) : null}
      <Section title="Deals" sheet="PIPELINE">
        <DealList deals={d.deals} other="startup" />
      </Section>
      <RecordEdit
        kind="investor"
        authId={authId}
        id={v.id}
        version={v.version ?? 1}
        current={{ status: v.status ?? "pending", do_not_contact: !!v.do_not_contact, contact_person: v.contact_person, notes: v.notes }}
      />
    </CrmDrawer>
  );
}
