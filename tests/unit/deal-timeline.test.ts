import { describe, expect, it } from "vitest";
import { decodeEntities, eventDateUnknown, eventLabel, eventSummary, isFromUs, stepLabel } from "@/shared/lib/deal-timeline";

describe("deal timeline words (CRM deal page)", () => {
  it("names email steps and events in plain words", () => {
    expect(stepLabel("initial")).toBe("First email");
    expect(stepLabel("fu2")).toBe("Follow-up 2");
    expect(stepLabel(null)).toBe("—");
    expect(eventLabel("meeting_booked")).toBe("Meeting booked");
    expect(eventLabel("something_new")).toBe("something new");
  });

  it("summarises each kind of event from the loader's payloads", () => {
    expect(eventSummary("shared", { step: "initial", source: "sheet" })).toBeNull();
    expect(eventSummary("followup_sent", { step: "fu1", source: "sheet" })).toBe("Follow-up 1");
    expect(eventSummary("reply", { text: "Asked for cap table", reply_kind: "interested" })).toBe("Asked for cap table (interested)");
    expect(eventSummary("reply", { reply_kind: "not_now" })).toBe("not now");
    expect(eventSummary("passed", { pass_reason: "Too early" })).toBe("Too early");
    expect(eventSummary("passed", {})).toBeNull();
    expect(eventSummary("status_changed", { from: "active", to: "passed" })).toBe("active → passed");
    expect(eventSummary("note", { legacy: { merged_into: "D01922", next_action: "DROPPED - not per strategy" } }))
      .toBe("Duplicate sheet row merged into D01922; sheet said: DROPPED - not per strategy");
    expect(eventSummary("note", { text: "Called the partner" })).toBe("Called the partner");
    expect(eventSummary("bounced", null)).toBeNull();
  });

  it("knows when the sheet had no date for an event", () => {
    expect(eventDateUnknown({ date_unknown: true })).toBe(true);
    expect(eventDateUnknown({ source: "sheet" })).toBe(false);
    expect(eventDateUnknown(null)).toBe(false);
  });

  it("turns Gmail's escaped snippets back into text", () => {
    expect(decodeEntities("V3&#39;s thesis &amp; Udyat&#x27;s")).toBe("V3's thesis & Udyat's");
    expect(decodeEntities("a &lt;b&gt; &unknown;")).toBe("a <b> &unknown;");
    expect(decodeEntities(null)).toBe("");
  });

  it("tells our emails from the investor's", () => {
    expect(isFromUs("team@sidanaventures.com")).toBe(true);
    expect(isFromUs("TEAM@SidanaVentures.com ")).toBe(true);
    expect(isFromUs("partner@fund.test")).toBe(false);
    expect(isFromUs("someone@notsidanaventures.com")).toBe(false);
    expect(isFromUs(null)).toBe(false);
  });
});
