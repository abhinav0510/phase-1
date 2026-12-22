"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/server/auth/session";
import { createAdminClient } from "@/server/integrations/supabase/admin";
import { crmEditError, NAME_LISTS, nameListProblem, type CrmEditResult } from "@/shared/lib/crm-edit";
import { createFounderLogin } from "@/server/auth/founder-login";
import { getCrmEditAccess, getCrmSettings, listNames } from "@/server/data/admin";
import { templateProblem } from "@/shared/lib/email-html";

/**
 * Saving edits from the CRM. Each action checks the session, then calls one database function with
 * the signed-in person's id; the function checks the editing switch, the person's permission and the
 * version, writes the change and its history, and (after the shift) writes the sheet copy too.
 */

async function call(fn: string, args: Record<string, unknown>): Promise<CrmEditResult> {
  const session = await requireAdmin();
  const { data, error } = await createAdminClient().rpc(fn, { uid: session.authId, ...args });
  if (error) return { ok: false, ...crmEditError(error.message) };
  revalidatePath("/admin/crm", "layout");
  if ((data as { email_text_differs?: boolean } | null)?.email_text_differs) {
    return { ok: true, notice: "Saved, but this startup's ready-made email text does not have the new deck link. Ask the workflow team to check it before the next send." };
  }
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
  const kind = NAME_LISTS[p.data.key];
  if (kind) {
    await requireAdmin();
    if (!Array.isArray(p.data.value)) return { ok: false, error: "Invalid change." };
    const real = await listNames(kind);
    if (!real) return { ok: false, error: `The list of ${kind} couldn't be read. Try again.` };
    const problem = nameListProblem(kind, p.data.value.map(String), real.map((r) => r.name));
    if (problem) return { ok: false, error: problem };
  }
  return call("crm_set_setting", { p_key: p.data.key, p_value: p.data.value, p_expected: p.data.expected });
}

