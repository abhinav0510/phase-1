import { LinkRow } from "@/client/components/admin/crm/row";
import { DEAL_STATUS_TONE, list } from "@/client/components/admin/crm/ui";
import { Empty, Panel } from "@/client/components/admin/ui/kit";
import { Table, TBody, TD, TH, THead } from "@/client/components/admin/ui/table";
import { Tabs } from "@/client/components/admin/ui/tabs";
import { Badge } from "@/client/components/ui/badge";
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

  const startups = (
    <Panel title={`Startups (${r.startups.length})`}>
      {r.startups.length === 0 ? (
        <Empty title="No startups match" />
      ) : (
        <div data-search-startups>
          <Table>
            <THead>
              <tr>
                <TH>Startup</TH>
                <TH>Sector</TH>
                <TH>Stage</TH>
                <TH>Owner</TH>
              </tr>
            </THead>
            <TBody>
              {r.startups.map((s) => (
                <LinkRow key={s.id} href={`/admin/crm/startups?view=all&open=${s.id}`}>
                  <TD>
                    <a href={`/admin/crm/startups?view=all&open=${s.id}`} className="nm">
                      {s.name}
                    </a>
                  </TD>
                  <TD>{s.sector ?? "—"}</TD>
                  <TD>{s.stage ?? "—"}</TD>
                  <TD>{s.owner_name ?? "—"}</TD>
                </LinkRow>
              ))}
            </TBody>
          </Table>
        </div>
      )}
    </Panel>
  );

  const investors = (
    <Panel title={`Investors (${r.investors.length})`}>
      {r.investors.length === 0 ? (
        <Empty title="No investors match" />
      ) : (
        <div data-search-investors>
          <Table>
            <THead>
              <tr>
                <TH>Investor</TH>
                <TH>Contact</TH>
                <TH>Sectors</TH>
              </tr>
            </THead>
            <TBody>
              {r.investors.map((v) => (
                <LinkRow key={v.id} href={`/admin/crm/investors?open=${v.id}`}>
                  <TD>
                    <a href={`/admin/crm/investors?open=${v.id}`} className="nm">
                      {v.name}
                    </a>
                  </TD>
                  <TD>{v.contact_person ?? "—"}</TD>
                  <TD>{list(v.sectors)}</TD>
                </LinkRow>
              ))}
            </TBody>
          </Table>
        </div>
      )}
    </Panel>
  );

  const deals = (
    <Panel title={`Deals (${r.deals.length}${r.deals.length === 15 ? "+" : ""})`} sub="Active deals first">
      {r.deals.length === 0 ? (
        <Empty title="No deals match" />
      ) : (
        <div data-search-deals>
          <Table>
            <THead>
              <tr>
                <TH>Deal</TH>
                <TH>Startup × investor</TH>
                <TH>Status</TH>
              </tr>
            </THead>
            <TBody>
              {r.deals.map((d) => (
                <LinkRow key={d.deal_id} href={`/admin/crm/deals?view=all&open=${d.deal_code}`}>
                  <TD className="nw1">{d.deal_code}</TD>
                  <TD>
                    <a href={`/admin/crm/deals?view=all&open=${d.deal_code}`} className="nm">
                      {d.startup_name} × {d.investor_name}
                    </a>
                  </TD>
                  <TD>
                    <Badge tone={DEAL_STATUS_TONE[d.status] ?? "gray"}>{d.status}</Badge>
                  </TD>
                </LinkRow>
              ))}
            </TBody>
          </Table>
        </div>
      )}
    </Panel>
  );

  return (
    <>
      <div className="ph">
        <h2>{term.length < 2 ? "Type at least two letters in the search box above." : <>Results for “{term}”</>}</h2>
      </div>
      {term.length >= 2 && none ? <Empty title="Nothing found" message="Try part of a startup, investor or contact name, or a deal code like D10137." /> : null}
      {none ? null : (
        <Tabs
          label="Results"
          initial={r.startups.length ? "startups" : r.investors.length ? "investors" : "deals"}
          items={[
            { key: "startups", label: "Startups", count: r.startups.length, content: startups },
            { key: "investors", label: "Investors", count: r.investors.length, content: investors },
            { key: "deals", label: "Deals", count: r.deals.length, content: deals },
          ]}
        />
      )}
    </>
  );
}
