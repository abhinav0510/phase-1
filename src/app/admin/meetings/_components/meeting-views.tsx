"use client";

import { useState } from "react";
import { Drawer } from "@/client/components/admin/ui/drawer";
import { Kv, Panel } from "@/client/components/admin/ui/kit";
import { Table, TBody, TD, TH, THead, TR } from "@/client/components/admin/ui/table";
import { Badge } from "@/client/components/ui/badge";
import { JoinLink } from "@/client/components/ui/join-link";
import type { MeetingState } from "@/shared/lib/meeting-status";
import { cn } from "@/shared/lib/utils";

export interface MeetingItem {
  id: number;
  startup: string | null;
  startupId: number | null;
  investor: string | null;
  /** Written on the server, so it reads the same as on every other page. */
  when: string;
  /** IST day, YYYY-MM-DD. */
  day: string | null;
  state: MeetingState;
  source: string | null;
  portal: boolean;
  conclusion: string | null;
  /** What to say when there is no conclusion. */
  noConclusion: string;
  link: string | null;
  /** The event's title in the calendar. */
  title: string | null;
  /** Fireflies has a record of this call. */
  recorded: boolean;
}

export interface IntroItem {
  id: string;
  name: string;
  /** The event's title in the calendar. */
  title: string;
  when: string;
  /** IST day, YYYY-MM-DD. */
  day: string;
  past: boolean;
  guests: string[];
  link: string | null;
}

const TONE = { held: "green", past: "gray", scheduled: "blue", cancelled: "red" } as const;
const Status = ({ m }: { m: MeetingItem }) => <Badge tone={TONE[m.state]}>{m.state}</Badge>;

function MeetingDrawer({ m, onClose }: { m: MeetingItem; onClose: () => void }) {
  return (
    <Drawer
      onClose={onClose}
      eyebrow="Meeting"
      title={`${m.startup ?? "—"} with ${m.investor ?? "—"}`}
      badges={
        <>
          <Status m={m} />
          {m.portal ? <Badge tone="violet">portal</Badge> : null}
          {m.recorded ? <Badge tone="blue">Fireflies</Badge> : null}
        </>
      }
      data-meeting-panel={m.id}
    >
      <Panel>
        <Kv
          items={[
            ["Startup", m.startupId ? <a key="s" href={`/admin/startups/${m.startupId}`}>{m.startup ?? `#${m.startupId}`}</a> : m.startup],
            ["Investor", m.investor],
            ["When", m.when],
            ["Source", m.source],
            ["Meeting ID", m.id],
            ["Join", <JoinLink key="j" href={m.link} />],
          ]}
        />
        {m.title ? (
          <dl className="kv mt-3 !grid-cols-1">
            <div>
              <dt>Calendar title</dt>
              <dd>{m.title}</dd>
            </div>
          </dl>
        ) : null}
      </Panel>
      <Panel title="Fireflies conclusion">
        {m.conclusion ? <p className="whitespace-pre-wrap">{m.conclusion}</p> : <p className="sub">{m.noConclusion}</p>}
      </Panel>
    </Drawer>
  );
}

const IntroStatus = ({ c }: { c: IntroItem }) => (c.past ? <Badge tone="gray">past</Badge> : <Badge tone="blue">scheduled</Badge>);

function IntroDrawer({ c, onClose }: { c: IntroItem; onClose: () => void }) {
  return (
    <Drawer onClose={onClose} eyebrow="Intro call" title={c.name} badges={<IntroStatus c={c} />} data-intro-panel={c.id}>
      <Panel>
        <Kv
          items={[
            ["When", c.when],
            ["Join", <JoinLink key="j" href={c.link} />],
          ]}
        />
        <dl className="kv mt-3 !grid-cols-1">
          <div>
            <dt>Calendar title</dt>
            <dd>{c.title}</dd>
          </div>
          <div>
            <dt>Invited from outside</dt>
            <dd className="break-words">{c.guests.join(", ")}</dd>
          </div>
        </dl>
      </Panel>
    </Drawer>
  );
}

