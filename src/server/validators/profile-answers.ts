import "server-only";

import { PROFILE_FIELDS, isFilled, type Answers } from "@/shared/lib/profile-fields";

const MAX = { text: 200, url: 300, number: 12, textarea: 2000 } as const;

/**
 * Keep only known fields, trimmed and length-capped; selects must be one of the
 * listed options and multis a subset of them. Anything else is dropped, so the
 * stored JSON can only ever contain the keys defined in fields.ts.
 */
export function cleanProfileAnswers(
  raw: unknown,
  submit: boolean,
  /** Answers already saved: an unchanged one is kept as it is, even if it predates today's options. */
  saved: Answers = {},
): { answers: Answers } | { error: string } {
  const src = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const out: Answers = {};
  for (const f of PROFILE_FIELDS) {
    const v = src[f.key];
    if (v === undefined || v === null) continue;
    if (saved[f.key] !== undefined && JSON.stringify(saved[f.key]) === JSON.stringify(v)) {
      out[f.key] = saved[f.key];
      continue;
    }
    if (f.type === "multi") {
      if (!Array.isArray(v)) continue;
      const picked = Array.from(new Set(v.map((x) => String(x)))).filter((x) =>
        (f.options ?? []).includes(x),
      );
      if (picked.length) out[f.key] = picked;
      continue;
    }
    const s = String(v).trim();
    if (!s) continue;
    if (f.type === "select") {
      if (!(f.options ?? []).includes(s)) return { error: `Pick an option for “${f.label}”.` };
      out[f.key] = s;
    } else if (f.type === "number") {
      const n = Number(s.replace(/,/g, ""));
      if (!Number.isFinite(n) || n < 0 || n > 1e9 || s.length > MAX.number) {
        return { error: `“${f.label}” must be a number.` };
      }
      out[f.key] = String(n);
    } else if (f.type === "url") {
      if (s.length > MAX.url || !/^https?:\/\/[^\s]+\.[^\s]+$/i.test(s)) {
        return { error: `“${f.label}” must be a full link starting with https://` };
      }
      out[f.key] = s;
    } else {
      const max = f.type === "textarea" ? MAX.textarea : MAX.text;
      if (s.length > max) return { error: `“${f.label}” is too long (max ${max} characters).` };
      out[f.key] = s;
    }
  }
  if (submit) {
    const missing = PROFILE_FIELDS.find((f) => f.required && !isFilled(out[f.key]));
    if (missing) return { error: `Please fill in “${missing.label}” before submitting.` };
  }
  return { answers: out };
}

