import { describe, expect, it } from "vitest";
import { type CalendarEvent, introName, toIntroCalls } from "@/shared/lib/intro-calls";

const event = (over: Partial<CalendarEvent>): CalendarEvent => ({
  ical_uid: "e1",
  summary: "Asha (Demo Foods) and Sidana Ventures",
  start_at: "2027-01-04T06:30:00+00:00",
  status: "confirmed",
  meet_link: null,
  attendees: "someone@sidanaventures.com, Asha@demofoods.test",
  ...over,
});
const none = new Set<string>();

describe("intro calls", () => {
  it("keeps a call with someone outside the team and lists only the outside guests", () => {
    expect(toIntroCalls([event({})], none)).toEqual([
      { id: "e1", name: "Asha (Demo Foods)", title: "Asha (Demo Foods) and Sidana Ventures", at: "2027-01-04T06:30:00+00:00", guests: ["asha@demofoods.test"], link: null },
    ]);
  });

  it("leaves out an event that is already an investor meeting", () => {
    expect(toIntroCalls([event({})], new Set(["e1"]))).toEqual([]);
  });

  it("leaves out events with nobody from outside, cancelled ones and untitled ones", () => {
    for (const over of [
      { attendees: "a@sidanaventures.com" },
      { attendees: null },
      { attendees: "a@sidanaventures.com,fred@fireflies.ai,room@resource.calendar.google.com" },
      { status: "cancelled" },
      { summary: "  " },
    ])
      expect(toIntroCalls([event(over)], none), JSON.stringify(over)).toEqual([]);
  });

  it("leaves out team work, hiring, tests and our own events", () => {
    for (const summary of ["CTO Interview", "Plan (internal)", "Decide tasks for the day", "TEST 2 - guest join", "Demo Co and SV SHARKS 6.0", "Final Rehearsal: Demo"])
      expect(toIntroCalls([event({ summary })], none), summary).toEqual([]);
    for (const summary of ["Contest Labs and Sidana Ventures", "Taskify and Sidana Ventures", "In Office Meeting | Demo Kiosk"])
      expect(toIntroCalls([event({ summary })], none), summary).toHaveLength(1);
  });

  it("takes our own name off the title", () => {
    expect(introName("Demo Foods and Sidana Ventures LLP")).toBe("Demo Foods");
    expect(introName("Asha Demo and Founder Sidana")).toBe("Asha Demo");
    expect(introName("In office | Demo Kiosk")).toBe("In office | Demo Kiosk");
    expect(introName("Sidana Ventures")).toBe("Sidana Ventures");
  });
});
