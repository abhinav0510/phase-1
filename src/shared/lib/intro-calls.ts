/** Calls with a company or person we don't have as a startup or investor yet. */

/** One row of cal_events (n8n CAL-SYNC copies the team calendars there). */
export interface CalendarEvent {
  ical_uid: string;
  summary: string | null;
  start_at: string;
  status: string | null;
  meet_link: string | null;
  /** Comma separated addresses. */
  attendees: string | null;
}

export interface IntroCall {
  id: string;
  /** The other side, from the calendar title. */
  name: string;
  title: string;
  at: string;
  /** People invited from outside our team. */
  guests: string[];
  link: string | null;
}

const OUR_DOMAIN = "@sidanaventures.com";
// Calendar robots and meeting rooms are not guests.
const NOT_A_PERSON = /@(resource|group)\.calendar\.google\.com$|@(fireflies|otter|read)\.ai$/i;
/** Team work, hiring, tests and our own events are not intro calls. */
const SKIP = /interview|internal|onboarding|\bmou\b|\btasks?\b|cancell?ed|rehearsal|\bsharks\b|reporting time|update meeting|^test\b/i;

/** "Asha (Demo Foods) and Sidana Ventures LLP" -> "Asha (Demo Foods)". */
export function introName(title: string): string {
  const name = title.replace(/\s+(?:and|x|<>|<|\|)\s+(?:\w+\s+)?sidana(?:\s+ventures)?(?:\s+llp)?\s*$/i, "").trim();
  return name || title.trim();
}

/** Keeps the events that are intro calls. `meetingIds` are the events already shown as investor meetings. */
export function toIntroCalls(events: CalendarEvent[], meetingIds: ReadonlySet<string>): IntroCall[] {
  const calls: IntroCall[] = [];
  for (const e of events) {
    const title = e.summary?.trim();
    if (!title || e.status === "cancelled" || meetingIds.has(e.ical_uid) || SKIP.test(title)) continue;
    const guests = (e.attendees ?? "")
      .split(",")
      .map((a) => a.trim().toLowerCase())
      .filter((a) => a && !a.endsWith(OUR_DOMAIN) && !NOT_A_PERSON.test(a));
    if (!guests.length) continue;
    calls.push({ id: e.ical_uid, name: introName(title), title, at: e.start_at, guests, link: e.meet_link });
  }
  return calls;
}
