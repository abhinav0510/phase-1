import { Card, CardBody } from "@/client/components/admin/ui/card";
import { EmptyState } from "@/client/components/admin/ui/table";
import { Badge } from "@/client/components/ui/badge";
import { CrmDrawer } from "@/client/components/admin/crm/drawer";
import { Chips, Facts, Pager, Section, crore, list, withParams } from "@/client/components/admin/crm/ui";
import { requireAdmin } from "@/server/auth/session";
import { getCrmEditAccess, getCrmStartup, getCrmStartups } from "@/server/data/admin";
import { formatDate } from "@/shared/lib/utils";
import { DealList, Numbers } from "../deal-list";
import { RecordEdit } from "../record-edit";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 48;
const PATH = "/admin/crm/startups";
const BUCKETS = ["HOT10", "A", "C", "UNASSIGNED"];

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
  const href = (changes: Record<string, string | undefined>) => withParams(PATH, sp, changes);
  const totalPages = Math.max(1, Math.ceil(data.total / PAGE_SIZE));

  return (
    <div className="space-y-4">
      <Card>
        <CardBody className="space-y-3">
          <h2 className="sr-only">Startups</h2>
          {access.on && access.onboard ? (
            <div className="flex justify-end">
              {/* A plain link (see the tab links): Next.js client navigation can drop clicks in the CRM. */}
              <a href="/admin/crm/startups/new" data-add-startup className="rounded-lg bg-navy-800 px-3 py-2 text-sm font-medium text-white hover:bg-navy-700">
                Add a startup
              </a>
            </div>
          ) : null}
          <Chips
            current={view}
            options={[
              { key: "active", label: "Active", count: counts.active, href: href({ view: "active", page: undefined, open: undefined }) },
              { key: "paused", label: "Paused", count: counts.paused, href: href({ view: "paused", page: undefined, open: undefined }) },
              ...(counts.onboarding > 0
                ? [{ key: "onboarding", label: "Onboarding", count: counts.onboarding, href: href({ view: "onboarding", page: undefined, open: undefined }) }]
                : []),
              { key: "all", label: "All", count: counts.all, href: href({ view: "all", page: undefined, open: undefined }) },
            ]}
          />
          <form className="flex flex-wrap items-end gap-3" action={PATH}>
            <input type="hidden" name="view" value={view} />
            <Field label="Search">
              <input name="q" defaultValue={sp.q ?? ""} placeholder="Startup name or sector…" className={INPUT} />
            </Field>
            <Field label="Bucket">
              <select name="bucket" defaultValue={sp.bucket ?? ""} className={INPUT}>
                <option value="">Any</option>
                {BUCKETS.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Owner">
              <select name="owner" defaultValue={sp.owner ?? ""} className={INPUT}>
                <option value="">Everyone</option>
                {owners.map((o) => (
                  <option key={o} value={o}>
                    {o}
                  </option>
                ))}
              </select>
            </Field>
            <button className="rounded-lg bg-navy-900 px-4 py-2 text-sm font-medium text-white hover:bg-navy-800">Apply</button>
            <a href={PATH} className="rounded-lg border border-navy-200 px-4 py-2 text-sm font-medium text-navy-600 hover:bg-navy-50">
              Reset
            </a>
          </form>
        </CardBody>
      </Card>

      <p className="px-1 text-xs text-navy-500">
        {data.total.toLocaleString("en-IN")} startup{data.total === 1 ? "" : "s"}
      </p>
      {data.rows.length === 0 ? (
        <EmptyState title="No startups match" message="Try another view, bucket, owner or search." />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-startup-cards>
          {data.rows.map((s) => (
            <a
              key={s.id}
              href={href({ open: String(s.id) })}
              className="rounded-2xl border border-navy-100/80 bg-white p-4 shadow-soft hover:border-navy-300"
            >
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1 truncate font-semibold text-navy-900">{s.name}</div>
                {s.bucket ? <Badge tone={s.bucket === "HOT10" ? "red" : "gray"}>{s.bucket}</Badge> : null}
              </div>
              <div className="mt-0.5 truncate text-xs text-navy-500">
                {[s.sector, s.stage, s.ask_as_written ? `raising ${s.ask_as_written}` : null].filter(Boolean).join(" · ") || "—"}
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
                <span className="rounded border border-navy-100 px-1.5 py-0.5 text-navy-600">{s.owner_name ?? "No owner"}</span>
                <span className={`rounded border px-1.5 py-0.5 ${s.lifecycle_status === "paused" ? "border-amber-200 text-amber-700" : "border-emerald-200 text-emerald-700"}`}>
                  {s.lifecycle_status === "paused" ? "○ Paused" : s.lifecycle_status === "active" ? "● Active" : s.lifecycle_status === "onboarding" ? "◌ Onboarding" : "Not set"}
                </span>
                {s.status === "blocked" ? (
                  s.lifecycle_status === "onboarding" ? (
                    <span className="rounded border border-navy-100 px-1.5 py-0.5 text-navy-600">portal not open yet</span>
                  ) : (
                    <span className="rounded border border-red-200 px-1.5 py-0.5 text-red-700">blocked in portal</span>
                  )
                ) : null}
              </div>
            </a>
          ))}
        </div>
      )}
      <Card>
        <Pager page={page} totalPages={totalPages} href={(p) => href({ page: String(p), open: undefined })} />
      </Card>

      {open ? <StartupPanel d={open} closeHref={href({ open: undefined })} authId={session.authId} /> : null}
    </div>
  );
}

