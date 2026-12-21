import { describe, expect, it } from "vitest";
import { ACCESS_LEVELS, ALL_PERMISSIONS, levelOf, permissionLabel } from "@/shared/lib/team-access";

describe("team access levels", () => {
  it("names the ready-made levels, whatever the order", () => {
    expect(levelOf([])).toBe("view");
    for (const l of ACCESS_LEVELS) expect(levelOf([...l.perms].reverse())).toBe(l.key);
  });

  it("anything else is custom; unknown keys are ignored", () => {
    expect(levelOf(["records.edit"])).toBe("custom");
    expect(levelOf(["controls.pause"])).toBe("custom");
    expect(levelOf(["old.permission"])).toBe("view");
  });

  it("the levels build on each other, and only the top one manages the team", () => {
    const [view, data, n8n, all] = ACCESS_LEVELS.map((l) => l.perms as readonly string[]);
    expect(view).toEqual([]);
    expect(data.every((k) => n8n.includes(k))).toBe(true);
    expect(n8n.every((k) => all.includes(k))).toBe(true);
    expect(n8n).not.toContain("admins.manage");
    expect(all).toEqual(ALL_PERMISSIONS);
    expect(n8n).toEqual(expect.arrayContaining(["controls.pause", "controls.caps", "controls.caps_above_safe"]));
  });

  it("every permission has words for the screen", () => {
    for (const k of ALL_PERMISSIONS) expect(permissionLabel(k)).not.toBe(k);
    expect(permissionLabel("old.permission")).toBe("old.permission");
  });
});
