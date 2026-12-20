import { addDays, fullDay, perWeek } from "@/client/components/admin/charts/build";
import { ChartCard } from "@/client/components/admin/charts/chart";
import { Legend } from "@/client/components/admin/charts/marks";
import { Empty, PageHead, Panel } from "@/client/components/admin/ui/kit";
import { requireAdmin } from "@/server/auth/session";
import { getMeetingTimes, listIntroCalls, listMeetings, listMeetingsBetween, meetingExtras } from "@/server/data/admin";
import { COL } from "@/shared/lib/chart-colors";
import { istToday, longMonthOf } from "@/shared/lib/deal-sharing";
import { meetingState } from "@/shared/lib/meeting-status";
import type { IntroCall } from "@/shared/lib/intro-calls";
import type { Meeting } from "@/shared/types/db";
import { formatDateTime } from "@/shared/lib/utils";
import { type IntroItem, IntroTable, MeetingCalendar, MeetingTable, type MeetingItem } from "./_components/meeting-views";

export const dynamic = "force-dynamic";

type Scope = "upcoming" | "past" | "all" | "intro" | "calendar";
const TABS: { key: Scope; label: string }[] = [
  { key: "upcoming", label: "Upcoming" },
  { key: "past", label: "Past" },
  { key: "all", label: "All" },
  { key: "intro", label: "Intro calls" },
  { key: "calendar", label: "Calendar" },
];

const istDay = (at: string) => istToday(Date.parse(at));
const shiftMonth = (month: string, n: number) => {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};

/** Adds the Fireflies conclusion and the portal bookings (Phase 2, clause 2.11). */
async function toItems(rows: Meeting[], now: number): Promise<MeetingItem[]> {
  const extras = await meetingExtras(rows);
  return rows.map((m) => ({
    id: m.id,
    startup: m.startup_name,
    startupId: m.startup_id,
    investor: m.investor_name,
    when: formatDateTime(m.scheduled_at),
    day: m.scheduled_at ? istDay(m.scheduled_at) : null,
    state: meetingState({ at: m.scheduled_at, held: m.held, notes: extras.conclusion.has(m.id) }, now),
    source: m.source,
    portal: extras.portalBooked.has(m.id),
    conclusion: extras.conclusion.get(m.id) ?? null,
    noConclusion:
      m.scheduled_at && Date.parse(m.scheduled_at) > now
        ? "After the call"
        : extras.recorded.has(m.id)
          ? "Recorded, but Fireflies wrote no notes"
          : "No Fireflies record",
    link: m.meet_link,
    title: m.notes,
    recorded: extras.recorded.has(m.id),
  }));
}

const toIntroItems = (calls: IntroCall[], now: number): IntroItem[] =>
  calls.map(({ at, ...c }) => ({ ...c, when: formatDateTime(at), day: istDay(at), past: Date.parse(at) < now }));

