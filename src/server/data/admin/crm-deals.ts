import "server-only";

import { createAdminClient } from "@/server/integrations/supabase/admin";
import { dealBoardPage, dealOwners, lastRefresh, type DealBoardQuery, type DealBoardPage, type TeamMemberOption } from "@/server/data/v1/deal-board";

export interface CrmDeals {
  page: DealBoardPage;
  owners: TeamMemberOption[];
  totals: { all: number; active: number; overdue: number };
  refreshedAt: { at: string; how: "nightly" | "reload" } | null;
}

/** The CRM Deals board (read-only, team only): one page of deals plus the totals and owner list. */
export async function getCrmDeals(q: DealBoardQuery): Promise<CrmDeals> {
  const db = createAdminClient();
  const count = (extra: Partial<DealBoardQuery>) =>
    dealBoardPage(db, { ownerId: q.ownerId, page: 1, pageSize: 1, ...extra }).then((r) => r.total);
  const [page, owners, all, active, overdue, refreshedAt] = await Promise.all([
    dealBoardPage(db, q),
    dealOwners(db),
    count({}),
    count({ onlyActive: true }),
    count({ onlyActive: true, onlyOverdue: true }),
    lastRefresh(db),
  ]);
  return { page, owners, totals: { all, active, overdue }, refreshedAt };
}
