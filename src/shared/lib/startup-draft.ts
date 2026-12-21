// The "Add a startup" form's fields and steps, shared by the form, its drafts and the drafts list.
// A draft is the form as typed; it is stored by crm_save_startup_draft (db/migrations/0021).

export const EMPTY_STARTUP_FORM = {
  name: "", sector: "", stage: "", owner_id: "", founder_name: "", founder_email: "", founder_phone: "", location: "",
  raise_cr: "", arr_cr: "", revenue: "", desk: "", send_day: "", mailbox: "", deck_link: "",
  sector_codes: [] as string[], business_model: "", stage_code: "", geography: "India",
};
export type StartupForm = typeof EMPTY_STARTUP_FORM;
export type StartupFormKey = keyof StartupForm;

/** The steps, the required fields of each, and the words in the server's answer that point at one. */
export const ONBOARD_STEPS: { title: string; sheet: string; required: StartupFormKey[]; about: RegExp }[] = [
  {
    title: "Company and founder",
    sheet: "STARTUPS + Founders Info",
    required: ["name", "owner_id", "sector", "stage", "founder_name", "founder_email", "founder_phone"],
    about: /startup name|a startup called|\bowner\b|founder|sector is|stage is/i,
  },
  { title: "Fundraise", sheet: "STARTUPS", required: ["raise_cr", "revenue"], about: /raise|revenue|number/i },
  { title: "Sharing setup", sheet: "STARTUPS", required: ["desk", "send_day", "mailbox", "deck_link"], about: /desk|send day|mailbox|link/i },
  { title: "Matching profile", sheet: "STARTUP_PROFILE", required: ["business_model", "stage_code", "geography", "sector_codes"], about: /sector code|business model|stage code|geography/i },
];

/** Required fields of a step still empty. */
export function leftInStep(f: StartupForm, step: number): number {
  return ONBOARD_STEPS[step].required.filter((k) => (Array.isArray(f[k]) ? f[k].length === 0 : !String(f[k]).trim())).length;
}

/** Required fields still empty, across all steps. */
export function leftToFill(f: StartupForm): number {
  return ONBOARD_STEPS.reduce((n, _s, i) => n + leftInStep(f, i), 0);
}

/** A stored draft back into the form: only the form's own fields, as text, with safe defaults. */
export function draftToForm(data: unknown): StartupForm {
  const d = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  const out: StartupForm = { ...EMPTY_STARTUP_FORM, sector_codes: [] };
  for (const k of Object.keys(EMPTY_STARTUP_FORM) as StartupFormKey[]) {
    const v = d[k];
    if (k === "sector_codes") out.sector_codes = Array.isArray(v) ? v.filter((x): x is string => typeof x === "string").slice(0, 20) : [];
    else if (typeof v === "string" || typeof v === "number") (out[k] as string) = String(v);
  }
  return out;
}

/** Is anything typed? A draft needs at least one field (geography starts filled in). */
export function hasContent(f: StartupForm): boolean {
  return (Object.keys(f) as StartupFormKey[]).some((k) =>
    k === "geography" ? false : Array.isArray(f[k]) ? f[k].length > 0 : String(f[k]).trim() !== "",
  );
}

export interface StartupDraftRow {
  id: number;
  version: number;
  step: number;
  form: StartupForm;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}
