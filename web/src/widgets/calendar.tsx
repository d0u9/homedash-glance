import { useRef, useState } from "react";
import { type ColorStop, isScale } from "../chart/colors";
import { type Catalog, fill, nameOf } from "../i18n/catalog";
import { CHINESE, lunarLabel, lunarName } from "../i18n/lunar";
import { daysUntil, formatDate, inDays, isoDate, mondayIndex, weekdayNames } from "../i18n/time";
import type { Day, HomedashCalendar } from "../kinds/calendar";
import type { Place } from "../kinds/weather";
import { InputStatus } from "./InputStatus";
import { addMonths, monthDays } from "./month";
import { defineWidget, kindData, type Parsed, type WidgetProps } from "./types";
import { Brief } from "./weather";

type Text = Catalog["calendar"];

// marked tells whether a day has a festival or solar term to show when picked.
export function marked(d: Day): boolean {
  return d.festivals.length > 0 || d.solar_term !== null;
}

// dayOff tells a day off from a working day in exchange for one; undefined is neither. A day
// that is both, in two regions, is off.
export function dayOff(d: Day): boolean | undefined {
  if (d.holidays.length === 0) return undefined;
  return d.holidays.some((h) => h.off);
}

interface CellProps {
  day: Day;
  today: string;
  picked: boolean;
  onPick: (id: string) => void;
  t: Text;
}

function DayCell({ day, today, picked, onPick, t }: CellProps) {
  const off = dayOff(day);
  const cls = [
    "day",
    day.id === today && "today",
    picked && "picked",
    off === undefined && marked(day) && "marked",
    mondayIndex(day.id) >= 5 && "weekend",
    off && "off",
  ];
  return (
    <button type="button" className={cls.filter(Boolean).join(" ")} onClick={() => onPick(day.id)}>
      {off !== undefined && <span className="badge">{off ? t.offMark : t.workdayMark}</span>}
      <span className="num">{Number(day.id.slice(8))}</span>
      {/* Holidays, festivals and solar terms show as marks and, once the day is picked, as tags. */}
      <span className="sub" lang={CHINESE}>
        {day.lunar && lunarLabel(day.lunar)}
      </span>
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
          <span
            className="muted"
            lang={CHINESE}
          >{`${day.lunar.year} ${lunarName(day.lunar)}`}</span>
        )}
      </div>
    </div>
  );
}

// Tags are the picked day's solar term, festivals and holidays, under the
// month in one row of fixed height, so picking a day never moves the layout.
function Tags({ day, text }: { day: Day; text: Catalog }) {
  const t = text.calendar;
  return (
    <div className="tags">
      {day.solar_term && (
        <span className="tag term" lang={CHINESE}>
          {day.solar_term}
        </span>
      )}
      {day.festivals.map((f) => (
        <span key={f} className="tag" lang={CHINESE}>
          {f}
        </span>
      ))}
      {day.holidays.map((h) => (
        <span key={h.id} className={h.off ? "tag off" : "tag"}>
          {`${nameOf(h.name, text)} ${h.off ? t.off : t.workday}`}
        </span>
      ))}
    </div>
  );
}

interface ComingProps {
  c: Coming;
  kind: "term" | "off";
  lang?: string; // the name's, when it is not the page's
  text: Catalog;
}

// ComingRow is one coming day: a date block, its name as it is given and the countdown.
function ComingRow({ c, kind, lang, text }: ComingProps) {
  return (
    <div className={`cal-row ${kind}`}>
      <span className="cal-chip">
        {formatDate(c.date, text.locale, { month: "numeric", day: "numeric" })}
      </span>
      <span className="cal-name" lang={lang}>
        {c.name}
      </span>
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
      {term && <ComingRow c={term} kind="term" lang={CHINESE} text={text} />}
      {upcomingHolidays(items, today, 3).map((c) => (
        <ComingRow
          key={c.name + c.date}
          c={{ ...c, name: nameOf(c.name, text) }}
          kind="off"
          text={text}
        />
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
      {place && <span className="card-corner">{nameOf(place.name, text)}</span>}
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
          {picked && <Tags day={picked} text={text} />}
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
