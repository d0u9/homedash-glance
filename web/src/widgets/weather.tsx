import { useState } from "react";
import { type ColorStop, isScale } from "../chart/colors";
import { LineChart } from "../chart/LineChart";
import { type Catalog, fill, nameOf, type WeatherGroup } from "../i18n/catalog";
import { clock, formatDate, hour, inDays, isoDate, localHour, round } from "../i18n/time";
import type { Place } from "../kinds/weather";
import { InputStatus, Updated } from "./InputStatus";
import { ScrollList } from "./ScrollList";
import { defineWidget, kindData, type Parsed, type WidgetProps } from "./types";
import { WeatherIcon } from "./WeatherIcon";

interface Options {
  colors?: readonly ColorStop[]; // colours the lines by temperature; without it they have one colour
}

function parseOptions(raw: Readonly<Record<string, unknown>>, text: Catalog): Parsed<Options> {
  const { colors, ...unknown } = raw;
  const name = Object.keys(unknown)[0];
  if (name) return { ok: false, error: fill(text.option.unknown, { name }) };
  if (colors === undefined) return { ok: true, value: {} };
  if (!isScale(colors)) return { ok: false, error: fill(text.option.wrong, { name: "colors" }) };
  return { ok: true, value: { colors } };
}

// WMO weather codes, one flat table: [upper bound of the code range, group].
const WMO: readonly [number, WeatherGroup][] = [
  [0, "clear"],
  [1, "mainlyClear"],
  [2, "partlyCloudy"],
  [3, "overcast"],
  [48, "fog"],
  [57, "drizzle"],
  [67, "rain"],
  [77, "snow"],
  [82, "showers"],
  [86, "snowShowers"],
  [99, "thunderstorm"],
];

// wmo returns a code's group; null or out-of-table is unknown.
export function wmo(code: number | null): { group: WeatherGroup } {
  const row = code === null ? undefined : WMO.find(([max]) => code <= max);
  return { group: row ? row[1] : "unknown" };
}

// upcomingHours are the hours from the current one on, at most n.
export function upcomingHours(p: Place, now: number, n: number): Place["hours"] {
  return p.hours.filter((h) => Date.parse(h.time) > now - 3_600_000).slice(0, n);
}

// Main is today at the place; brief leaves out the facts line when Facts
// shows them beside it.
function Main({ p, text, brief = false }: { p: Place; text: Catalog; brief?: boolean }) {
  const t = text.weather;
  const c = p.current;
  const today = p.days[0];
  const facts = [
    fill(t.feelsLike, { t: round(c.apparent_temperature) }),
    fill(t.humidity, { v: round(c.humidity) }),
    fill(t.wind, { v: round(c.wind_speed) }),
    fill(t.uv, { v: round(c.uv_index) }),
    p.air && fill(t.aqi, { v: round(p.air.us_aqi) }),
  ];
  const w = wmo(c.weather_code);
  return (
    <div className="wx-main">
      <div className="muted">{nameOf(p.name, text)}</div>
      <div className="wx-temp">
        {round(c.temperature)}°
        <span className="wx-icon">
          <WeatherIcon code={c.weather_code} />
        </span>
      </div>
      <div>
        {t[w.group]}
        {today &&
          ` · ${fill(t.highLow, { hi: round(today.temperature_max), lo: round(today.temperature_min) })}`}
      </div>
      {!brief && <div className="muted small">{facts.filter(Boolean).join(" · ")}</div>}
    </div>
  );
}

function Hourly({ p, now, locale }: { p: Place; now: number; locale: string }) {
  return (
    <div className="wx-hours">
      {upcomingHours(p, now, 6).map((h) => (
        <div key={h.time}>
          <span className="muted small">{hour(h.time, locale, p.timezone)}</span>
          <WeatherIcon code={h.weather_code} />
          <span>{round(h.temperature)}°</span>
        </div>
      ))}
    </div>
  );
}

