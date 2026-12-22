import { describe, expect, it } from "vitest";
import { allowedFields, cleanEmailHtml, fillForFounder, safeHref, templateFields, templateHtml, templateProblem } from "@/shared/lib/email-html";
import { buildInvestorEmail } from "@/server/data/founder/investor-email";

describe("cleanEmailHtml", () => {
  it("keeps plain formatting and drops anything that could run", () => {
    const out = cleanEmailHtml(
      '<p style="color:red" onclick="x()">Hi <b>there</b></p><script>alert(1)</script><img src=x onerror=alert(1)><iframe src="https://e.test"></iframe><ul><li>one</li></ul>',
    );
    expect(out).toBe("<p>Hi <b>there</b></p><ul><li>one</li></ul>");
  });
  it("keeps safe links only and opens them in a new tab", () => {
    expect(cleanEmailHtml('<a href="https://e.test/a?b=1&amp;c=2" class="x">deck</a>')).toBe(
      '<a href="https://e.test/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">deck</a>',
    );
    expect(cleanEmailHtml('<a href="javascript:alert(1)">x</a>')).toBe("<a>x</a>");
    expect(cleanEmailHtml("<a href='&#106;avascript:alert(1)'>x</a>")).toBe("<a>x</a>");
    expect(cleanEmailHtml('<a href="data:text/html,hi">x</a>')).toBe("<a>x</a>");
  });
  it("escapes stray angle brackets and drops comments", () => {
    expect(cleanEmailHtml("2 < 3 and 5 > 4<!-- note -->")).toBe("2 &lt; 3 and 5 &gt; 4");
    expect(cleanEmailHtml('<p title="a>b">x</p>')).toBe('<p>b"&gt;x</p>');
    expect(cleanEmailHtml(null)).toBe("");
  });
});

describe("safeHref", () => {
  it("allows web and mail links only", () => {
    expect(safeHref(" https://e.test/x ")).toBe("https://e.test/x");
    expect(safeHref("mailto:a@example.test")).toBe("mailto:a@example.test");
    expect(safeHref("javascript:alert(1)")).toBeNull();
    expect(safeHref('https://e.test/"onmouseover=x')).toBeNull();
  });
});

describe("templates for the team", () => {
  it("lists the fields and marks them in the text", () => {
    expect(templateFields("{{StartupName}} | {{Sector}}", "Hi {{ContactPerson}}, {{StartupName}}")).toEqual(["StartupName", "Sector", "ContactPerson"]);
    expect(templateHtml("Hi {{ContactPerson}},\n2 < 3 & more")).toBe('Hi <mark data-field="ContactPerson">{{ContactPerson}}</mark>,<br>2 &lt; 3 &amp; more');
    expect(templateHtml('<p onclick="x">Hi {{FirstName}}</p><script>y</script>')).toBe('<p>Hi <mark data-field="FirstName">{{FirstName}}</mark></p>');
  });
});

const ST = {
  startup: "Demo & Co",
  sector: "Food",
  raise_inr_cr: "5 Cr",
  deck_link: "https://e.test/deck",
  brief_html: "<p>Brief <b>text</b></p>",
  blind_subject: "A food company | Raising 5 Cr",
  blind_html: "<p>Blind</p>",
  blind_hook: "the food company",
};
const INITIAL = { subject: "{{StartupName}} | {{Sector}} | Raising {{FundraiseAmount}}", body: "Hi {{ContactPerson}},\n\n{{WhyLine}}\n\n{{MemoBody}}\n{{DeckLine}}Bye" };

describe("fillForFounder", () => {
  it("fills the startup's parts and leaves the investor's as placeholders", () => {
    const e = fillForFounder(INITIAL, ST, { writeUp: ST.brief_html, anonymous: false });
    expect(e.subject).toBe("Demo & Co | Food | Raising 5 Cr");
    expect(e.html).toContain("Hi <span data-slot>Investor&#39;s first name</span>,");
    expect(e.html).toContain("<span data-slot>A line on why it fits this investor</span>");
    expect(e.html).toContain("<div data-writeup><p>Brief <b>text</b></p></div>");
    // The brief carries the deck, so no separate deck line (as the sender).
    expect(e.html).not.toContain("Deck:");
  });
  it("adds the deck line only when there is no brief", () => {
    const e = fillForFounder(INITIAL, { ...ST, brief_html: "" }, { writeUp: "<p>Memo</p>", anonymous: false });
    expect(e.html).toContain('Deck: <a href="https://e.test/deck"');
  });
  it("drops the raise from the subject when it is not given or for the no-raise version", () => {
    expect(fillForFounder(INITIAL, { ...ST, raise_inr_cr: "Undisclosed" }, { writeUp: "", anonymous: false }).subject).toBe("Demo & Co | Food");
    expect(fillForFounder(INITIAL, ST, { writeUp: "", anonymous: false, noRaise: true }).subject).toBe("Demo & Co | Food");
  });
  it("uses the anonymous subject for the anonymous email", () => {
    const e = fillForFounder({ subject: "{{BlindSubject}}", body: "{{MemoBody}}" }, ST, { writeUp: ST.blind_html, anonymous: true });
    expect(e.subject).toBe("A food company | Raising 5 Cr");
    expect(e.html).toBe("<div data-writeup><p>Blind</p></div>");
  });
  it("escapes the template text itself", () => {
    expect(fillForFounder({ subject: "x", body: "<script>a</script>{{StartupName}}" }, ST, { writeUp: "", anonymous: false }).html).toBe(
      "&lt;script&gt;a&lt;/script&gt;Demo &amp; Co",
    );
  });
});

