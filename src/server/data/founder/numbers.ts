import "server-only";

import { cache } from "react";
import { founderNumbersSource } from "@/server/data/v1/founder-source";
import { startupSummary } from "@/server/data/v1/numbers";
import { createAdminClient, founderCache } from "./_internal";

/** The dashboard's headline numbers from the v1 database, when the team has switched them on. */
export interface FounderNumbers {
  investorsOutreached: number;
  replied: number;
  asOf: string;
}

/**
 * Null means "use the sheet numbers as before": the switch is off, the team has hidden counts from
 * this founder, or the database read failed. Founder view only.
 */
export const getFounderNumbers = cache((startupId: number): Promise<FounderNumbers | null> =>
  founderCache("getFounderNumbers.v1", startupId, async () => {
    const admin = createAdminClient();
    if ((await founderNumbersSource(admin)) !== "database") return null;
    try {
      const s = await startupSummary(admin, startupId, "founder");
      if (s.counts_hidden || s.investors_shared_with == null || s.replies == null) return null;
      return { investorsOutreached: s.investors_shared_with, replied: s.replies, asOf: s.as_of };
    } catch (e) {
      console.error("founder numbers: database read failed, showing sheet numbers", e);
      return null;
    }
  }),
);