// Facts lists today's sun times, UV index and air quality.
function Facts({ p, text }: { p: Place; text: Catalog }) {
  const t = text.weather;
  const today = p.days[0];
  const time = (iso: string | null | undefined) =>
    iso ? clock(iso, text.locale, p.timezone) : "–";
  const rows: [string, string][] = [
    [t.sunrise, time(today?.sunrise)],
    [t.sunset, time(today?.sunset)],
    [t.uvIndex, round(today?.uv_index_max ?? p.current.uv_index)],
    [t.air, p.air ? `${round(p.air.us_aqi)} · PM2.5 ${round(p.air.pm2_5)}` : "–"],
  ];
  return (
    <dl className="wx-facts">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt className="muted">{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

interface BriefProps {
  p: Place;
  now: number;
  colors: readonly ColorStop[] | undefined;
  text: Catalog;
}

// Next24 charts the coming day: temperature as a line with a value every
// three hours, and the chance of rain as bars.
function Next24({ p, now, colors, text }: BriefProps) {
  const hours = upcomingHours(p, now, 24);
  const pts = hours.map((h) => [Date.parse(h.time), h.temperature] as const);
  const every3 = hours.filter((_, i) => i % 3 === 0);
  return (
    <LineChart
      className="wx-chart"
      colors={colors}
      lines={[{ points: pts }]}
      bars={{
        points: hours.map((h) => [Date.parse(h.time), h.precipitation_probability] as const),
        max: 100,
      }}
      values={every3.flatMap((h) =>
        h.temperature === null
          ? []
          : [{ x: Date.parse(h.time), y: h.temperature, text: `${round(h.temperature)}°` }],
      )}
      ticks={every3.map((h, i) => ({
        x: Date.parse(h.time),
        text: i === 0 ? text.weather.now : hour(h.time, text.locale, p.timezone),
      }))}
    />
  );
}

// rainBlocks splits a local day into blocks of size hours and gives each
// block's highest rain chance, or null where no hour of it is known.
export function rainBlocks(p: Place, date: string, size: number): (number | null)[] {
  const out: (number | null)[] = Array.from({ length: 24 / size }, () => null);
  for (const h of p.hours) {
    if (h.precipitation_probability === null) continue;
    if (isoDate(Date.parse(h.time), p.timezone) !== date) continue;
    const i = Math.floor(localHour(h.time, p.timezone) / size);
    out[i] = Math.max(out[i] ?? 0, h.precipitation_probability);
  }
  return out;
}

// daysFrom are the place's days from date on, at most n.
export function daysFrom(p: Place, date: string, n: number): Place["days"] {
  return p.days.filter((d) => d.date >= date).slice(0, n);
}

// DayChart is one local day: the hourly temperature as a line over its
// rain chance in four-hour blocks. x is the local hour.
function DayChart({
  p,
  date,
  colors,
}: {
  p: Place;
  date: string;
  colors: readonly ColorStop[] | undefined;
}) {
  const hours = p.hours.filter((h) => isoDate(Date.parse(h.time), p.timezone) === date);
  return (
    <LineChart
      className="wx-day"
      colors={colors}
      lines={[
        {
          points: hours.map((h) => [localHour(h.time, p.timezone), h.temperature] as const),
        },
      ]}
      bars={{
        points: rainBlocks(p, date, 4).map((v, i) => [i * 4 + 2, v] as const),
        max: 100,
      }}
    />
  );
}

// Five shows the local place's five days after today (today is the
// calendar's) as columns, the first named tomorrow, each with its
// temperature over its rain chance.
function Five({
  p,
  today,
  colors,
  locale,
}: {
  p: Place;
  today: string;
  colors: readonly ColorStop[] | undefined;
  locale: string;
}) {
  return (
    <div className="wx-five">
      {daysFrom(p, today, 6)
        .slice(1)
        .map((d, i) => (
          <div key={d.date}>
            <span className="muted">
              {i === 0 ? inDays(1, locale) : formatDate(d.date, locale, { weekday: "short" })}
            </span>
            <span className="wx-five-icon">
              <WeatherIcon code={d.weather_code} />
            </span>
            <span className="wx-high">{`${round(d.temperature_max)}°`}</span>
            <span className="muted">{`${round(d.temperature_min)}°`}</span>
            <DayChart p={p} date={d.date} colors={colors} />
          </div>
        ))}
    </div>
  );
}

// Range is a day's high and low, high first, as three grid cells; the low is muted.
function Range({ hi, lo }: { hi: number | null; lo: number | null }) {
  return (
    <>
      <span className="wx-num">{`${round(hi)}°`}</span>
      <span className="muted">/</span>
      <span className="wx-num muted">{`${round(lo)}°`}</span>
    </>
  );
}

interface CityProps {
  p: Place;
  now: number;
  today: string;
  open: boolean;
  onToggle: () => void;
  colors: readonly ColorStop[] | undefined;
  text: Catalog;
}

// City is one followed place: now, the next 24 hours' temperature as a line
// over their rain chance as bars, and today's range; opened, its next three days.
function City({ p, now, today, open, onToggle, colors, text }: CityProps) {
  const d = p.days.find((x) => x.date === today);
  const hours = upcomingHours(p, now, 24);
  return (
    <div className={open ? "wx-city open" : "wx-city"}>
      <button type="button" className="wx-city-row" onClick={onToggle}>
        <span className="wx-city-name">{nameOf(p.name, text)}</span>
        <WeatherIcon code={p.current.weather_code} />
        <span className="wx-num wx-high">{`${round(p.current.temperature)}°`}</span>
        <span className="wx-sparks">
          <LineChart
            className="wx-spark"
            colors={colors}
            lines={[
              {
                points: hours.map((h) => [Date.parse(h.time), h.temperature] as const),
              },
            ]}
            bars={{
              points: hours.map((h) => [Date.parse(h.time), h.precipitation_probability] as const),
              max: 100,
            }}
          />
        </span>
        <Range hi={d?.temperature_max ?? null} lo={d?.temperature_min ?? null} />
      </button>
      {open && (
        <div className="wx-city-days">
          {daysFrom(p, today, 4)
            .slice(1)
            .map((x) => (
              <div key={x.date} className="wx-city-day">
                <span className="muted">
                  {formatDate(x.date, text.locale, { weekday: "short" })}
                </span>
                <WeatherIcon code={x.weather_code} />
                <span className="wx-num muted">{`${round(x.precipitation_probability_max)}%`}</span>
                <span />
                <Range hi={x.temperature_max} lo={x.temperature_min} />
              </div>
            ))}
        </div>
      )}
    </div>
  );
}

// Week shows the days as columns: weekday, icon, high, low, rain chance.
function Week({ p, locale }: { p: Place; locale: string }) {
  return (
    <div className="wx-week">
      {p.days.slice(0, 7).map((d) => (
        <div key={d.date}>
          <span className="muted">{formatDate(d.date, locale, { weekday: "short" })}</span>
          <span className="wx-week-icon">
            <WeatherIcon code={d.weather_code} />
          </span>
          <span>{round(d.temperature_max)}°</span>
          <span className="muted">{round(d.temperature_min)}°</span>
          <span className="muted small">{round(d.precipitation_probability_max)}%</span>
        </div>
      ))}
    </div>
  );
}

// Weather shows the first place as the local one: large has its next five
// days above the followed places, each a row that opens to three days; xlarge
// has today and the coming hours above the week in columns.
// Brief is the local weather at a glance: now, facts and the next 24
// hours. The calendar shows it too.
export function Brief({ p, now, colors, text }: BriefProps) {
  return (
    <>
      <div className="wx-head">
        <Main p={p} text={text} brief />
        <Facts p={p} text={text} />
      </div>
      <Next24 p={p} now={now} colors={colors} text={text} />
    </>
  );
}

function Weather({ inputs, options, now, text, size }: WidgetProps<Options>) {
  const [open, setOpen] = useState<string>();
  const input = inputs.data;
  if (!input) return null;
  const [first, ...rest] = kindData(input, "homedash.weather")?.items ?? [];
  const wide = size === "xlarge";
  return (
    <div className={wide ? "weather wide" : "weather"}>
      {first && wide && (
        <>
          <div className="wx-now">
            <Main p={first} text={text} />
            <Hourly p={first} now={now} locale={text.locale} />
          </div>
          <Week p={first} locale={text.locale} />
        </>
      )}
      {first && !wide && (
        <>
          <Five
            p={first}
            today={isoDate(now, first.timezone)}
            colors={options.colors}
            locale={text.locale}
          />
          <ScrollList text={text} className="wx-cities">
            {rest.map((p) => (
              <City
                key={p.id}
                p={p}
                now={now}
                today={isoDate(now, p.timezone)}
                open={open === p.id}
                onToggle={() => setOpen(open === p.id ? undefined : p.id)}
                colors={options.colors}
                text={text}
              />
            ))}
          </ScrollList>
        </>
      )}
      <Updated input={input} now={now} text={text} />
      <InputStatus input={input} text={text} />
    </div>
  );
}

export const weather = defineWidget({
  type: "weather",
  sizes: ["large", "xlarge"],
  inputs: { data: "homedash.weather" },
  parseOptions,
  Component: Weather,
});