const INPUT = "w-full rounded-lg border border-navy-200 px-3 py-2 text-sm outline-none focus:border-navy-500";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block min-w-[160px] flex-1">
      <span className="mb-1 block text-xs font-medium text-navy-600">{label}</span>
      {children}
    </label>
  );
}

function StartupPanel({ d, closeHref, authId }: { d: NonNullable<Awaited<ReturnType<typeof getCrmStartup>>>; closeHref: string; authId: string }) {
  const s = d.startup;
  const p = d.profile;
  const n = d.summary;
  return (
    <CrmDrawer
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
      {s.lifecycle_status === "paused" && s.pause_reason ? <p className="rounded-lg bg-amber-50 px-3 py-2 text-amber-800">Paused: {s.pause_reason}</p> : null}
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
              <a href={d.deckLink} target="_blank" rel="noopener noreferrer" className="break-all underline underline-offset-2" data-deck-link>
                {d.deckLink}
              </a>
            ) : null,
          ],
        ]}
      />
      {n ? (
        <Section title="Numbers">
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
        </Section>
      ) : null}
      <Section title="Founders" sheet="Founders Info">
        {d.contacts.length === 0 ? (
          <p className="text-navy-500">No founder contacts on file.</p>
        ) : (
          <ul className="space-y-1" data-panel-founders>
            {d.contacts.map((c, i) => (
              <li key={i}>
                <span className="font-medium text-navy-800">{c.founder_name ?? "—"}</span>
                {c.email ? <span className="text-navy-600"> · {c.email}</span> : null}
                {c.phone ? <span className="text-navy-500"> · {c.phone}</span> : null}
                {c.is_primary ? <Badge tone="blue" className="ml-1.5">primary</Badge> : null}
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section title="Matching profile" sheet="STARTUP_PROFILE">
        {p ? (
          <>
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
            {p.review_flags ? <p className="mt-2 text-xs text-amber-700">Review: {p.review_flags}</p> : null}
            <p className="mt-2 text-xs text-navy-400">The match engine uses this profile to pick investors.</p>
          </>
        ) : (
          <p className="text-navy-500">No matching profile on file.</p>
        )}
      </Section>
      {s.notes ? (
        <Section title="Notes">
          <p className="whitespace-pre-wrap rounded-lg border border-navy-100 bg-navy-50/40 p-3 text-navy-700">{s.notes}</p>
        </Section>
      ) : null}
      <Section title="Deals" sheet="PIPELINE">
        <DealList deals={d.deals} other="investor" />
      </Section>
      <RecordEdit
        kind="startup"
        authId={authId}
        id={s.id}
        version={s.version ?? 1}
        current={{ lifecycle_status: s.lifecycle_status, pause_reason: s.pause_reason, bucket: s.bucket, owner_id: s.owner_id ?? null, notes: s.notes, deck_link: d.deckLink }}
      />
      <div className="pt-1">
        {/* A plain link: Next.js's client navigation can drop a click into a detail page (see Profiles). */}
        <a href={`/admin/startups/${s.id}`} className="rounded-lg border border-navy-200 px-3 py-2 text-sm text-navy-700 hover:bg-navy-50">
          Open the admin startup page
        </a>
      </div>
    </CrmDrawer>
  );
}