const DeckLink = z.string().trim().max(500, "The deck link is too long.").regex(/^https?:\/\/[^\s"'<>`\\]+$/, "The deck link must start with http:// or https:// and have no spaces.")
  // Pasting without clearing the box joins the old link and the new one.
  .refine((v) => !/.https?:\/\//i.test(v), "That is two links joined together. Clear the box and paste one link.");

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
      deck_link: DeckLink,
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

// ---------------------------------------------------------------- Onboarding a new startup

export type OnboardResult =
  | { ok: true; startupId: number; name: string; founderEmail: string; login: { ok: true; password: string } | { ok: false; error: string } }
  | { ok: false; error: string };

const req = (label: string, max = 200) => z.string().trim().min(1, `${label} is required.`).max(max, `${label} is too long.`);

const OnboardSchema = z.object({
  name: req("Startup name", 120),
  sector: req("Sector"),
  stage: req("Stage"),
  owner_id: z.number({ message: "Pick an owner." }).int().positive("Pick an owner."),
  founder_name: req("Founder name"),
  founder_email: z.string().trim().toLowerCase().email("Enter the founder's email address."),
  founder_phone: req("Founder phone", 40),
  location: z.string().trim().max(120).optional(),
  raise_cr: z.number({ message: "Enter the raise in INR crore." }).positive("Enter the raise in INR crore.").max(10000),
  arr_cr: z.number().min(0).max(100000).nullable(),
  revenue: req("Revenue"),
  desk: z.enum(["ANGEL", "MIDDLE"], { message: "Pick a desk." }),
  send_day: z.enum(["Mon", "Tue", "Wed", "Thu", "Fri"], { message: "Pick a send day." }),
  mailbox: req("Sending mailbox", 120),
  deck_link: DeckLink,
  sector_codes: z.array(z.string().regex(/^[A-Z0-9_]+$/)).min(1, "Pick at least one sector code.").max(5, "Pick up to 5 sector codes."),
  business_model: z.string().regex(/^[A-Z0-9_]+$/, "Pick a business model."),
  stage_code: z.string().regex(/^[A-Z0-9_]+$/, "Pick a stage code."),
  geography: req("Geography", 120),
});

/** Create the startup (one database call), then its founder login. The password is returned once, for the screen only. */
export async function onboardStartup(raw: unknown, draftId?: number | null): Promise<OnboardResult> {
  const session = await requireAdmin();
  const p = OnboardSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the form." };
  const db = createAdminClient();
  const made = await db.rpc("crm_onboard_startup", { uid: session.authId, p: p.data });
  if (made.error) return { ok: false, error: crmEditError(made.error.message).error };
  const startupId = Number((made.data as { startup_id: number }).startup_id);
  // The draft it came from leaves the drafts list. If this fails the startup is still made; the
  // draft can then be discarded by hand.
  if (Number.isInteger(draftId) && (draftId as number) > 0) {
    await db.rpc("crm_finish_startup_draft", { uid: session.authId, p_id: draftId, p_startup: startupId });
  }
  const login = await createFounderLogin(startupId, p.data.name);
  revalidatePath("/admin/crm", "layout");
  return { ok: true, startupId, name: p.data.name, founderEmail: p.data.founder_email, login };
}

/** For a startup whose login could not be made during onboarding (or never had one). */
export async function createStartupLogin(startupId: number): Promise<{ ok: true; password: string } | { ok: false; error: string }> {
  const session = await requireAdmin();
  if (!Number.isInteger(startupId) || startupId <= 0) return { ok: false, error: "Unknown startup." };
  const db = createAdminClient();
  const access = await getCrmEditAccess(session.authId);
  if (!access.on || !access.onboard) return { ok: false, error: "You need the onboarding permission to create logins." };
  const s = await db.from("startups").select("name").eq("id", startupId).maybeSingle();
  if (s.error || !s.data) return { ok: false, error: "Unknown startup." };
  return createFounderLogin(startupId, (s.data as { name: string }).name);
}

// ---------------------------------------------------------------- Drafts of a new startup

export type DraftResult = { ok: true; id: number; version: number; savedAt: string } | { ok: false; error: string; conflict?: boolean };

const DraftSchema = z.object({
  id: z.number().int().positive().nullable(),
  version: z.number().int().positive().nullable(),
  step: z.number().int().min(0).max(3),
  // Only text fields and the sector code list; the database keeps only the form's own fields.
  data: z.record(z.string(), z.union([z.string().max(500), z.array(z.string().max(60)).max(20)])),
});

/** Save the form as it is, at any step, for anyone on the team to finish later. */
export async function saveStartupDraft(raw: unknown): Promise<DraftResult> {
  const session = await requireAdmin();
  const p = DraftSchema.safeParse(raw);
  if (!p.success) return { ok: false, error: "This draft could not be saved. Check the fields and try again." };
  const { data, error } = await createAdminClient().rpc("crm_save_startup_draft", {
    uid: session.authId, p_id: p.data.id, p_version: p.data.id ? p.data.version : null, p_data: p.data.data, p_step: p.data.step,
  });
  if (error) return { ok: false, ...crmEditError(error.message) };
  const d = data as { id: number; version: number; updated_at: string };
  revalidatePath("/admin/crm/startups");
  return { ok: true, id: Number(d.id), version: Number(d.version), savedAt: d.updated_at };
}

/** Remove a draft from the list (it is kept in the database). */
export async function discardStartupDraft(id: number, version: number): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await requireAdmin();
  if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(version)) return { ok: false, error: "Unknown draft." };
  const { error } = await createAdminClient().rpc("crm_discard_startup_draft", { uid: session.authId, p_id: id, p_version: version });
  if (error) return { ok: false, error: crmEditError(error.message).error };
  revalidatePath("/admin/crm/startups");
  return { ok: true };
}

const TemplateSchema = z.object({
  key: z.string().min(1).max(200),
  version: z.number().int().positive(),
  subject: z.string().max(300, "Keep the subject under 300 characters."),
  body: z.string().max(20000, "Keep the email text under 20,000 characters."),
});

/** One email template (TEMPLATES): checked here for a quick answer, and again by the database. */
export async function saveCrmTemplate(raw: unknown): Promise<CrmEditResult> {
  const p = TemplateSchema.safeParse(raw);
  if (!p.success) return bad(p.error);
  await requireAdmin();
  const cur = (await getCrmSettings()).templates.find((t) => t.key === p.data.key);
  if (!cur) return { ok: false, error: "This template no longer exists. Reload the page." };
  const problem = templateProblem(p.data.key, { subject: cur.subject, body: cur.body_html }, p.data.subject, p.data.body);
  if (problem) return { ok: false, error: problem };
  return call("crm_set_template", { p_key: p.data.key, p_version: p.data.version, p_subject: p.data.subject, p_body: p.data.body });
}
