import "server-only";

import { createAdminClient } from "@/server/integrations/supabase/admin";
import { getOwnOutreach } from "@/server/data/founder/outreach";
import { isResponse } from "@/shared/lib/deal-sharing";
import { founderNumbersSource, type FounderNumbersSource } from "@/server/data/v1/founder-source";
import { startupSummary } from "@/server/data/v1/numbers";

/** One startup's dashboard headline numbers, counted both ways, for the team's check before switching. */
export interface FounderNumbersRow {
  startupId: number;
  name: string;
  sheet: { outreached: number; replied: number } | null;
  database: { outreached: number; replied: number } | null;
}

export interface FounderNumbersCheck {
  source: FounderNumbersSource;
  rows: FounderNumbersRow[];
}

/** Startups with something to show on either side, biggest first. Team only. */
export async function getFounderNumbersCheck(): Promise<FounderNumbersCheck> {
  const admin = createAdminClient();
  const [source, startupsRes] = await Promise.all([
    founderNumbersSource(admin),
    admin.from("startups").select("id,name").order("name").limit(1000),
  ]);
  if (startupsRes.error) throw new Error(`Could not read startups: ${startupsRes.error.code || startupsRes.error.message}`);
  const startups = (startupsRes.data ?? []) as { id: number; name: string | null }[];

  const rows: FounderNumbersRow[] = [];
  const BATCH = 8;
  for (let i = 0; i < startups.length; i += BATCH) {
    const batch = await Promise.all(
      startups.slice(i, i + BATCH).map(async (s): Promise<FounderNumbersRow> => {
        const [outreach, summary] = await Promise.all([
          getOwnOutreach(s.id).catch(() => null),
          startupSummary(admin, s.id, "founder").catch(() => null),
        ]);
        return {
          startupId: s.id,
          name: s.name ?? `Startup ${s.id}`,
          sheet:
            outreach && outreach.state === "ready"
              ? { outreached: outreach.rows.length, replied: outreach.rows.filter((r) => isResponse(r.category)).length }
              : null,
          database:
            summary && !summary.counts_hidden
              ? { outreached: summary.investors_shared_with ?? 0, replied: summary.replies ?? 0 }
              : null,
        };
      }),
    );
    rows.push(...batch);
  }
  const size = (r: FounderNumbersRow) => Math.max(r.sheet?.outreached ?? 0, r.database?.outreached ?? 0);
  return { source, rows: rows.filter((r) => size(r) > 0).sort((a, b) => size(b) - size(a)) };
}
