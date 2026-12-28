import type { Catalog } from "../i18n/catalog";
import type { Measurement } from "../kinds/sensor";

// readingFormat writes a measurement with one decimal always, 28.0 like 28.1, so that
// none seems less exact than the next.
export const readingFormat = (locale: string) =>
  new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// shortUnit leaves out the scale's letter, as the weather does: homedash.sensor fixes
// temperatures to °C.
export const shortUnit = (unit: string) => (unit === "°C" ? "°" : unit);

// Figure is a value in two tiers: its whole number carries the meaning, so the decimal and
// the unit stand back.
export function Figure({ value, unit, text }: { value: number; unit: string; text: Catalog }) {
  const parts = readingFormat(text.locale).formatToParts(value);
  const point = parts.findIndex((p) => p.type === "decimal");
  const join = (list: typeof parts) => list.map((p) => p.value).join("");
  return (
    <>
      {join(parts.slice(0, point))}
      <small>
        {join(parts.slice(point))}
        {shortUnit(unit)}
      </small>
    </>
  );
}

// Primary is a sensor's first reading, large.
export function Primary({ m, text }: { m: Measurement; text: Catalog }) {
  if (m.value === null) return <p className="sensor-primary offline">{"–"}</p>;
  return (
    <p className="sensor-primary">
      <Figure value={m.value} unit={m.unit} text={text} />
    </p>
  );
}

// SensorName is a sensor's name, after its room's; one called like its room says so once.
export function SensorName({ room, name }: { room: string | null; name: string }) {
  return (
    <p className="sensor-name">
      {room !== null && room !== name && <span className="muted">{room} </span>}
      {name}
    </p>
  );
}

// temperatureOf is a reading in °C, null when it is of something else or has no value.
export const temperatureOf = (m: Measurement | undefined): number | null =>
  m?.quantity === "temperature" ? m.value : null;
