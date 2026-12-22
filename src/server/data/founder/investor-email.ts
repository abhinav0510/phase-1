import "server-only";

import { cache } from "react";
import { fillForFounder, safeHref, type EmailVersion, type PitchCells, type Template } from "@/shared/lib/email-html";
import { createAdminClient, founderCache } from "./_internal";

export type { EmailVersion };

export interface InvestorEmail {
  /** not_ready: the database function is not installed yet; missing: the startup has no row in STARTUPS. */
  state: "ready" | "missing" | "not_ready";
  /** First emails: to investors who know Sidana, and the anonymous one to new investors. */
  first: EmailVersion[];
  /** Follow-ups, in order, for each kind of first email. */
  followUps: { named: EmailVersion[]; anonymous: EmailVersion[] };
  deckLink: string | null;
}

const NONE: Omit<InvestorEmail, "state"> = { first: [], followUps: { named: [], anonymous: [] }, deckLink: null };
const has = (v: string | null | undefined) => !!String(v ?? "").trim();

/**
 * The email Sidana sends investors about this startup, built the way the sender builds it: the
 * TEMPLATES text with this startup's cells from STARTUPS. Read-only; founder-safe (the cells are
 * the founder's own pitch and nothing the team keeps for itself).
 */
export const getOwnInvestorEmail = cache((startupId: number): Promise<InvestorEmail> =>
  founderCache("getOwnInvestorEmail.v1", startupId, async () => {
    const { data, error } = await createAdminClient().rpc("founder_investor_email", { p_startup_id: startupId });
    if (error) {
      if (["PGRST202", "42883"].includes(error.code ?? "")) return { state: "not_ready", ...NONE };
      throw new Error(`Could not read the investor email: ${error.code || error.message}`);
    }
    const j = data as { startup: PitchCells; templates: Record<string, Template> } | null;
    if (!j?.startup) return { state: "missing", ...NONE };
    return { state: "ready", ...buildInvestorEmail(j.startup, j.templates ?? {}) };
  }),
);

export function buildInvestorEmail(st: PitchCells, tpl: Record<string, Template>): Omit<InvestorEmail, "state"> {
  const first: EmailVersion[] = [];
  const named = tpl.INITIAL;
  const cold = tpl.COLD_INITIAL;
  const namedWriteUp = has(st.brief_html) ? st.brief_html : st.memo_html;

  if (named && (has(namedWriteUp) || has(st.deck_link))) {
    first.push({
      key: "named",
      label: "Investors who know Sidana",
      note: "Investors Sidana has emailed before get your company name, write-up and deck.",
      ...fillForFounder(named, st, { writeUp: namedWriteUp, anonymous: false }),
    });
    if (has(st.brief_noraise_html)) {
      first.push({
        key: "named-noraise",
        label: "Without the raise amount",
        note: "Some investors get this version, which leaves out how much you are raising.",
        ...fillForFounder(named, st, { writeUp: st.brief_noraise_html, anonymous: false, noRaise: true }),
      });
    }
  }
  if (cold && has(st.blind_html) && has(st.blind_subject)) {
    first.push({
      key: "anonymous",
      label: "New investors (anonymous)",
      note: "An investor Sidana has never emailed first gets this version, without your company name, founders, website or deck. If they reply with interest, they get the full details.",
      ...fillForFounder(cold, st, { writeUp: st.blind_html, anonymous: true }),
    });
    if (has(st.blind_noraise_html)) {
      first.push({
        key: "anonymous-noraise",
        label: "Anonymous, without the raise amount",
        note: "Some new investors get this anonymous version, which also leaves out how much you are raising.",
        ...fillForFounder(cold, st, { writeUp: st.blind_noraise_html, anonymous: true, noRaise: true }),
      });
    }
  }

  const followUps = (prefix: "" | "COLD_", anonymous: boolean): EmailVersion[] =>
    [1, 2, 3].flatMap((n) => {
      const t = tpl[`${prefix}FU${n}`];
      if (!t || !has(t.body)) return [];
      const filled = fillForFounder(t, st, { writeUp: null, anonymous: false });
      // The sender keeps an anonymous thread's own subject on its follow-ups.
      if (anonymous) filled.subject = filled.subject || String(st.blind_subject ?? "").trim();
      return [{ key: `${prefix}fu${n}`, label: `Follow-up ${n}`, note: "", ...filled }];
    });

  return {
    first,
    followUps: {
      named: first.some((v) => v.key === "named") ? followUps("", false) : [],
      anonymous: first.some((v) => v.key === "anonymous") ? followUps("COLD_", true) : [],
    },
    deckLink: safeHref(String(st.deck_link ?? "")),
  };
}
