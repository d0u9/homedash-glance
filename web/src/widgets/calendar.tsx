import { LineChart } from "../chart/LineChart";
import type { Catalog } from "../i18n/catalog";
import type { Day } from "../kinds/calendar";
import type { Place } from "../kinds/weather";
import { InputStatus } from "./InputStatus";
import { daysUntil, formatDate, inDays, isoDate, mondayIndex, round, weekdayNames } from "./time";
import { defineWidget, kindData, type WidgetProps } from "./types";
import { wmo } from "./weather";

type Text = Catalog["calendar"];

// lunarName is the lunar month and day, such as 闰四月初五.
export function lunarName(lunar: NonNullable<Day["lunar"]>, t: Text): string {
  return `${lunar.leap ? t.leap : ""}${t.lunarMonths[lunar.month - 1]}${t.lunarDays[lunar.day - 1]}`;
}

// subLabel is the one line under a day number: a day-off holiday, then a
// festival, then the solar term, then the lunar day (the month name on the
// first day of a lunar month).
export function subLabel(d: Day, t: Text): string {
  const holiday = d.holidays.find((h) => h.off);
  if (holiday) return holiday.name;
  const festival = d.festivals[0];
  if (festival) return festival;
  if (d.solar_term) return d.solar_term;
  if (!d.lunar) return "";
  if (d.lunar.day === 1) return `${d.lunar.leap ? t.leap : ""}${t.lunarMonths[d.lunar.month - 1]}`;
  return t.lunarDays[d.lunar.day - 1] ?? "";
}

// badge marks days off before make-up working days.
export function badge(d: Day, t: Text): string | undefined {
  if (d.holidays.some((h) => h.off)) return t.off;
  if (d.holidays.some((h) => !h.off)) return t.workday;
  return undefined;
}

function DayCell({ day, today, t }: { day: Day; today: string; t: Text }) {
  const b = badge(day, t);
  const cls = [
    "day",
    day.id === today && "today",
    mondayIndex(day.id) >= 5 && "weekend",
    b === t.off && "off",
  ];
  return (
    <div className={cls.filter(Boolean).join(" ")}>
      {b && <span className="badge">{b}</span>}
      <span className="num">{Number(day.id.slice(8))}</span>
      <span className="sub">{subLabel(day, t)}</span>
    </div>
  );
}

export interface Coming {
  name: string;
  date: string;
  days: number; // from today
}

// upcomingHolidays are the next n holidays with days off, from today on,
// each at its first day off.
export function upcomingHolidays(items: readonly Day[], today: string, n: number): Coming[] {
  const seen = new Set<string>();
  const out: Coming[] = [];
  for (const d of items) {
    if (d.id < today) continue;
    for (const h of d.holidays) {
      if (!h.off || seen.has(h.id)) continue;
      seen.add(h.id);
      out.push({ name: h.name, date: d.id, days: daysUntil(today, d.id) });
    }
  }
  return out.slice(0, n);
}

// nextTerm is the first solar term after today.
export function nextTerm(items: readonly Day[], today: string): Coming | undefined {
  const d = items.find((x) => x.id > today && x.solar_term);
  return d?.solar_term
    ? { name: d.solar_term, date: d.id, days: daysUntil(today, d.id) }
    : undefined;
}

function Today({ day, text }: { day: Day; text: Catalog }) {
  const names = [...day.festivals, ...day.holidays.map((h) => h.name), day.solar_term];
  const unique = [...new Set(names.filter(Boolean))];
  const lunar = day.lunar && `${day.lunar.year} ${lunarName(day.lunar, text.calendar)}`;
  return (
    <div className="cal-head">
      <div className="cal-date">
        {formatDate(day.id, text.locale, { month: "long", day: "numeric" })}
        <span className="cal-weekday">{formatDate(day.id, text.locale, { weekday: "long" })}</span>
      </div>
      <div className="muted">{[lunar, ...unique].filter(Boolean).join(" · ")}</div>
    </div>
  );
}

