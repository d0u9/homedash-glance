import { LineChart } from "../chart/LineChart";
import { type Catalog, fill, type WeatherGroup } from "../i18n/catalog";
import type { Place } from "../kinds/weather";
import { InputStatus } from "./InputStatus";
import { clock, formatDate, hour, round } from "./time";
import { defineWidget, kindData, type WidgetProps } from "./types";

// WMO weather codes, one flat table: [upper bound of the code range, group, icon].
const WMO: readonly [number, WeatherGroup, string][] = [
  [0, "clear", "☀️"],
  [1, "mainlyClear", "🌤️"],
  [2, "partlyCloudy", "⛅"],
  [3, "overcast", "☁️"],
  [48, "fog", "🌫️"],
  [57, "drizzle", "🌦️"],
  [67, "rain", "🌧️"],
  [77, "snow", "🌨️"],
  [82, "showers", "🌦️"],
  [86, "snowShowers", "🌨️"],
  [99, "thunderstorm", "⛈️"],
];

// wmo returns a code's group and icon; null or out-of-table is unknown.
export function wmo(code: number | null): { group: WeatherGroup; icon: string } {
  const row = code === null ? undefined : WMO.find(([max]) => code <= max);
  return row ? { group: row[1], icon: row[2] } : { group: "unknown", icon: "❔" };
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
      <div className="muted">{p.name}</div>
      <div className="wx-temp">
        {round(c.temperature)}°<span className="wx-icon">{w.icon}</span>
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
          <span>{wmo(h.weather_code).icon}</span>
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

// Next24 charts the coming day: temperature as a line with a value every
// three hours, and the chance of rain as bars.
function Next24({ p, now, text }: { p: Place; now: number; text: Catalog }) {
  const hours = upcomingHours(p, now, 24);
  const pts = hours.map((h) => [Date.parse(h.time), h.temperature] as const);
  const every3 = hours.filter((_, i) => i % 3 === 0);
  return (
    <LineChart
      className="wx-chart"
      lines={[{ points: pts, className: "temp" }]}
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

// Cities lists the other places: name, condition and today's range.
function Cities({ places, text }: { places: Place[]; text: Catalog }) {
  return (
    <div className="wx-cities">
      {places.map((p) => {
        const w = wmo(p.current.weather_code);
        const d = p.days[0];
        return (
          <div key={p.id} className="wx-city">
            <span>{p.name}</span>
            <span className="muted">
              {w.icon} {text.weather[w.group]}
            </span>
            <span className="num">
              {d ? `${round(d.temperature_min)}–${round(d.temperature_max)}°` : "–"}
            </span>
          </div>
        );
      })}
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
          <span className="wx-week-icon">{wmo(d.weather_code).icon}</span>
          <span>{round(d.temperature_max)}°</span>
          <span className="muted">{round(d.temperature_min)}°</span>
          <span className="muted small">{round(d.precipitation_probability_max)}%</span>
        </div>
      ))}
    </div>
  );
}

// Weather shows the first place as the local one: large has today, its
// facts, the coming day as a chart and the other places as a list; xlarge
// has today and the coming hours above the week in columns.
// Brief is the local weather at a glance: now, facts and the next 24
// hours. The calendar shows it too.
export function Brief({ p, now, text }: { p: Place; now: number; text: Catalog }) {
  return (
    <>
      <div className="wx-head">
        <Main p={p} text={text} brief />
        <Facts p={p} text={text} />
      </div>
      <Next24 p={p} now={now} text={text} />
    </>
  );
}

function Weather({ inputs, now, text, size }: WidgetProps<Record<string, never>>) {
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
          <Brief p={first} now={now} text={text} />
          <Cities places={rest} text={text} />
        </>
      )}
      <InputStatus input={input} text={text} />
    </div>
  );
}

export const weather = defineWidget({
  type: "weather",
  sizes: ["large", "xlarge"],
  inputs: { data: "homedash.weather" },
  parseOptions: () => ({ ok: true, value: {} }),
  Component: Weather,
});
