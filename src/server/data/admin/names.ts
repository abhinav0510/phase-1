import "server-only";

import { createAdminClient } from "@/server/integrations/supabase/admin";
import type { NameKind, NameRow } from "@/shared/lib/crm-edit";
import { readAll } from "./deal-sharing";

type Row = { id: number; name: string | null; lifecycle_status?: string | null; do_not_contact?: boolean | null };

/** Every startup or investor by name, for the pickers that replace typed names. Null when the read fails. */
export async function listNames(kind: NameKind): Promise<NameRow[] | null> {
  const admin = createAdminClient();
  const cols = kind === "startups" ? "id,name,lifecycle_status" : "id,name,do_not_contact";
  const { rows, error } = await readAll<Row>(
    () => admin.from(kind).select("id", { count: "exact", head: true }),
    (a, b) => admin.from(kind).select(cols).order("id", { ascending: true }).range(a, b),
  );
  if (error) return null;
  return rows
    .filter((r) => r.name?.trim())
    .map((r) => ({
      id: r.id,
      name: r.name as string,
      ...(r.lifecycle_status === "paused" ? { note: "paused" } : r.do_not_contact ? { note: "do not contact" } : {}),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
}
