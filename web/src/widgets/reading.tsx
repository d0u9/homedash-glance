import { type Catalog, lookup, nameOf } from "../i18n/catalog";
import type { Measurement } from "../kinds/sensor";

// readingFormat writes a measurement with one decimal always, 28.0 like 28.1, so that
// none seems less exact than the next. Where whole numbers do, least and most say otherwise.
export const readingFormat = (locale: string, least = 1, most = least) =>
  new Intl.NumberFormat(locale, { minimumFractionDigits: least, maximumFractionDigits: most });

// shortUnit is a unit as the page's language writes it. A temperature's leaves out the
// scale's letter, as the weather does: homedash.sensor fixes temperatures to °C.
export const shortUnit = (unit: string, { units }: Catalog) => lookup(units, unit) ?? unit;

const rates = ["B/s", "kB/s", "MB/s", "GB/s"];

// scaled is a rate of bytes in the unit in which it is short, with a decimal while it is less
// than ten. Any other measurement stays as it is.
export function scaled(value: number, unit: string): { value: number; unit: string; most: number } {
  if (unit !== "B/s") return { value, unit, most: 0 };
  let step = 0;
  let left = value;
  while (Math.round(left) >= 1000 && step < rates.length - 1) {
    left /= 1000;
    step++;
  }
  return { value: left, unit: rates[step] ?? unit, most: step > 0 && left < 9.95 ? 1 : 0 };
}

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
        {shortUnit(unit, text)}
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

// calledLike tells whether a sensor and its room have one name on the page, which is then
// said once.
export const calledLike = (name: string, room: string, text: Catalog) =>
  nameOf(name, text) === nameOf(room, text);

// SensorName is a sensor's name, after its room's; one called like its room says so once.
export function SensorName({
  room,
  name,
  text,
}: {
  room: string | null;
  name: string;
  text: Catalog;
}) {
  const apart = room !== null && !calledLike(name, room, text);
  return (
    <p className="sensor-name">
      {apart && <span className="muted">{nameOf(room, text)} </span>}
      {nameOf(name, text)}
    </p>
  );
}

// temperatureOf is a reading in °C, null when it is of something else or has no value.
export const temperatureOf = (m: Measurement | undefined): number | null =>
  m?.quantity === "temperature" ? m.value : null;
