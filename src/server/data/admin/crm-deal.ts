import "server-only";

import { createAdminClient } from "@/server/integrations/supabase/admin";
import { dealDetail, type DealDetail } from "@/server/data/v1/deal-detail";

export type CrmDeal = DealDetail;

/** One deal for the CRM deal page (read-only, team only), or null when the code is unknown. */
export async function getCrmDeal(dealCode: string): Promise<CrmDeal | null> {
  return dealDetail(createAdminClient(), dealCode);
}