describe("buildInvestorEmail", () => {
  const T = {
    INITIAL,
    FU1: { subject: "Following up on {{StartupName}}", body: "Hi {{ContactPerson}}" },
    FU2: { subject: "x", body: "" },
    COLD_INITIAL: { subject: "{{BlindSubject}}", body: "{{MemoBody}}" },
    COLD_FU1: { subject: "{{BlindSubject}}", body: "On {{BlindHook}}" },
  };
  it("builds the named and anonymous first emails and their follow-ups", () => {
    const m = buildInvestorEmail(ST, T);
    expect(m.first.map((v) => v.key)).toEqual(["named", "anonymous"]);
    expect(m.followUps.named.map((v) => [v.label, v.subject])).toEqual([["Follow-up 1", "Following up on Demo & Co"]]);
    expect(m.followUps.anonymous[0].html).toBe("On the food company");
    expect(m.deckLink).toBe("https://e.test/deck");
  });
  it("adds the no-raise versions only when written", () => {
    const m = buildInvestorEmail({ ...ST, brief_noraise_html: "<p>No raise</p>", blind_noraise_html: "<p>Blind no raise</p>" }, T);
    expect(m.first.map((v) => v.key)).toEqual(["named", "named-noraise", "anonymous", "anonymous-noraise"]);
  });
  it("leaves out an anonymous email that isn't written, and unsafe deck links", () => {
    const m = buildInvestorEmail({ ...ST, blind_html: "", deck_link: "javascript:alert(1)" }, T);
    expect(m.first.map((v) => v.key)).toEqual(["named"]);
    expect(m.followUps.anonymous).toEqual([]);
    expect(m.deckLink).toBeNull();
  });
  it("shows nothing without a write-up or deck", () => {
    expect(buildInvestorEmail({ startup: "X" }, T).first).toEqual([]);
  });
});


describe("templateProblem (same rules as crm_set_template)", () => {
  const cur = { subject: "{{StartupName}}", body: "Hi {{ContactPerson}} {{MemoBody}}" };
  it("accepts a good change", () => {
    expect(templateProblem("INITIAL", cur, "{{StartupName}} | {{Sector}}", "Hi {{ContactPerson}},\r\n\r\n{{MemoBody}}  ")).toBeNull();
  });
  it("refuses unknown or badly written fields", () => {
    expect(templateProblem("INITIAL", cur, "x", "{{Startup}} {{MemoBody}}")).toMatch(/^\{\{Startup\}\} is not a field/);
    expect(templateProblem("INITIAL", cur, "x", "{{ StartupName }} {{MemoBody}}")).toMatch(/is not a field/);
    expect(templateProblem("INITIAL", cur, "x", "{{StartupName} {{MemoBody}}")).toMatch(/not a field|not closed/);
    expect(templateProblem("INITIAL", cur, "x", "{{MemoBody}} }}")).toBe("A field is not closed. Write fields as {{Name}}.");
  });
  it("keeps the write-up in first emails, and blanks out", () => {
    expect(templateProblem("INITIAL", cur, "x", "Hi")).toMatch(/must keep \{\{MemoBody\}\}/);
    expect(templateProblem("FU1", cur, "x", "Hi")).toBeNull();
    expect(templateProblem("FU1", cur, " ", "Hi")).toBe("The subject cannot be empty.");
    expect(templateProblem("FU1", cur, "x", "  ")).toBe("The email text cannot be empty.");
    expect(templateProblem("FU1", cur, "x", "Hi <script>x</script>")).toMatch(/scripts/);
  });
  it("keeps anonymous emails anonymous, with their own subject", () => {
    const cold = { subject: "{{BlindSubject}}", body: "{{MemoBody}}" };
    expect(templateProblem("COLD_INITIAL", cold, "", "About {{StartupName}} {{MemoBody}}")).toMatch(/cannot use \{\{StartupName\}\}/);
    expect(templateProblem("COLD_FU1", cold, "", "Deck {{DeckLink}}")).toMatch(/cannot use \{\{DeckLink\}\}/);
    expect(templateProblem("COLD_FU1", cold, "", "On {{BlindHook}}")).toBeNull();
    expect(allowedFields("COLD_FU1", cold)).not.toContain("StartupName");
  });
  it("a template outside the sender keeps to its own fields", () => {
    const intro = { subject: "Hello {{Firm}}", body: "<p>Hi {{FirstName}}</p>" };
    expect(allowedFields("ONBOARDING_INTRO", intro)).toEqual(["Firm", "FirstName"]);
    expect(templateProblem("ONBOARDING_INTRO", intro, "Hello {{Firm}}", "Hi {{StartupName}}")).toMatch(/is not a field/);
  });
});
