import "server-only";

import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/server/integrations/supabase/admin";
import { freshOrRefetch } from "@/server/data/cached-read";

const TTL_SECONDS = 600;

export type HomeFigures = { warmInvestors: number; liveStartups: number };

async function readFigures(): Promise<HomeFigures> {
  const { data, error } = await createAdminClient()
    .rpc("public_home_figures")
    .abortSignal(AbortSignal.timeout(3000));
  const f = data as { warm_investors?: number; live_startups?: number } | null;
  if (error || !f || typeof f.warm_investors !== "number" || typeof f.live_startups !== "number") {
    throw new Error(`Could not read the home page figures: ${error?.code || error?.message || "no data"}`);
  }
  return { warmInvestors: f.warm_investors, liveStartups: f.live_startups };
}

/**
 * The home page's live figures (migration 0027): warm investors (active, on the investors list,
 * emailed by name) and live startups (not the demo). At most ten minutes old; null when unreadable.
 */
export async function getHomeFigures(): Promise<HomeFigures | null> {
  try {
    const read = unstable_cache(async () => ({ at: Date.now(), value: await readFigures() }), ["v1", "public-home-figures"], { revalidate: TTL_SECONDS });
    return await freshOrRefetch(await read(), TTL_SECONDS * 1000, readFigures);
  } catch (e) {
    console.error(e);
    return null;
  }
}
