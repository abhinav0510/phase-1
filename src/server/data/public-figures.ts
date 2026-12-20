import "server-only";

import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/server/integrations/supabase/admin";
import { freshOrRefetch } from "@/server/data/cached-read";

const TTL_SECONDS = 600;

async function countInvestors(): Promise<number> {
  const { count, error } = await createAdminClient()
    .from("investors")
    .select("id", { count: "exact", head: true })
    .abortSignal(AbortSignal.timeout(3000));
  if (error || !count) throw new Error(`Could not count investors: ${error?.code || error?.message || "no rows"}`);
  return count;
}

/** Every investor in our database, for the public home page. At most ten minutes old; null when it can't be read. */
export async function getInvestorCount(): Promise<number | null> {
  try {
    const read = unstable_cache(async () => ({ at: Date.now(), value: await countInvestors() }), ["v1", "public-investor-count"], { revalidate: TTL_SECONDS });
    return await freshOrRefetch(await read(), TTL_SECONDS * 1000, countInvestors);
  } catch (e) {
    console.error(e);
    return null;
  }
}
