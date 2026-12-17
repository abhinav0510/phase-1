import { Card, CardHeader, CardBody } from "@/client/components/admin/ui/card";
import { EmptyState } from "@/client/components/admin/ui/table";
import { Badge } from "@/client/components/ui/badge";
import { DEAL_STATUS_TONE, list } from "@/client/components/admin/crm/ui";
import { requireAdmin } from "@/server/auth/session";
import { getCrmSearch } from "@/server/data/admin";

export const dynamic = "force-dynamic";

/** One search across the CRM: startups, investors and deals. Each result opens its panel. */
export default async function CrmSearchPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireAdmin();
  const { q } = await searchParams;
  const r = await getCrmSearch(q);
  const term = (q ?? "").trim();
  const none = r.startups.length + r.investors.length + r.deals.length === 0;

  return (
    <div className="space-y-4">
      <h2 className="text-sm text-navy-600">
        {term.length < 2 ? "Type at least two letters in the search box above." : <>Results for “{term}”</>}
      </h2>
      {term.length >= 2 && none ? <EmptyState title="Nothing found" message="Try part of a startup, investor or contact name, or a deal code like D10137." /> : null}

      {r.startups.length ? (
        <Card>
          <CardHeader title={`Startups (${r.startups.length})`} />
          <CardBody className="p-0">
            <ul className="divide-y divide-navy-50" data-search-startups>
              {r.startups.map((s) => (
                <li key={s.id} className="px-5 py-2.5 text-sm">
                  <a href={`/admin/crm/startups?view=all&open=${s.id}`} className="font-medium text-navy-800 hover:underline">
                    {s.name}
                  </a>
                  <span className="text-navy-500"> · {[s.sector, s.stage, s.owner_name].filter(Boolean).join(" · ")}</span>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      ) : null}

      {r.investors.length ? (
        <Card>
          <CardHeader title={`Investors (${r.investors.length})`} />
          <CardBody className="p-0">
            <ul className="divide-y divide-navy-50" data-search-investors>
              {r.investors.map((v) => (
                <li key={v.id} className="px-5 py-2.5 text-sm">
                  <a href={`/admin/crm/investors?open=${v.id}`} className="font-medium text-navy-800 hover:underline">
                    {v.name}
                  </a>
                  <span className="text-navy-500"> · {[v.contact_person, list(v.sectors)].filter((x) => x && x !== "—").join(" · ")}</span>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      ) : null}

      {r.deals.length ? (
        <Card>
          <CardHeader title={`Deals (${r.deals.length}${r.deals.length === 15 ? "+" : ""})`} subtitle="Active deals first" />
          <CardBody className="p-0">
            <ul className="divide-y divide-navy-50" data-search-deals>
              {r.deals.map((d) => (
                <li key={d.deal_id} className="flex items-center gap-2 px-5 py-2.5 text-sm">
                  <span className="font-mono text-xs text-navy-500">{d.deal_code}</span>
                  <a href={`/admin/crm/deals?view=all&open=${d.deal_code}`} className="min-w-0 flex-1 truncate hover:underline">
                    <span className="font-medium text-navy-800">{d.startup_name}</span> <span className="text-navy-400">×</span> {d.investor_name}
                  </a>
                  <Badge tone={DEAL_STATUS_TONE[d.status] ?? "gray"}>{d.status}</Badge>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}
