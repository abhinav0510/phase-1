import { describe, expect, it } from "vitest";
import { categorizedPairs, firmMatches, matchStatusCounts, unsharedStatus, type PipelineRow } from "@/shared/lib/deal-sharing";

let n = 0;
const row = (investor: string, shared: string, next = "", extra: Partial<PipelineRow> = {}): PipelineRow => ({
  deal_id: `D${++n}`,
  row_no: n,
  startup: "AVRO Helmets",
  owner: "Aditya",
  investor,
  deal_shared: shared,
  date_shared: shared === "Yes" ? "2026-12-01" : "",
  next_action: next,
  match_type: "Exact match",
  ...extra,
});

describe("unsharedStatus", () => {
  it("reads the next action the team and engine write", () => {
    expect(unsharedStatus("Initial")).toBe("queued");
    expect(unsharedStatus(" initial ")).toBe("queued");
    expect(unsharedStatus("DROPPED - not per strategy (engine)")).toBe("dropped");
    expect(unsharedStatus("HOLD - investor email bounced")).toBe("hold");
    expect(unsharedStatus("PAUSED - round closed 2026-12-08 (Aditya)")).toBe("paused");
    expect(unsharedStatus("CHECK - send log shows never sent")).toBe("check");
    expect(unsharedStatus("")).toBe("other");
    expect(unsharedStatus("Initialise later")).toBe("other");
  });
});

describe("firmMatches", () => {
  it("gives one entry per firm, shared beats any unshared row, and counts the queue", () => {
    const rows = [
      row("Accel - Kowshik", "No", "Initial"),
      row("Accel - Prayank", "Yes", "Await investor revert", { investor_response: "Passed - too early" }),
      row("Peak XV", "No", "Initial"),
      row("Blume - Karthik", "No", "DROPPED - not per strategy"),
      row("Lok Capital", "No", "HOLD - investor criteria under review (engine)"),
      row("Stellaris", "No", "Initial"),
      row("Stellaris - Ritesh", "No", "Initial"),
    ];
    const list = firmMatches(rows, categorizedPairs(rows, []));
    expect(list.map((m) => [m.firm, m.status])).toEqual([
      ["Accel", "shared"],
      ["Peak XV", "queued"],
      ["Stellaris", "queued"],
      ["Lok Capital", "hold"],
      ["Blume", "dropped"],
    ]);
    const accel = list[0];
    expect(accel.people).toEqual(["Kowshik", "Prayank"]);
    expect(accel.pair?.category).toBe("passed");
    expect(accel.reason).toBe("");
    const c = matchStatusCounts(list);
    expect(c.queued).toBe(2);
    expect(c.shared).toBe(1);
  });

  it("uses the latest row's next action when a firm has several unshared rows", () => {
    const rows = [row("Inflection Point", "No", "Initial"), row("Inflection Point", "No", "PAUSED - founder stopped outreach")];
    expect(firmMatches(rows, [])[0].status).toBe("paused");
  });

  it("skips rows with no startup or investor", () => {
    expect(firmMatches([row("", "No", "Initial"), row("X", "No", "Initial", { startup: "" })], [])).toEqual([]);
  });
});
