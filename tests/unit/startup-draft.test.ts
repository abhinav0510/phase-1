import { describe, expect, it } from "vitest";
import { draftToForm, EMPTY_STARTUP_FORM, hasContent, leftInStep, leftToFill } from "@/shared/lib/startup-draft";

describe("drafts of a new startup", () => {
  it("an empty form has nothing to save; geography alone does not count", () => {
    expect(hasContent(EMPTY_STARTUP_FORM)).toBe(false);
    expect(hasContent({ ...EMPTY_STARTUP_FORM, name: "  " })).toBe(false);
    expect(hasContent({ ...EMPTY_STARTUP_FORM, sector_codes: ["SAAS_ENTERPRISE"] })).toBe(true);
    expect(hasContent({ ...EMPTY_STARTUP_FORM, raise_cr: "3" })).toBe(true);
  });

  it("a stored draft comes back as the form, keeping only its own fields", () => {
    const f = draftToForm({ name: "Zz Labs", raise_cr: 3, sector_codes: ["A", 7, "B"], password: "x", geography: "" });
    expect(f.name).toBe("Zz Labs");
    expect(f.raise_cr).toBe("3");
    expect(f.sector_codes).toEqual(["A", "B"]);
    expect(f.geography).toBe("");
    expect(f.founder_email).toBe("");
    expect("password" in f).toBe(false);
    expect(draftToForm(null)).toEqual(EMPTY_STARTUP_FORM);
  });

  it("counts what is left per step and in all", () => {
    const f = draftToForm({ name: "Zz Labs", founder_name: "A", raise_cr: "3", revenue: "Pre-revenue" });
    expect(leftInStep(f, 0)).toBe(5);
    expect(leftInStep(f, 1)).toBe(0);
    expect(leftInStep(f, 3)).toBe(3);
    expect(leftToFill(f)).toBe(5 + 0 + 4 + 3);
  });
});
