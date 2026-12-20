export type MeetingState = "scheduled" | "past" | "held" | "cancelled";

/**
 * What to call a meeting. The calendar only tells us when it was due and whether it was cancelled
 * (`held` false), so a past meeting is "held" only with proof: someone marked it held, or Fireflies
 * took notes. Without proof it is just "past".
 */
export function meetingState(m: { at: string | null; held: boolean | null; notes?: boolean }, now: number): MeetingState {
  if (m.held === false) return "cancelled";
  if (m.held || m.notes) return "held";
  return m.at && Date.parse(m.at) < now ? "past" : "scheduled";
}
