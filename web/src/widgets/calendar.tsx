import { useRef, useState } from "react";
import { type ColorStop, isScale } from "../chart/colors";
import { type Catalog, fill } from "../i18n/catalog";
import { daysUntil, formatDate, inDays, isoDate, mondayIndex, weekdayNames } from "../i18n/time";
import type { Day, HomedashCalendar } from "../kinds/calendar";
import type { Place } from "../kinds/weather";
import { InputStatus } from "./InputStatus";
import { addMonths, monthDays } from "./month";
import { defineWidget, kindData, type Parsed, type WidgetProps } from "./types";
import { Brief } from "./weather";

type Text = Catalog["calendar"];

// lunarName is the lunar month and day, such as 闰四月初五.
export function lunarName(lunar: NonNullable<Day["lunar"]>, t: Text): string {
  return `${lunar.leap ? t.leap : ""}${t.lunarMonths[lunar.month - 1]}${t.lunarDays[lunar.day - 1]}`;
}

// subLabel is the one line under a day number: the lunar day, or the
// month name on the first day of a lunar month. Holidays, festivals and
// solar terms show as marks and, once the day is picked, as tags.
export function subLabel(d: Day, t: Text): string {
  if (!d.lunar) return "";
  if (d.lunar.day === 1) return `${d.lunar.leap ? t.leap : ""}${t.lunarMonths[d.lunar.month - 1]}`;
  return t.lunarDays[d.lunar.day - 1] ?? "";
}

// marked tells whether a day has a festival or solar term to show when picked.
export function marked(d: Day): boolean {
  return d.festivals.length > 0 || d.solar_term !== null;
}

// badge marks days off before make-up working days.
export function badge(d: Day, t: Text): string | undefined {
  if (d.holidays.some((h) => h.off)) return t.off;
  if (d.holidays.some((h) => !h.off)) return t.workday;
  return undefined;
}

interface CellProps {
  day: Day;
  today: string;
  picked: boolean;
  onPick: (id: string) => void;
  t: Text;
}