// LocalWeather is today's weather where the dashboard is, from the first
// place of the optional weather input, and the week's highs and lows.
function LocalWeather({ place, text }: { place: Place; text: Catalog }) {
  const w = wmo(place.current.weather_code);
  const today = place.days[0];
  const days = place.days.slice(0, 7);
  return (
    <div className="cal-weather">
      <div>
        <span className="cal-weather-temp">{round(place.current.temperature)}°</span> {w.icon}{" "}
        {text.weather[w.group]}
        {today && (
          <span className="muted">{` · ${round(today.temperature_min)}–${round(today.temperature_max)}°`}</span>
        )}
      </div>
      <LineChart
        className="cal-week"
        lines={[
          {
            points: days.map((d) => [Date.parse(d.date), d.temperature_max] as const),
            className: "temp",
          },
          {
            points: days.map((d) => [Date.parse(d.date), d.temperature_min] as const),
            className: "low",
          },
        ]}
        values={days.flatMap((d) =>
          d.temperature_max === null
            ? []
            : [
                {
                  x: Date.parse(d.date),
                  y: d.temperature_max,
                  text: `${round(d.temperature_max)}°`,
                },
              ],
        )}
        ticks={days.map((d) => ({
          x: Date.parse(d.date),
          text: formatDate(d.date, text.locale, { weekday: "short" }),
        }))}
      />
    </div>
  );
}

// Side is the xlarge calendar's right half: local weather when bound, the
// next solar term and the coming holidays.
function Side({
  items,
  today,
  place,
  text,
}: {
  items: readonly Day[];
  today: string;
  place?: Place;
  text: Catalog;
}) {
  const t = text.calendar;
  const term = nextTerm(items, today);
  const when = (c: Coming) =>
    `${formatDate(c.date, text.locale, { month: "short", day: "numeric" })} · ${inDays(c.days, text.locale)}`;
  return (
    <div className="cal-side">
      {place && <LocalWeather place={place} text={text} />}
      {term && (
        <div className="cal-row">
          <span className="muted">{t.nextTerm}</span>
          <span>{term.name}</span>
          <span className="muted">{when(term)}</span>
        </div>
      )}
      <h3 className="muted small">{t.holidays}</h3>
      {upcomingHolidays(items, today, 4).map((c) => (
        <div key={c.name + c.date} className="cal-row">
          <span className="off-name">{c.name}</span>
          <span />
          <span className="muted">{when(c)}</span>
        </div>
      ))}
    </div>
  );
}

// Calendar shows the month; xlarge adds the side half.
function Calendar({ inputs, now, text, size }: WidgetProps<Record<string, never>>) {
  const input = inputs.data;
  if (!input) return null;
  const data = kindData(input, "homedash.calendar");
  const weather = inputs.weather && kindData(inputs.weather, "homedash.weather");
  const today = data ? isoDate(now, data.timezone) : "";
  const days = data?.items.filter((d) => d.id.startsWith(today.slice(0, 7))) ?? [];
  const todayDay = days.find((d) => d.id === today);
  const lead = days[0] ? mondayIndex(days[0].id) : 0;
  const wide = size === "xlarge";
  return (
    <div className={wide ? "calendar wide" : "calendar"}>
      <div className="cal-month">
        {todayDay && <Today day={todayDay} text={text} />}
        {days.length > 0 && (
          <div className="cal-grid">
            {weekdayNames(text.locale).map((w, i) => (
              // Narrow names repeat (S, S); the position is the key.
              <span key={i} className="wd">
                {w}
              </span>
            ))}
            {lead > 0 && <span style={{ gridColumn: `span ${lead}` }} />}
            {days.map((d) => (
              <DayCell key={d.id} day={d} today={today} t={text.calendar} />
            ))}
          </div>
        )}
      </div>
      {wide && data && (
        <Side items={data.items} today={today} place={weather?.items[0]} text={text} />
      )}
      <InputStatus input={input} text={text} />
    </div>
  );
}

export const calendar = defineWidget({
  type: "calendar",
  sizes: ["large", "xlarge"],
  inputs: { data: "homedash.calendar", weather: "homedash.weather" },
  optional: ["weather"],
  parseOptions: () => ({ ok: true, value: {} }),
  Component: Calendar,
});
