import { InputStatus } from "./InputStatus";
import { clock, isRecord } from "./time";
import { defineWidget, type WidgetProps } from "./types";

// Shapes from docs/topics.md §2. Units are fixed: °C, km/h, %.
interface Current {
  weather_code: number;
  is_day: boolean;
  temperature: number;
  apparent_temperature: number;
  humidity: number;
  wind_speed: number;
  uv_index: number;
}
interface Today {
  temperature_max: number;
  temperature_min: number;
}
interface Hour {
  time: string;
  temperature: number;
  weather_code: number;
}
interface DayForecast {
  date: string;
  weather_code: number;
  temperature_max: number;
  temperature_min: number;
  precipitation_probability_max: number;
}
interface Place {
  id: string;
  name: string;
  timezone: string;
  current: Current;
  today: Today;
  hourly: Hour[];
  daily: DayForecast[];
  air: { us_aqi: number } | null;
}

// WMO weather codes, one flat table: [upper bound of the code range, text, icon].
const WMO: readonly [number, string, string][] = [
  [0, "Clear", "☀️"],
  [1, "Mainly clear", "🌤️"],
  [2, "Partly cloudy", "⛅"],
  [3, "Overcast", "☁️"],
  [48, "Fog", "🌫️"],
  [57, "Drizzle", "🌦️"],
  [67, "Rain", "🌧️"],
  [77, "Snow", "🌨️"],
  [82, "Showers", "🌦️"],
  [86, "Snow showers", "🌨️"],
  [99, "Thunderstorm", "⛈️"],
];

const UNKNOWN: [number, string, string] = [Number.POSITIVE_INFINITY, "Unknown", "❔"];

function wmo(code: number): { text: string; icon: string } {
  const row = WMO.find(([max]) => code <= max) ?? UNKNOWN;
  return { text: row[1], icon: row[2] };
}

const round = (n: number) => Math.round(n);
const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const weekday = (date: string) => `${WEEKDAY[new Date(`${date}T00:00:00Z`).getUTCDay()]}`;

function Main({ p }: { p: Place }) {
  const w = wmo(p.current.weather_code);
  const facts = [
    `Feels ${round(p.current.apparent_temperature)}°`,
    `Humidity ${p.current.humidity}%`,
    `Wind ${round(p.current.wind_speed)} km/h`,
    `UV ${round(p.current.uv_index)}`,
    p.air && `AQI ${p.air.us_aqi}`,
  ].filter(Boolean);
  return (
    <div className="wx-main">
      <div className="muted">{p.name}</div>
      <div className="wx-temp">
        {round(p.current.temperature)}°<span className="wx-icon">{w.icon}</span>
      </div>
      <div>
        {w.text} · H {round(p.today.temperature_max)}° L {round(p.today.temperature_min)}°
      </div>
      <div className="muted small">{facts.join(" · ")}</div>
    </div>
  );
}

function Hourly({ p }: { p: Place }) {
  return (
    <div className="wx-hours">
      {p.hourly.slice(0, 12).map((h) => (
        <div key={h.time}>
          <span className="muted small">{clock(h.time, p.timezone).slice(0, 2)}h</span>
          <span>{wmo(h.weather_code).icon}</span>
          <span>{round(h.temperature)}°</span>
        </div>
      ))}
    </div>
  );
}

function Daily({ p }: { p: Place }) {
  const lo = Math.min(...p.daily.map((d) => d.temperature_min));
  const hi = Math.max(...p.daily.map((d) => d.temperature_max));
  const pct = (t: number) => `${((t - lo) / (hi - lo || 1)) * 100}%`;
  return (
    <div className="wx-days">
      {p.daily.map((d) => (
        <div key={d.date} className="wx-day">
          <span>{weekday(d.date)}</span>
          <span>{wmo(d.weather_code).icon}</span>
          <span className="muted small">{d.precipitation_probability_max}%</span>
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
          <span className="muted small">
            {round(p.today.temperature_min)}° / {round(p.today.temperature_max)}°
          </span>
        </div>
      ))}
    </div>
  );
}

function Weather({ inputs }: WidgetProps<Record<string, never>>) {
  const input = inputs.data;
  if (!input) return null;
  const v = input.hasValue && isRecord(input.value) ? input.value : undefined;
  const places = Array.isArray(v?.places) ? (v.places as Place[]) : [];
  const [first, ...rest] = places;
  return (
    <div className="weather">
      {first && (
        <>
          <div className="wx-top">
            <Main p={first} />
            <Daily p={first} />
          </div>
          <Hourly p={first} />
        </>
      )}
      {rest.length > 0 && <Others places={rest} />}
      <InputStatus input={input} />
    </div>
  );
}

export const weather = defineWidget({
  type: "weather",
  inputs: ["data"],
  parseOptions: () => ({ ok: true, value: {} }),
  Component: Weather,
});
