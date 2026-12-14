import { type Catalog, fill, type WeatherGroup } from "../i18n/catalog";
import type { Place } from "../kinds/weather";
import { InputStatus } from "./InputStatus";
import { formatDate, hour, round } from "./time";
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

function Main({ p, text }: { p: Place; text: Catalog }) {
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
      <div className="muted small">{facts.filter(Boolean).join(" · ")}</div>
    </div>
  );
}

function Hourly({ p, now, locale }: { p: Place; now: number; locale: string }) {
  return (
    <div className="wx-hours">
      {upcomingHours(p, now, 12).map((h) => (
        <div key={h.time}>
          <span className="muted small">{hour(h.time, locale, p.timezone)}</span>
          <span>{wmo(h.weather_code).icon}</span>
          <span>{round(h.temperature)}°</span>
        </div>
      ))}
    </div>
  );
}

// tempRange is the lowest minimum and highest maximum over known days.
export function tempRange(days: Place["days"]): [number, number] {
  const lows = days.flatMap((d) => (d.temperature_min === null ? [] : [d.temperature_min]));
  const highs = days.flatMap((d) => (d.temperature_max === null ? [] : [d.temperature_max]));
  return [Math.min(...lows), Math.max(...highs)];
}

function Daily({ p, locale }: { p: Place; locale: string }) {
  const [lo, hi] = tempRange(p.days);
  const pct = (t: number | null) => `${(((t ?? lo) - lo) / (hi - lo || 1)) * 100}%`;
  return (
    <div className="wx-days">
      {p.days.map((d) => (
        <div key={d.date} className="wx-day">
          <span>{formatDate(d.date, locale, { weekday: "short" })}</span>
          <span>{wmo(d.weather_code).icon}</span>
          <span className="muted small">{round(d.precipitation_probability_max)}%</span>
          <span>{round(d.temperature_min)}°</span>
          <span className="range">
            <span
              style={{
                left: pct(d.temperature_min),
                right: `calc(100% - ${pct(d.temperature_max)})`,
              }}
            />
          </span>
          <span>{round(d.temperature_max)}°</span>
        </div>
      ))}
    </div>
  );
}

function Others({ places }: { places: Place[] }) {
  return (
    <div className="wx-others">
      {places.map((p) => (
        <div key={p.id} className="row">
          <span>{p.name}</span>
          <span>{wmo(p.current.weather_code).icon}</span>
          <span className="num">{round(p.current.temperature)}°</span>
          {p.days[0] && (
            <span className="muted small">
              {round(p.days[0].temperature_min)}° / {round(p.days[0].temperature_max)}°
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

function Weather({ inputs, now, text }: WidgetProps<Record<string, never>>) {
  const input = inputs.data;
  if (!input) return null;
  const [first, ...rest] = kindData(input, "homedash.weather")?.items ?? [];
  return (
    <div className="weather">
      {first && (
        <>
          <div className="wx-top">
            <Main p={first} text={text} />
            <Daily p={first} locale={text.locale} />
          </div>
          <Hourly p={first} now={now} locale={text.locale} />
        </>
      )}
      {rest.length > 0 && <Others places={rest} />}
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
