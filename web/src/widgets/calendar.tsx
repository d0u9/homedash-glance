import { InputStatus } from "./InputStatus";
import { isoDate, isRecord } from "./time";
import { defineWidget, type WidgetProps } from "./types";

// Shapes from docs/topics.md §1.
interface Holiday {
  region: string;
  name: string;
  off: boolean;
}
interface Day {
  date: string;
  weekday: number; // 1 = Monday … 7 = Sunday
  lunar: { label: string; day: number; year: string; zodiac: string };
  term: string | null;
  festivals: string[];
  holidays: Holiday[];
}
interface CalendarData {
  timezone: string;
  months: Record<string, Day[]>;
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

// subLabel is the one line under a day number: festival, then solar term,
// then the lunar day (the month name on the first day of a lunar month).
export function subLabel(d: Day): string {
  const festival = d.festivals[0];
  if (festival) return festival;
  if (d.term) return d.term;
  const label = d.lunar.label;
  return d.lunar.day === 1 ? label.slice(0, -2) : label.slice(-2);
}

// badge marks days off and Chinese make-up working days.
export function badge(d: Day): string | undefined {
  if (d.holidays.some((h) => h.off)) return "Off";
  if (d.holidays.some((h) => !h.off)) return "Work";
  return undefined;
}

function DayCell({ day, today }: { day: Day; today: string }) {
  const b = badge(day);
  const cls = [
    "day",
    day.date === today && "today",
    day.weekday >= 6 && "weekend",
    b === "Off" && "off",
  ];
  return (
    <div className={cls.filter(Boolean).join(" ")}>
      {b && <span className="badge">{b}</span>}
      <span className="num">{Number(day.date.slice(8))}</span>
      <span className="sub">{subLabel(day)}</span>
    </div>
  );
}

function Today({ day }: { day: Day }) {
  const names = [...day.festivals, ...day.holidays.map((h) => h.name), day.term].filter(Boolean);
  return (
    <div className="cal-head">
      <div className="cal-date">
        {Number(day.date.slice(5, 7))}/{Number(day.date.slice(8))}
        <span className="cal-weekday">{WEEKDAYS[day.weekday - 1]}</span>
      </div>
      <div className="muted">
        {day.lunar.year} ({day.lunar.zodiac}) {day.lunar.label}
        {names.length > 0 && ` · ${[...new Set(names)].join(" · ")}`}
      </div>
    </div>
  );
}

function Calendar({ inputs, now }: WidgetProps<Record<string, never>>) {
  const input = inputs.data;
  if (!input) return null;
  const data =
    input.hasValue && isRecord(input.value) ? (input.value as unknown as CalendarData) : undefined;
  const today = data ? isoDate(now, data.timezone) : "";
  const days = data?.months?.[today.slice(0, 7)] ?? [];
  const todayDay = days.find((d) => d.date === today);
  const lead = (days[0]?.weekday ?? 1) - 1;
  return (
    <div className="calendar">
      {todayDay && <Today day={todayDay} />}
      {days.length > 0 && (
        <div className="cal-grid">
          {WEEKDAYS.map((w) => (
            <span key={w} className="wd">
              {w}
            </span>
          ))}
          {lead > 0 && <span style={{ gridColumn: `span ${lead}` }} />}
          {days.map((d) => (
            <DayCell key={d.date} day={d} today={today} />
          ))}
        </div>
      )}
      <InputStatus input={input} />
    </div>
  );
}

export const calendar = defineWidget({
  type: "calendar",
  inputs: ["data"],
  parseOptions: () => ({ ok: true, value: {} }),
  Component: Calendar,
});