/** One page of intro calls. A row (or the name, from the keyboard) opens the details. */
export function IntroTable({ rows }: { rows: IntroItem[] }) {
  const [open, setOpen] = useState<IntroItem | null>(null);
  return (
    <>
      <Table>
        <THead>
          <tr>
            <TH>Company or person</TH>
            <TH>When</TH>
            <TH>Status</TH>
            <TH>Invited from outside</TH>
            <TH>Join</TH>
          </tr>
        </THead>
        <TBody>
          {rows.map((c) => (
            <TR
              key={c.id}
              className="lk"
              onClick={(e) => {
                if (!(e.target as HTMLElement).closest("a,button")) setOpen(c);
              }}
            >
              <TD className="min-w-[200px]">
                <button type="button" className="nm" aria-haspopup="dialog" onClick={() => setOpen(c)}>
                  {c.name}
                </button>
              </TD>
              <TD className="nw1">{c.when}</TD>
              <TD>
                <IntroStatus c={c} />
              </TD>
              <TD className="min-w-[200px] max-w-[320px] break-words">
                {c.guests[0]}
                {c.guests.length > 1 ? <span className="sub"> +{c.guests.length - 1} more</span> : null}
              </TD>
              <TD>
                <JoinLink href={c.link} />
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
      {open ? <IntroDrawer c={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

/** One page of meetings. A row (or the startup's name, from the keyboard) opens the details. */
export function MeetingTable({ rows }: { rows: MeetingItem[] }) {
  const [open, setOpen] = useState<MeetingItem | null>(null);
  return (
    <>
      <Table>
        <THead>
          <tr>
            <TH>Startup</TH>
            <TH>Investor</TH>
            <TH>When</TH>
            <TH>Status</TH>
            <TH>Source</TH>
            <TH>Fireflies conclusion</TH>
            <TH>Join</TH>
          </tr>
        </THead>
        <TBody>
          {rows.map((m) => (
            <TR
              key={m.id}
              className="lk"
              onClick={(e) => {
                if (!(e.target as HTMLElement).closest("a,button")) setOpen(m);
              }}
            >
              <TD className="min-w-[170px]">
                <button type="button" className="nm" aria-haspopup="dialog" onClick={() => setOpen(m)}>
                  {m.startup ?? "—"}
                </button>
              </TD>
              <TD>{m.investor ?? "—"}</TD>
              <TD className="nw1">{m.when}</TD>
              <TD>
                <Status m={m} />
              </TD>
              <TD className="nw1">
                {m.source ?? "—"}
                {m.portal ? (
                  <>
                    {" "}
                    <Badge tone="violet">portal</Badge>
                  </>
                ) : null}
              </TD>
              <TD className="min-w-[220px] max-w-[380px]">
                {m.conclusion ? (
                  <span className="line-clamp-2" title={m.conclusion}>
                    {m.conclusion}
                  </span>
                ) : (
                  <span className="sub">{m.noConclusion}</span>
                )}
              </TD>
              <TD>
                <JoinLink href={m.link} />
              </TD>
            </TR>
          ))}
        </TBody>
      </Table>
      {open ? <MeetingDrawer m={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

/** A month of meetings and intro calls, Monday first. `days` is every day of the month, `lead` the blanks before the 1st. */
export function MeetingCalendar({ days, lead, today, meetings, intros }: { days: string[]; lead: number; today: string; meetings: MeetingItem[]; intros: IntroItem[] }) {
  const [open, setOpen] = useState<MeetingItem | null>(null);
  const [intro, setIntro] = useState<IntroItem | null>(null);
  return (
    <>
      <div className="cal">
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
          <b key={d}>{d}</b>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <div key={i} className="off" />
        ))}
        {days.map((day) => (
          <div key={day} className={day === today ? "now" : undefined}>
            <span>{Number(day.slice(8))}</span>
            {meetings
              .filter((m) => m.day === day)
              .map((m) => {
                const name = `${m.startup ?? "—"} with ${m.investor ?? "—"}, ${m.when}`;
                return (
                  <button key={m.id} type="button" className={cn("m", m.state === "scheduled" && "up", (m.state === "past" || m.state === "cancelled") && "past")} title={name} aria-label={name} aria-haspopup="dialog" onClick={() => setOpen(m)}>
                    {m.startup ?? "—"}
                  </button>
                );
              })}
            {intros
              .filter((c) => c.day === day)
              .map((c) => {
                const name = `Intro call: ${c.name}, ${c.when}`;
                return (
                  <button key={c.id} type="button" className="m intro" title={name} aria-label={name} aria-haspopup="dialog" onClick={() => setIntro(c)}>
                    {c.name}
                  </button>
                );
              })}
          </div>
        ))}
      </div>
      {open ? <MeetingDrawer m={open} onClose={() => setOpen(null)} /> : null}
      {intro ? <IntroDrawer c={intro} onClose={() => setIntro(null)} /> : null}
    </>
  );
}
