import "server-only";

import { createAdminClient } from "@/server/integrations/supabase/admin";
import {
  crmDocRequests,
  crmFollowups,
  crmInvestor,
  crmInvestorCounts,
  crmInvestors,
  crmNames,
  crmOverview,
  crmPauseCopy,
  crmSearch,
  crmSettings,
  crmStartup,
  crmStartupCounts,
  crmStartupOwners,
  crmStartups,
  type CrmInvestorQuery,
  type CrmStartupQuery,
} from "@/server/data/v1/crm";
import { dealBoardPage, dealOwners, lastRefresh } from "@/server/data/v1/deal-board";
import { crmEditAccess, crmHistory, crmSettingRows, crmStartupDraft, crmStartupDrafts, crmTeam, NO_EDITING, type CrmEditAccess } from "@/server/data/v1/crm-edit";
import type { StartupDraftRow } from "@/shared/lib/startup-draft";
import { NAME_LISTS, type NameKind } from "@/shared/lib/crm-edit";
import { listNames } from "./names";

/**
 * The read-only CRM tabs (team only). Every page calls requireAdmin() before these. They use the
 * service-role client on the server only, and read the database copy of the Pilot sheet.
 */

export async function getCrmFrame() {
  const db = createAdminClient();
  const [refreshedAt, paused, editing] = await Promise.all([
    lastRefresh(db),
    crmPauseCopy(db),
    db.from("app_config").select("value").eq("key", "crm_editing").maybeSingle().then((r) => (r.data as { value: unknown } | null)?.value === true, () => false),
  ]);
  return { refreshedAt, paused, editing };
}

export async function getCrmOverview() {
  const db = createAdminClient();
  const count = (q: { onlyActive?: boolean; onlyOverdue?: boolean }) =>
    dealBoardPage(db, { page: 1, pageSize: 1, ...q }).then((r) => r.total);
  const [overview, active, overdue] = await Promise.all([
    crmOverview(db),
    count({ onlyActive: true }),
    count({ onlyActive: true, onlyOverdue: true }),
  ]);
  return { ...overview, active, overdue };
}

export async function getCrmStartups(q: CrmStartupQuery) {
  const db = createAdminClient();
  const [page, counts, owners] = await Promise.all([crmStartups(db, q), crmStartupCounts(db), crmStartupOwners(db)]);
  return { page, counts, owners };
}

export async function getCrmStartup(id: number) {
  return crmStartup(createAdminClient(), id);
}

export async function getCrmInvestors(q: CrmInvestorQuery) {
  const db = createAdminClient();
  const [page, counts] = await Promise.all([crmInvestors(db, q), crmInvestorCounts(db)]);
  return { page, counts };
}

export async function getCrmInvestor(id: number) {
  return crmInvestor(createAdminClient(), id);
}

export async function getCrmFollowups(opts: { until: string; ownerId?: number; limit: number }) {
  const db = createAdminClient();
  const [data, owners] = await Promise.all([crmFollowups(db, opts), dealOwners(db)]);
  const names = await crmNames(db, data.diary.map((r) => r.startup_id ?? NaN), data.diary.map((r) => r.investor_id ?? NaN));
  return { ...data, owners, names };
}

export async function getCrmDocRequests() {
  const db = createAdminClient();
  const rows = await crmDocRequests(db);
  const names = await crmNames(db, rows.map((r) => r.startup_id ?? NaN), rows.map((r) => r.investor_id ?? NaN));
  return { rows, names };
}

export async function getCrmSettings() {
  return crmSettings(createAdminClient());
}

export async function getCrmSearch(q: string | undefined) {
  return crmSearch(createAdminClient(), q);
}

/**
 * Editing (off until the shift day): what the signed-in person may change. A read failure means no
 * editing, never a broken page.
 */
export async function getCrmEditAccess(authId: string): Promise<CrmEditAccess> {
  try {
    return await crmEditAccess(createAdminClient(), authId);
  } catch {
    return NO_EDITING;
  }
}

export async function getCrmSettingEditor() {
  const db = createAdminClient();
  const [rows, history] = await Promise.all([crmSettingRows(db).catch(() => []), crmHistory(db, "app_config", undefined, 15).catch(() => [])]);
  const needs = (kind: NameKind) => (rows.some((r) => NAME_LISTS[r.key] === kind) ? listNames(kind) : Promise.resolve(null));
  const [startups, investors] = await Promise.all([needs("startups"), needs("investors")]);
  return { rows, history, names: { startups, investors } };
}

export async function getCrmRecordEdit(table: "startups" | "investors" | "deals", rowId: string, withTeam = false) {
  const db = createAdminClient();
  const [history, team, login] = await Promise.all([
    crmHistory(db, table, rowId).catch(() => []),
    withTeam ? crmTeam(db).catch(() => []) : Promise.resolve([]),
    table === "startups"
      ? db.from("app_users").select("id").eq("startup_id", Number(rowId)).eq("role", "founder").limit(1)
          .then((r) => (r.error ? null : (r.data ?? []).length > 0), () => null)
      : Promise.resolve(null),
  ]);
  /** hasLogin: true / false for a startup (null when unknown or not a startup). */
  return { history, team, hasLogin: login };
}

/** Drafts of new startups, for the startups list. A read failure shows no drafts, never a broken page. */
export async function getStartupDrafts(): Promise<StartupDraftRow[] | null> {
  try {
    return await crmStartupDrafts(createAdminClient());
  } catch {
    return null;
  }
}

/** One open draft to continue: null when gone; "failed" when it could not be read. */
export async function getStartupDraft(id: number): Promise<StartupDraftRow | null | "failed"> {
  try {
    return await crmStartupDraft(createAdminClient(), id);
  } catch {
    return "failed";
  }
}