function DayCell({ day, today, picked, onPick, t }: CellProps) {
  const b = badge(day, t);
  const cls = [
    "day",
    day.id === today && "today",
    picked && "picked",
    !b && marked(day) && "marked",
    mondayIndex(day.id) >= 5 && "weekend",
    b === t.off && "off",
  ];
  return (
    <button type="button" className={cls.filter(Boolean).join(" ")} onClick={() => onPick(day.id)}>
      {b && <span className="badge">{b}</span>}
      <span className="num">{Number(day.id.slice(8))}</span>
      <span className="sub">{subLabel(day, t)}</span>
    </button>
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

// Detail is the picked day: its date, weekday and lunar date.
function Detail({ day, today, text }: { day: Day; today: string; text: Catalog }) {
  const t = text.calendar;
  const days = daysUntil(today, day.id);
  return (
    <div className="cal-detail">
      <div className="cal-detail-line">
        <span>
          <span className="cal-date">
            {formatDate(day.id, text.locale, { month: "long", day: "numeric" })}
          </span>
          <span className="cal-weekday">
            {formatDate(day.id, text.locale, { weekday: "long" })}
            {days !== 0 && ` · ${inDays(days, text.locale)}`}
          </span>
        </span>
        {day.lunar && (
          <span className="muted">{`${day.lunar.year} ${lunarName(day.lunar, t)}`}</span>
        )}
      </div>
    </div>
  );
}

// Tags are the picked day's solar term, festivals and holidays, under the
// month in one row of fixed height, so picking a day never moves the layout.
function Tags({ day, t }: { day: Day; t: Text }) {
  return (
    <div className="tags">
      {day.solar_term && <span className="tag term">{day.solar_term}</span>}
      {day.festivals.map((f) => (
        <span key={f} className="tag">
          {f}
        </span>
      ))}
      {day.holidays.map((h) => (
        <span key={h.id} className={h.off ? "tag off" : "tag"}>
          {`${h.name} ${h.off ? t.off : t.workday}`}
        </span>
      ))}
    </div>
  );
}

// ComingRow is one coming day: a date block, its name and the countdown.
function ComingRow({ c, kind, text }: { c: Coming; kind: string; text: Catalog }) {
  return (
    <div className={`cal-row ${kind}`}>
      <span className="cal-chip">
        {formatDate(c.date, text.locale, { month: "numeric", day: "numeric" })}
      </span>
      <span className="cal-name">{c.name}</span>
      <span className="muted">{inDays(c.days, text.locale)}</span>
    </div>
  );
}

interface SideProps {
  items: readonly Day[];
  today: string;
  place?: Place;
  now: number;
  colors: readonly ColorStop[] | undefined;
  text: Catalog;
}

// Side is the xlarge calendar's right half: the local weather when bound, the next solar term and coming holidays.
function Side({ items, today, place, now, colors, text }: SideProps) {
  const term = nextTerm(items, today);
  return (
    <div className="cal-side">
      {place && <Brief p={place} now={now} colors={colors} text={text} />}
      <h3 className="muted small">{text.calendar.coming}</h3>
      {term && <ComingRow c={term} kind="term" text={text} />}
      {upcomingHolidays(items, today, 3).map((c) => (
        <ComingRow key={c.name + c.date} c={c} kind="off" text={text} />
      ))}
    </div>
  );
}

interface Options {
  months?: string; // the detail that serves other months; plain days without it
  colors?: readonly ColorStop[]; // the weather's line by temperature; one colour without it
}

function parseOptions(raw: Readonly<Record<string, unknown>>, text: Catalog): Parsed<Options> {
  const { months, colors } = raw;
  if (months !== undefined && typeof months !== "string")
    return { ok: false, error: fill(text.option.string, { name: "months" }) };
  if (colors !== undefined && !isScale(colors))
    return { ok: false, error: fill(text.option.wrong, { name: "colors" }) };
  return { ok: true, value: { months, ...(colors && { colors }) } };
}

interface NavProps {
  month: string;
  onMonth: (n: number) => void;
  onJump: (date: string) => void;
  onToday: () => void;
  text: Catalog;
}

// MonthNav names the month shown, steps a month either way and returns to
// today; a click on the name opens the browser's date picker to jump.
function MonthNav({ month, onMonth, onJump, onToday, text }: NavProps) {
  const t = text.calendar;
  const picker = useRef<HTMLInputElement>(null);
  return (
    <div className="cal-nav">
      <button
        type="button"
        className="cal-month-name"
        onClick={() => picker.current?.showPicker?.()}
      >
        {formatDate(`${month}-01`, text.locale, { year: "numeric", month: "long" })}
      </button>
      <input
        ref={picker}
        type="date"
        className="cal-picker"
        tabIndex={-1}
        aria-label={t.jump}
        onChange={(e) => e.currentTarget.value && onJump(e.currentTarget.value)}
      />
      <span className="cal-steps">
        <button type="button" onClick={() => onMonth(-1)} aria-label={t.previous}>
          {t.previousMark}
        </button>
        <button type="button" onClick={onToday}>
          {t.today}
        </button>
        <button type="button" onClick={() => onMonth(1)} aria-label={t.next}>
          {t.nextMark}
        </button>
      </span>
    </div>
  );
}

interface GridProps {
  days: readonly Day[];
  today: string;
  pick?: string;
  onPick: (id: string) => void;
  text: Catalog;
}

function MonthGrid({ days, today, pick, onPick, text }: GridProps) {
  const lead = days[0] ? mondayIndex(days[0].id) : 0;
  return (
    <div className="cal-grid">
      {weekdayNames(text.locale).map((w, i) => (
        // Narrow names repeat (S, S); the position is the key.
        <span key={i} className="wd">
          {w}
        </span>
      ))}
      {lead > 0 && <span style={{ gridColumn: `span ${lead}` }} />}
      {days.map((d) => (
        <DayCell
          key={d.id}
          day={d}
          today={today}
          picked={d.id === pick}
          onPick={onPick}
          t={text.calendar}
        />
      ))}
    </div>
  );
}

// Calendar shows a month, today's by default; the arrows and the date
// picker move it, and a click picks a day. Other months come from the
// months detail when one is set, else they show plain days. xlarge adds
// the side half with the local weather and coming days.
function Calendar({ inputs, options, now, text, size, detail }: WidgetProps<Options>) {
  const [view, setView] = useState<string>();
  const [pick, setPick] = useState<string>();
  const input = inputs.data;
  if (!input) return null;
  const data = kindData(input, "homedash.calendar");
  const weather = inputs.weather && kindData(inputs.weather, "homedash.weather");
  const place = weather?.items[0];
  const today = data ? isoDate(now, data.timezone) : isoDate(now);
  const month = view ?? today.slice(0, 7);
  const fetched = options.months ? detail(options.months, month) : undefined;
  const extra = fetched?.status === "ok" ? (fetched.sample.data as HomedashCalendar).items : [];
  const days = monthDays(month, [data?.items ?? [], extra]);
  const picked = days.find((d) => d.id === (pick ?? today)) ?? days[0];
  const wide = size === "xlarge";
  return (
    <div className={wide ? "calendar wide" : "calendar"}>
      {place && <span className="card-corner">{place.name}</span>}
      <div className="cal-body">
        <div className="cal-month">
          <MonthNav
            month={month}
            onMonth={(n) => setView((v) => addMonths(v ?? today.slice(0, 7), n))}
            onJump={(date) => {
              setView(date.slice(0, 7));
              setPick(date);
            }}
            onToday={() => {
              setView(undefined);
              setPick(undefined);
            }}
            text={text}
          />
          {picked && <Detail day={picked} today={today} text={text} />}
          <MonthGrid
            days={days}
            today={today}
            pick={pick}
            onPick={(id) => setPick(id === pick ? undefined : id)}
            text={text}
          />
          {picked && <Tags day={picked} t={text.calendar} />}
        </div>
        {wide && data && (
          <Side
            items={data.items}
            today={today}
            place={place}
            now={now}
            colors={options.colors}
            text={text}
          />
        )}
      </div>
      <InputStatus input={input} text={text} />
    </div>
  );
}

export const calendar = defineWidget({
  type: "calendar",
  sizes: ["large", "xlarge"],
  inputs: { data: "homedash.calendar", weather: "homedash.weather" },
  optional: ["weather"],
  parseOptions,
  Component: Calendar,
});
