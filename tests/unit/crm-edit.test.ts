import { describe, expect, it } from "vitest";
import { changedByLabel, changedFields, crmEditError, inputToSetting, settingToInput, nameListProblem } from "@/shared/lib/crm-edit";

describe("crmEditError", () => {
  it("explains the database's answers in plain words", () => {
    expect(crmEditError("editing_off: editing in the CRM is not switched on yet; make the change in the Pilot sheet").error).toMatch(/Pilot sheet/);
    expect(crmEditError("not_allowed: you need the controls.caps permission for this change")).toEqual({
      error: "Not allowed: you need the controls.caps permission for this change.",
      conflict: false,
    });
    const c = crmEditError("conflict: changed by Test Boss at 18 Dec 21:05 IST; reload and try again");
    expect(c.conflict).toBe(true);
    expect(c.error).toBe("Someone else saved first: changed by Test Boss at 18 Dec 21:05 IST. Reload to see their change, then try again.");
    expect(crmEditError("invalid: give a reason when pausing a deal").error).toBe("Give a reason when pausing a deal.");
    expect(crmEditError("not_in_sheet: Alpha is not in the STARTUPS tab, so the workflows would not see this change").error).toMatch(/Nothing was saved\.$/);
  });
  it("never shows raw database errors", () => {
    expect(crmEditError('duplicate key value violates unique constraint "x"').error).toBe("Could not save. Nothing was changed; try again in a minute.");
    expect(crmEditError(undefined).error).toMatch(/Could not save/);
  });
});

describe("changedFields", () => {
  it("lists only the fields people edit", () => {
    expect(
      changedFields(
        { next_action: "Initial", next_due: "2026-12-20", version: 1, updated_at: "a", is_paused: false },
        { next_action: "Follow-up 1", next_due: "2026-12-20", version: 2, updated_at: "b", is_paused: true },
      ),
    ).toEqual([
      { field: "Next action", from: "Initial", to: "Follow-up 1" },
      { field: "Paused", from: "No", to: "Yes" },
    ]);
    expect(changedFields(null, { notes: "x" })).toEqual([]);
  });
});

describe("changedByLabel", () => {
  it("names people, the refresh and the workflows", () => {
    const names = { "00000000-0000-4000-8000-0000000000a2": "Test Editor" };
    expect(changedByLabel("user:00000000-0000-4000-8000-0000000000a2", names)).toBe("Test Editor");
    expect(changedByLabel("user:unknown", names)).toBe("A team member");
    expect(changedByLabel("sheet-loader", names)).toBe("Sheet refresh");
    expect(changedByLabel(null, names)).toBe("System");
  });
});

describe("setting inputs", () => {
  it("round-trips each kind", () => {
    expect(settingToInput("list", ["Alpha", "Beta"])).toBe("Alpha, Beta");
    expect(inputToSetting("list", " Alpha ,Beta,, ")).toEqual({ ok: true, value: ["Alpha", "Beta"] });
    expect(inputToSetting("int", "30")).toEqual({ ok: true, value: 30 });
    expect(inputToSetting("int", "3.5").ok).toBe(false);
    expect(inputToSetting("gaps", "2, 6, 10")).toEqual({ ok: true, value: [2, 6, 10] });
    expect(inputToSetting("gaps", "2, 6").ok).toBe(false);
    expect(inputToSetting("switch", "on")).toEqual({ ok: true, value: true });
    expect(settingToInput("switch", false)).toBe("off");
  });
});

describe("name lists (startups and investors are picked, never typed)", () => {
  const real = ["Demo Alpha", "Demo Beta", "Demo Fund, LLC"];
  it("accepts only exact names of real records", () => {
    expect(nameListProblem("startups", ["Demo Alpha", "Demo Beta"], real)).toBeNull();
    expect(nameListProblem("startups", [], real)).toBeNull();
    expect(nameListProblem("startups", ["Demo Alpa"], real)).toContain("Demo Alpa");
    expect(nameListProblem("startups", ["demo alpha"], real)).toContain("no startup has this exact name");
  });
  it("refuses a name the workflows would split at its comma", () => {
    expect(nameListProblem("investors", ["Demo Fund, LLC"], real)).toContain("comma");
  });
});
