import { addDays, dealFlow, fullDay, shortDay, tally, weekdaysBack } from "@/client/components/admin/charts/build";
import { Chart, ChartCard } from "@/client/components/admin/charts/chart";
import { Legend } from "@/client/components/admin/charts/marks";
import { Kv, Panel } from "@/client/components/admin/ui/kit";
import { CATEGORY_COLOR, RAMP } from "@/shared/lib/chart-colors";
import { CATEGORY_LABEL, daysOf, type DealCategory, type DealPair, type Period } from "@/shared/lib/deal-sharing";

const ORDER: DealCategory[] = ["meeting", "tobook", "interested", "passed", "referred", "other", "bounced", "none"];
/** The heat map goes back to the first share, but no further than this, or its squares get too small to click. */
const HEAT_WEEKS = 20;

const dayHref = (day: string) => `/admin/deal-sharing?period=day&date=${day}`;
const isWeekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay() % 6 !== 0;
const mondayOf = (day: string) => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));

/** `pairs` is every deal ever shared, `list` the ones of the chosen period. */
export function SharingGraphs({ pairs, list, period, today }: { pairs: DealPair[]; list: DealPair[]; period: Period; today: string }) {
  const dated = pairs.map((p) => ({ day: p.date.slice(0, 10), category: p.category })).filter((p) => /^\d{4}-\d\d-\d\d$/.test(p.day) && p.day <= today);
  const perDay = tally(dated, (p) => p.day);
  const split = tally(dated, (p) => `${p.day}|${p.category}`);

  // A week or a month shows all its days. One day is shown among the 15 weekdays up to it.
  const single = period.kind === "today" || period.kind === "day";
  const days = single ? weekdaysBack(30, period.to, (d) => !!perDay[d] || d === period.to).slice(-15) : daysOf(period);
  const used = ORDER.filter((c) => days.some((d) => split[`${d}|${c}`]));
  const sub = single ? `15 days up to ${shortDay(period.to)}, split by response. A weekend shows only when a deal was shared.` : `${period.label}, split by response`;
  const flow = dealFlow(list, 300);

  const first = Object.keys(perDay).sort()[0] ?? today;
  const earliest = addDays(mondayOf(today), -7 * (HEAT_WEEKS - 1));
  const from = mondayOf(first) > earliest ? mondayOf(first) : earliest;
  const heat: { k: string; label: string; v: number; future?: boolean; href?: string }[] = [];
  for (let d = from; d < addDays(mondayOf(today), 7); d = addDays(d, 1))
    if (isWeekday(d)) heat.push({ k: d, label: fullDay(d), v: perDay[d] ?? 0, ...(d > today ? { future: true } : { href: dayHref(d) }) });
  const weekend = Object.entries(perDay).reduce((a, [d, n]) => a + (d >= from && !isWeekday(d) ? n : 0), 0);
  const active = Object.entries(perDay);
  const best = active.reduce<[string, number] | null>((a, b) => (!a || b[1] > a[1] ? b : a), null);

  return (
    <>
      <div className="g eq">
        <ChartCard
          className="c8"
          title="Deals shared per day"
          sub={sub}
          data-daily-chart=""
          spec={{
            type: "bars",
            h: 280,
            x: days.map(shortDay),
            titles: days.map(fullDay),
            hrefs: days.map(dayHref),
            on: single ? days.indexOf(period.to) : undefined,
            // "No reply yet" at the bottom, meetings on top.
            series: (used.length ? used : (["none"] as DealCategory[]))
              .slice()
              .reverse()
              .map((c) => ({ name: CATEGORY_LABEL[c], color: CATEGORY_COLOR[c], v: days.map((d) => split[`${d}|${c}`] ?? 0) })),
          }}
          figures={{
            head: ["Day", "Deals shared", ...used.map((c) => CATEGORY_LABEL[c])],
            rows: days.map((d) => [fullDay(d), perDay[d] ?? 0, ...used.map((c) => split[`${d}|${c}`] ?? 0)]).reverse(),
          }}
          after={
            <>
              <Legend items={used.map((c) => ({ label: CATEGORY_LABEL[c], color: CATEGORY_COLOR[c] }))} />
              <ul className="sr-only">
                {days.map((d) => (
                  <li key={d}>
                    <a href={dayHref(d)}>
                      {shortDay(d)}: {perDay[d] ?? 0}
                    </a>
                  </li>
                ))}
              </ul>
              <p className="sub" style={{ marginTop: 8 }}>
                Click a day to see its deals
              </p>
            </>
          }
        />
        <Panel className="c4 max-[1180px]:!col-span-12" title={`Every weekday since ${shortDay(from)}`} sub="Darker = more deals. Click a square.">
          <Chart spec={{ type: "heat", days: heat, on: single ? period.to : undefined }} />
          <Legend
            items={[
              { label: "Fewer", color: RAMP[1] },
              { label: "Some", color: RAMP[3] },
              { label: "More", color: RAMP[5] },
            ]}
          />
          {weekend ? <p className="sub">{weekend === 1 ? "1 deal was" : `${weekend} deals were`} shared on a weekend, not drawn here.</p> : null}
          <div style={{ marginTop: 16 }}>
            <Kv
              items={[
                ["Busiest day", best ? `${shortDay(best[0])}, ${best[1]} deal${best[1] === 1 ? "" : "s"}` : null],
                ["Days with deals", active.length.toLocaleString("en-IN")],
                ["Average on those days", active.length ? (dated.length / active.length).toLocaleString("en-IN", { maximumFractionDigits: 1 }) : null],
                ["Shared in all", pairs.length.toLocaleString("en-IN")],
              ]}
            />
          </div>
        </Panel>
      </div>
      <ChartCard
        title="Where these deals ended up"
        sub={period.label}
        empty={list.length ? null : "No deals were shared in this period"}
        spec={flow.spec}
        figures={flow.figures}
      />
    </>
  );
}