export default async function AdminMeetings({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  await requireAdmin();
  const sp = await searchParams;
  const scope = TABS.find((t) => t.key === sp.scope)?.key ?? "upcoming";
  const now = Date.now();
  const [times, introAhead] = await Promise.all([getMeetingTimes(), listIntroCalls({ from: new Date(now).toISOString() })]);

  const upcoming = times?.filter((m) => m.scheduled_at && Date.parse(m.scheduled_at) >= now).length;
  const counts: Partial<Record<Scope, number>> = times
    ? { upcoming, past: times.filter((m) => m.scheduled_at && Date.parse(m.scheduled_at) < now).length, all: times.length }
    : {};
  if (introAhead) counts.intro = introAhead.length;

  return (
    <>
      <PageHead title="Meetings" sub="Investor calls, with the notes Fireflies took." />
      <nav className="tabs" aria-label="Meetings">
        {TABS.map((t) => (
          <a key={t.key} href={`/admin/meetings?scope=${t.key}`} aria-current={scope === t.key ? "page" : undefined}>
            {t.label}
            {counts[t.key] !== undefined ? <em>{counts[t.key]!.toLocaleString("en-IN")}</em> : null}
          </a>
        ))}
      </nav>
      {scope === "calendar" ? (
        <CalendarView month={sp.month} now={now} times={times} introAhead={introAhead} />
      ) : scope === "intro" ? (
        <IntroView past={sp.when === "past"} page={Number(sp.page ?? "1") || 1} now={now} ahead={introAhead} />
      ) : (
        <ListView scope={scope} page={Number(sp.page ?? "1") || 1} now={now} />
      )}
    </>
  );
}

async function ListView({ scope, page, now }: { scope: "upcoming" | "past" | "all"; page: number; now: number }) {
  const pageSize = 25;
  const { rows, total } = await listMeetings({ scope, page, pageSize });
  const items = await toItems(rows, now);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const href = (p: number) => `/admin/meetings?scope=${scope}&page=${p}`;
  return (
    <Panel>
      <div className="filters">
        <span className="n">{total.toLocaleString("en-IN")} meetings</span>
      </div>
      {items.length === 0 ? <Empty title="No meetings in this view" /> : <MeetingTable rows={items} />}
      <div className="pg">
        <span>
          Page {page} of {totalPages}
        </span>
        <PageLink href={href(Math.max(1, page - 1))} disabled={page <= 1}>
          Previous
        </PageLink>
        <PageLink href={href(Math.min(totalPages, page + 1))} disabled={page >= totalPages}>
          Next
        </PageLink>
      </div>
    </Panel>
  );
}

/** Calls with people who aren't in our startup or investor lists yet. */
async function IntroView({ past, page: asked, now, ahead }: { past: boolean; page: number; now: number; ahead: IntroCall[] | null }) {
  const pageSize = 25;
  const calls = past ? (await listIntroCalls({ to: new Date(now).toISOString() }))?.reverse() : ahead;
  const totalPages = Math.max(1, Math.ceil((calls?.length ?? 0) / pageSize));
  const page = Math.min(Math.max(1, asked), totalPages);
  const href = (p: number) => `/admin/meetings?scope=intro${past ? "&when=past" : ""}&page=${p}`;
  return (
    <Panel>
      <p className="sub mb-3">Calls with companies or people who are not in the startup or investor lists yet, from the team calendars. They are not counted as meetings.</p>
      <div className="filters">
        <div className="seg" role="group" aria-label="Which intro calls">
          <a className={past ? "seg-a" : "seg-a on"} aria-current={past ? undefined : "true"} href="/admin/meetings?scope=intro">
            Upcoming
          </a>
          <a className={past ? "seg-a on" : "seg-a"} aria-current={past ? "true" : undefined} href="/admin/meetings?scope=intro&when=past">
            Past
          </a>
        </div>
        {calls ? <span className="n">{calls.length.toLocaleString("en-IN")} intro calls</span> : null}
      </div>
      {!calls ? (
        <Empty title="Couldn't load the intro calls" message="Reload to try again." />
      ) : calls.length === 0 ? (
        <Empty title={past ? "No past intro calls" : "No upcoming intro calls"} />
      ) : (
        <IntroTable rows={toIntroItems(calls.slice((page - 1) * pageSize, page * pageSize), now)} />
      )}
      <div className="pg">
        <span>
          Page {page} of {totalPages}
        </span>
        <PageLink href={href(page - 1)} disabled={page <= 1}>
          Previous
        </PageLink>
        <PageLink href={href(page + 1)} disabled={page >= totalPages}>
          Next
        </PageLink>
      </div>
    </Panel>
  );
}

async function CalendarView({
  month: asked,
  now,
  times,
  introAhead,
}: {
  month?: string;
  now: number;
  times: { scheduled_at: string | null; held: boolean | null }[] | null;
  introAhead: IntroCall[] | null;
}) {
  const today = istToday(now);
  const month = asked && /^20\d\d-(0[1-9]|1[0-2])$/.test(asked) ? asked : today.slice(0, 7);
  const first = `${month}-01`;
  const next = `${shiftMonth(month, 1)}-01`;
  const from = new Date(`${first}T00:00:00+05:30`).toISOString();
  const to = new Date(`${next}T00:00:00+05:30`).toISOString();
  const [meetings, intros] = await Promise.all([listMeetingsBetween(from, to), listIntroCalls({ from, to })]);
  const items = meetings && (await toItems(meetings, now));

  const days: string[] = [];
  for (let d = first; d < next; d = addDays(d, 1)) days.push(d);
  const lead = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7;

  const dated = (times ?? [])
    .filter((m) => m.scheduled_at)
    .map((m) => ({ day: istDay(m.scheduled_at!), state: meetingState({ at: m.scheduled_at, held: m.held }, now) }));
  // The buttons stop at the first and last month with a meeting or a coming intro call (this month is always within reach).
  const months = [...dated.map((m) => m.day.slice(0, 7)), ...(introAhead ?? []).map((c) => istDay(c.at).slice(0, 7)), today.slice(0, 7)].sort();
  const href = (m: string) => `/admin/meetings?scope=calendar&month=${m}`;

  // Seven weeks back, this week, and the two weeks ahead.
  const WEEKS = 10;
  const until = addDays(today, 14);
  const done = perWeek(dated.filter((m) => m.state === "held" || m.state === "past").map((m) => m.day), WEEKS, until);
  const open = perWeek(dated.filter((m) => m.state === "scheduled").map((m) => m.day), WEEKS, until);

  return (
    <div className="g">
      <Panel
        className="c8"
        title={longMonthOf(month)}
        sub="Click a meeting or an intro call to read more"
        right={
          <div className="row">
            <PageLink href={href(shiftMonth(month, -1))} disabled={!!times && month <= months[0]}>
              Earlier
            </PageLink>
            <PageLink href={href(shiftMonth(month, 1))} disabled={!!times && month >= months[months.length - 1]}>
              Later
            </PageLink>
          </div>
        }
      >
        {items ? (
          <>
            <MeetingCalendar days={days} lead={lead} today={today} meetings={items} intros={toIntroItems(intros ?? [], now)} />
            <div className="cal-key">
              <span className="held">Held</span>
              <span className="past">Past</span>
              <span className="up">Scheduled</span>
              <span className="intro">Intro call</span>
            </div>
            {intros ? null : <p className="sub">Couldn&apos;t load the intro calls. Reload to try again.</p>}
          </>
        ) : (
          <Empty title="Couldn't load the meetings" message="Reload to try again." />
        )}
      </Panel>
      <ChartCard
        className="c4 max-[1180px]:!col-span-12"
        title="Meetings per week"
        sub="Past and scheduled, without cancelled meetings and intro calls. This week is highlighted."
        empty={times ? null : "Couldn't load the meetings. Reload to try again."}
        spec={{
          type: "bars",
          h: 260,
          x: done.map((w) => w.label),
          titles: done.map((w) => `Week of ${fullDay(w.from)}`),
          on: WEEKS - 3,
          series: [
            { name: "Past", color: COL[2], v: done.map((w) => w.count) },
            { name: "Scheduled", color: COL[0], v: open.map((w) => w.count) },
          ],
        }}
        figures={{ head: ["Week of", "Past", "Scheduled"], rows: done.map((w, i) => [w.label, w.count, open[i].count]) }}
        after={
          <Legend
            items={[
              { label: "Past", color: COL[2] },
              { label: "Scheduled", color: COL[0] },
            ]}
          />
        }
      />
    </div>
  );
}

function PageLink({ href, disabled, children }: { href: string; disabled?: boolean; children: React.ReactNode }) {
  if (disabled) {
    return (
      <span className="btn s off" aria-disabled="true">
        {children}
      </span>
    );
  }
  return (
    <a className="btn s" href={href}>
      {children}
    </a>
  );
}
