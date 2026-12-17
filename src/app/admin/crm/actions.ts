"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/server/auth/session";
import { createAdminClient } from "@/server/integrations/supabase/admin";
import { crmEditError, type CrmEditResult } from "@/shared/lib/crm-edit";

/**
 * Saving edits from the CRM. Each action checks the session, then calls one database function with
 * the signed-in person's id; the function checks the editing switch, the person's permission and the
 * version, writes the change and its history, and (after the shift) writes the sheet copy too.
 */

async function call(fn: string, args: Record<string, unknown>): Promise<CrmEditResult> {
  const session = await requireAdmin();
  const { error } = await createAdminClient().rpc(fn, { uid: session.authId, ...args });
  if (error) return { ok: false, ...crmEditError(error.message) };
  revalidatePath("/admin/crm", "layout");
  return { ok: true };
}

const bad = (e: z.ZodError): CrmEditResult => ({ ok: false, error: e.issues[0]?.message ?? "Invalid change." });

const SettingSchema = z.object({
  key: z.string().regex(/^[a-z_]{2,60}$/),
  value: z.union([z.boolean(), z.number().int(), z.string().max(200), z.array(z.string().max(200)).max(500), z.array(z.number().int()).length(3)]),
  expected: z.string().nullable(),
});

export async function saveCrmSetting(raw: unknown): Promise<CrmEditResult> {
  const p = SettingSchema.safeParse(raw);
  if (!p.success) return bad(p.error);
  return call("crm_set_setting", { p_key: p.data.key, p_value: p.data.value, p_expected: p.data.expected });
}

const Text = (max: number) => z.string().max(max, `Keep it under ${max} characters.`);

const StartupSchema = z.object({
  id: z.number().int().positive(),
  version: z.number().int().positive(),
  changes: z
    .object({
      lifecycle_status: z.enum(["onboarding", "active", "paused", "closed"]),
      pause_reason: Text(300),
      bucket: z.enum(["HOT10", "A", "B", "C", "UNASSIGNED"]),
      owner_id: z.number().int().positive(),
      notes: Text(4000),
    })
    .partial(),
});

export async function saveCrmStartup(raw: unknown): Promise<CrmEditResult> {
  const p = StartupSchema.safeParse(raw);
  if (!p.success) return bad(p.error);
  return call("crm_update_startup", { p_id: p.data.id, p_version: p.data.version, p_changes: p.data.changes });
}

const InvestorSchema = z.object({
  id: z.number().int().positive(),
  version: z.number().int().positive(),
  changes: z
    .object({
      status: z.enum(["active", "engaged", "pending", "paused", "passed_all", "do_not_contact"]),
      do_not_contact: z.boolean(),
      contact_person: Text(200),
      notes: Text(4000),
    })
    .partial(),
});

export async function saveCrmInvestor(raw: unknown): Promise<CrmEditResult> {
  const p = InvestorSchema.safeParse(raw);
  if (!p.success) return bad(p.error);
  return call("crm_update_investor", { p_id: p.data.id, p_version: p.data.version, p_changes: p.data.changes });
}

const DealSchema = z.object({
  code: z.string().regex(/^[A-Z0-9-]{2,20}$/),
  version: z.number().int().positive(),
  changes: z
    .object({
      next_action: Text(200),
      next_due: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, "Pick a date."),
      notes: Text(4000),
      is_paused: z.boolean(),
      pause_reason: Text(300),
    })
    .partial(),
});

export async function saveCrmDeal(raw: unknown): Promise<CrmEditResult> {
  const p = DealSchema.safeParse(raw);
  if (!p.success) return bad(p.error);
  return call("crm_update_deal", { p_code: p.data.code, p_version: p.data.version, p_changes: p.data.changes });
}
