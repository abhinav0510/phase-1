import { describe, expect, it } from "vitest";
import { meetingState } from "@/shared/lib/meeting-status";

describe("meeting labels", () => {
  const now = Date.parse("2026-12-21T06:00:00Z");
  const before = "2026-12-18T06:00:00Z";
  const after = "2026-12-22T06:00:00Z";
  it("a past meeting is never scheduled", () => {
    expect(meetingState({ at: before, held: null }, now)).toBe("past");
    expect(meetingState({ at: after, held: null }, now)).toBe("scheduled");
  });
  it("held needs a mark or notes", () => {
    expect(meetingState({ at: before, held: true }, now)).toBe("held");
    expect(meetingState({ at: before, held: null, notes: true }, now)).toBe("held");
  });
  it("a cancelled event stays cancelled", () => {
    expect(meetingState({ at: before, held: false }, now)).toBe("cancelled");
    expect(meetingState({ at: after, held: false }, now)).toBe("cancelled");
  });
});
