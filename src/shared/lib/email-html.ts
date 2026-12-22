/**
 * Showing the investor emails in the portals: the TEMPLATES text and the startups' write-ups.
 *
 * The write-ups are HTML typed into the sheet, so they are cleaned before they are shown: only
 * plain formatting tags are kept, every attribute is dropped except a link's web address, and
 * anything else (scripts, styles, frames, event handlers) is removed.
 */

const KEEP = new Set([
  "p", "br", "b", "strong", "i", "em", "u", "ul", "ol", "li", "a", "div", "span", "h1", "h2", "h3", "h4",
  "blockquote", "hr", "table", "thead", "tbody", "tr", "td", "th", "small", "sup", "sub",
]);
const EMPTY = new Set(["br", "hr"]);

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

/** A web or mail link that is safe to put in href, or null. */
export function safeHref(raw: string): string | null {
  const u = decodeEntities(raw).trim();
  if (!/^(https?:\/\/|mailto:)[^\s"'<>`\\]+$/i.test(u)) return null;
  return u;
}

/** Keeps the formatting of a write-up and drops everything that could run or restyle the page. */
export function cleanEmailHtml(input: string | null | undefined): string {
  let s = String(input ?? "");
  s = s.replace(/<(script|style|iframe|object|embed|noscript|template|title|head|svg|math)\b[\s\S]*?<\/\1\s*>/gi, "");
  s = s.replace(/<!--[\s\S]*?(-->|$)/g, "");
  return s.replace(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>|[<>]/g, (m, close: string, tag: string, attrs: string) => {
    if (!tag) return m === "<" ? "&lt;" : "&gt;";
    const t = tag.toLowerCase();
    if (!KEEP.has(t)) return "";
    if (close) return EMPTY.has(t) ? "" : `</${t}>`;
    if (t === "a") {
      const h = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
      const href = h ? safeHref(h[1] ?? h[2] ?? h[3] ?? "") : null;
      return href ? `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">` : "<a>";
    }
    return `<${t}>`;
  });
}

/** Whether a text holds HTML tags (ONBOARDING_INTRO does; the sending templates are plain text). */
export function looksLikeHtml(s: string | null | undefined): boolean {
  return /<\/?[a-zA-Z][a-zA-Z0-9]*\b[^>]*>/.test(String(s ?? ""));
}

/** What each {{field}} in the templates is filled with, in plain words. */
export const TEMPLATE_FIELD: Record<string, string> = {
  ContactPerson: "investor's first name",
  InvestorName: "investor firm",
  WhyLine: "a line on why it fits the investor",
  MemoBody: "the startup's write-up",
  DeckLine: "deck link, when the write-up has none",
  StartupName: "startup name",
  Sector: "sector",
  FundraiseAmount: "amount being raised",
  Revenue: "revenue",
  Highlight1: "highlight 1",
  Highlight2: "highlight 2",
  Highlight3: "highlight 3",
  DeckLink: "deck link",
  SenderName: "Sidana sender's name",
  BlindSubject: "anonymous subject line",
  BlindHook: "anonymous one-line hook",
  BlindShort: "anonymous short name",
  Firm: "investor firm",
  FirstName: "investor's first name",
  WhyParagraph: "a paragraph on why it fits the investor",
};

const TOKEN = /\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g;

/** The fields a template uses, in order of first use. */
export function templateFields(...texts: (string | null | undefined)[]): string[] {
  const seen: string[] = [];
  for (const t of texts) for (const m of String(t ?? "").matchAll(TOKEN)) if (!seen.includes(m[1])) seen.push(m[1]);
  return seen;
}

/**
 * A template as the team sees it: the text with its line breaks (or its cleaned HTML) and every
 * {{field}} marked, so it reads as a blank to be filled.
 */
export function templateHtml(text: string | null | undefined): string {
  const src = String(text ?? "");
  const base = looksLikeHtml(src) ? cleanEmailHtml(src) : escapeHtml(src).replace(/\r?\n/g, "<br>");
  return base.replace(TOKEN, (_, k: string) => `<mark data-field="${escapeHtml(k)}">{{${escapeHtml(k)}}}</mark>`);
}

// ---------------------------------------------------------------- the founder's view

export interface PitchCells {
  startup?: string | null;
  sector?: string | null;
  raise_inr_cr?: string | null;
  deck_link?: string | null;
  memo_html?: string | null;
  brief_html?: string | null;
  brief_noraise_html?: string | null;
  blind_subject?: string | null;
  blind_subject_noraise?: string | null;
  blind_hook?: string | null;
  blind_short?: string | null;
  blind_html?: string | null;
  blind_noraise_html?: string | null;
}

export interface Template {
  subject: string | null;
  body: string | null;
}

export interface FilledEmail {
  subject: string;
  /** Cleaned HTML; per-investor parts are <span data-slot>…</span> placeholders. */
  html: string;
}

/** One version of the email investors get, filled in for a startup (the founder portal). */
export interface EmailVersion extends FilledEmail {
  key: string;
  label: string;
  note: string;
}

const s = (v: string | null | undefined) => String(v ?? "").trim();
const slot = (label: string) => `<span data-slot>${escapeHtml(label)}</span>`;
/** The sender drops "| Raising …" from the subject when the raise is not given. */
const RAISE_UNSAID = /^\s*(?:undisclosed|not disclosed|tbd|n\/a|na|)\s*$/i;

/**
 * Fills a template the way the sender does for this startup. Parts that change with each investor
 * (their name, the opening line, the sender) are left as marked placeholders.
 */
export function fillForFounder(
  tpl: Template,
  st: PitchCells,
  opts: { writeUp: string | null | undefined; anonymous: boolean; noRaise?: boolean },
): FilledEmail {
  const deckHref = safeHref(s(st.deck_link));
  const text: Record<string, string> = {
    StartupName: s(st.startup),
    Sector: s(st.sector),
    FundraiseAmount: s(st.raise_inr_cr),
    BlindSubject: s(opts.noRaise ? st.blind_subject_noraise : st.blind_subject) || s(st.blind_subject),
    BlindHook: s(st.blind_hook),
    BlindShort: s(st.blind_short),
  };
  const html: Record<string, string> = {
    ContactPerson: slot("Investor's first name"),
    FirstName: slot("Investor's first name"),
    InvestorName: slot("Investor firm"),
    Firm: slot("Investor firm"),
    SenderName: slot("Sidana team member"),
    WhyLine: slot("A line on why it fits this investor"),
    WhyParagraph: slot("A paragraph on why it fits this investor"),
    MemoBody: `<div data-writeup>${cleanEmailHtml(opts.writeUp)}</div>`,
    // As the sender: the deck line is added only when the write-up (brief) is blank.
    DeckLine: s(st.brief_html) || !deckHref ? "" : `Deck: <a href="${escapeHtml(deckHref)}" target="_blank" rel="noopener noreferrer">${escapeHtml(deckHref)}</a><br>`,
  };

  let subject = String(tpl.subject ?? "").replace(TOKEN, (_, k: string) => text[k] ?? "");
  if (opts.anonymous) subject = text.BlindSubject;
  else if (opts.noRaise || RAISE_UNSAID.test(s(st.raise_inr_cr))) subject = subject.replace(/\s*\|\s*Rais(?:e|es|ing)\b[^|]*$/i, "").trim();

  const body = escapeHtml(String(tpl.body ?? ""))
    .replace(/\r?\n/g, "<br>")
    .replace(TOKEN, (_, k: string) => (k in html ? html[k] : k in text ? escapeHtml(text[k]) : ""));
  return { subject: subject.trim(), html: body };
}

// ---------------------------------------------------------------- editing a template (CRM)

/** The fields the sender (WF2) fills, and the templates it sends (db/migrations/0025). */
export const SENDER_FIELDS = [
  "InvestorName", "ContactPerson", "StartupName", "Sector", "FundraiseAmount", "Revenue", "Highlight1", "Highlight2",
  "Highlight3", "DeckLink", "SenderName", "WhyLine", "BlindSubject", "BlindHook", "BlindShort", "DeckLine", "MemoBody",
] as const;
export const SENDER_TEMPLATES = ["INITIAL", "INITIAL_ROUTING", "FU1", "FU2", "FU3", "COLD_INITIAL", "COLD_THREAD_INITIAL", "COLD_FU1", "COLD_FU2", "COLD_FU3"];
const FIRST_EMAILS = ["INITIAL", "INITIAL_ROUTING", "COLD_INITIAL", "COLD_THREAD_INITIAL"];
const NAMES_THE_STARTUP = ["StartupName", "DeckLink", "DeckLine"];

/** An anonymous template: no startup name or deck, and its subject is each startup's own. */
export const isAnonymousTemplate = (key: string) => key.startsWith("COLD_");

/** The fields a template may use: the sender's, or (templates WF2 doesn't send) the ones it already uses. */
export function allowedFields(key: string, current: { subject: string | null; body: string | null }): string[] {
  if (SENDER_TEMPLATES.includes(key)) {
    const all = [...SENDER_FIELDS] as string[];
    return isAnonymousTemplate(key) ? all.filter((f) => !NAMES_THE_STARTUP.includes(f)) : all;
  }
  return templateFields(current.subject, current.body);
}

/**
 * Why a template change would be refused, in plain words, or null. The same rules as the database
 * function crm_set_template, which checks again on save.
 */
export function templateProblem(key: string, current: { subject: string | null; body: string | null }, subject: string, body: string): string | null {
  const subj = isAnonymousTemplate(key) ? String(current.subject ?? "").trim() : subject.trim();
  const text = body.replace(/\r\n/g, "\n").trimEnd();
  if (!text.trim()) return "The email text cannot be empty.";
  if (!subj) return "The subject cannot be empty.";
  if (text.length > 20000) return "Keep the email text under 20,000 characters.";
  if (subj.length > 300) return "Keep the subject under 300 characters.";
  if (/<\s*(script|iframe|object|embed|form)\b/i.test(text)) return "The email text cannot contain scripts, frames or forms.";
  const all = `${subj}\n${text}`;
  const allowed = SENDER_TEMPLATES.includes(key) ? ([...SENDER_FIELDS] as string[]) : templateFields(current.subject, current.body);
  for (const m of all.matchAll(/\{\{([^}]*)\}\}/g)) {
    if (!allowed.includes(m[1])) return `{{${m[1]}}} is not a field the sender fills. Use one of: ${allowed.map((a) => `{{${a}}}`).join(", ")}.`;
  }
  if (/\{\{|\}\}/.test(all.replace(/\{\{[A-Za-z0-9_]+\}\}/g, ""))) return "A field is not closed. Write fields as {{Name}}.";
  const used = templateFields(all);
  if (FIRST_EMAILS.includes(key) && !used.includes("MemoBody")) return "A first email must keep {{MemoBody}}, where the startup's write-up goes.";
  if (isAnonymousTemplate(key)) {
    const bad = used.find((u) => NAMES_THE_STARTUP.includes(u));
    if (bad) return `An anonymous email cannot use {{${bad}}}. It must not name the startup or share the deck.`;
  }
  return null;
}
