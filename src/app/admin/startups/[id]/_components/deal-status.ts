import type { DealStatus } from "@/shared/lib/deal-shares";
import { CATEGORY_COLOR } from "@/shared/lib/chart-colors";

/** How an investor answered, in the order and colours the startup page draws it. */
export const DEAL_ORDER: DealStatus[] = ["invite", "interested", "pass", "no_reply"];
export const DEAL_COLOR: Record<DealStatus, string> = {
  invite: CATEGORY_COLOR.meeting,
  interested: CATEGORY_COLOR.interested,
  pass: CATEGORY_COLOR.passed,
  no_reply: CATEGORY_COLOR.none,
};
