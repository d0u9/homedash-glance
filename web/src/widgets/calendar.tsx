import type { Catalog } from "../i18n/catalog";
import type { Day } from "../kinds/calendar";
import { InputStatus } from "./InputStatus";
import { formatDate, isoDate, mondayIndex, weekdayNames } from "./time";
import { defineWidget, kindData, type WidgetProps } from "./types";

type Text = Catalog["calendar"];

// lunarName is the lunar month and day, such as 闰四月初五.
export function lunarName(lunar: NonNullable<Day["lunar"]>, t: Text): string {
  return `${lunar.leap ? t.leap : ""}${t.lunarMonths[lunar.month - 1]}${t.lunarDays[lunar.day - 1]}`;
}

// subLabel is the one line under a day number: festival, then solar term,
// then the lunar day (the month name on the first day of a lunar month).
export function subLabel(d: Day, t: Text): string {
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

function Calendar({ inputs, now, text }: WidgetProps<Record<string, never>>) {
  const input = inputs.data;
  if (!input) return null;
  const data = kindData(input, "homedash.calendar");
  const today = data ? isoDate(now, data.timezone) : "";
  const days = data?.items.filter((d) => d.id.startsWith(today.slice(0, 7))) ?? [];
  const todayDay = days.find((d) => d.id === today);
  const lead = days[0] ? mondayIndex(days[0].id) : 0;
  return (
    <div className="calendar">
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
      <InputStatus input={input} text={text} />
    </div>
  );
}

export const calendar = defineWidget({
  type: "calendar",
  sizes: ["large", "xlarge"],
  inputs: { data: "homedash.calendar" },
  parseOptions: () => ({ ok: true, value: {} }),
  Component: Calendar,
});
