import type { Catalog } from "../i18n/catalog";
import type { HomedashSensor, Measurement } from "../kinds/sensor";
import { type Stop, warmthOf } from "./heat";
import { InputStatus } from "./InputStatus";
import { ScrollList } from "./ScrollList";
import { defineWidget, kindData, type WidgetProps } from "./types";

interface Section {
  id: string;
  name: string | null; // null: items with no group
  items: Measurement[];
}

// sections lists groups in their order, each with its items in item
// order, then ungrouped items. Empty groups are left out.
export function sections(data: HomedashSensor): Section[] {
  const out: Section[] = data.groups.map((g) => ({
    id: g.id,
    name: g.name,
    items: data.items.filter((m) => m.group === g.id),
  }));
  out.push({ id: "", name: null, items: data.items.filter((m) => m.group === null) });
  return out.filter((s) => s.items.length > 0);
}

// sensorsOf gathers a section's items by sensor: those with the same name are
// the readings of one, in item order.
export function sensorsOf(items: readonly Measurement[]): Measurement[][] {
  const names = [...new Set(items.map((m) => m.name))];
  return names.map((name) => items.filter((m) => m.name === name));
}

// readingFormat writes a measurement with one decimal always, 28.0 like 28.1, so that
// none seems less exact than the next.
export const readingFormat = (locale: string) =>
  new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// shortUnit leaves out the scale's letter, as the weather does: homedash.sensor fixes
// temperatures to °C.
export const shortUnit = (unit: string) => (unit === "°C" ? "°" : unit);

// Primary is a sensor's first reading, large: its whole number carries the meaning, so
// the decimal and the unit stand back.
function Primary({ m, text }: { m: Measurement; text: Catalog }) {
  if (m.value === null) return <p className="sensor-primary offline">{"–"}</p>;
  const parts = readingFormat(text.locale).formatToParts(m.value);
  const point = parts.findIndex((p) => p.type === "decimal");
  const join = (list: typeof parts) => list.map((p) => p.value).join("");
  return (
    <p className="sensor-primary">
      {join(parts.slice(0, point))}
      <small>
        {join(parts.slice(point))}
        {shortUnit(m.unit)}
      </small>
    </p>
  );
}

// Row is one sensor: its name with the smaller readings under it, and its first reading
// large at the end.
function Row({
  room,
  readings,
  text,
}: {
  room: string | null;
  readings: Measurement[];
  text: Catalog;
}) {
  const [first, ...rest] = readings;
  if (!first) return null;
  const value = readingFormat(text.locale);
  const offline = readings.every((m) => m.value === null);
  return (
    <li className="sensor-row">
      <p className="sensor-name">
        {room !== null && room !== first.name && <span className="muted">{room} </span>}
        {first.name}
      </p>
      <Primary m={first} text={text} />
      {(offline || rest.length > 0) && (
        <p className="sensor-rest">
          {offline
            ? text.sensor.offline
            : rest.map((m) => (
                <span key={m.id}>
                  {m.value === null ? "–" : value.format(m.value)}
                  {shortUnit(m.unit)}
                </span>
              ))}
        </p>
      )}
    </li>
  );
}

// temperatureOf is a reading in °C, null when it is of something else or has no value.
export const temperatureOf = (m: Measurement | undefined): number | null =>
  m?.quantity === "temperature" ? m.value : null;

// spineOf is a group's line: how warm its sensors are, from the first to the last, in the
// colours of the plan. Without a temperature or colours it is plain.
export function spineOf(
  sensorList: readonly Measurement[][],
  colors: readonly Stop[] | undefined,
): string {
  const spine = sensorList.map(([m]) => {
    const t = temperatureOf(m);
    return colors && t !== null ? `rgb(${warmthOf(t, colors).join(", ")})` : "var(--line)";
  });
  return `linear-gradient(${[...spine, ...spine.slice(-1)].join(", ")})`;
}

// SensorList shows the sensors of each group beside one line, then the ungrouped ones. The
// group's name stands before its first sensor's. The floor plan lists its readings with
// it too.
export function SensorList({
  data,
  text,
  colors,
}: {
  data: HomedashSensor;
  text: Catalog;
  colors?: readonly Stop[] | undefined;
}) {
  return (
    <>
      {sections(data).map((s) => {
        const list = sensorsOf(s.items);
        return (
          <div key={s.id} className="sensor-group">
            <span className="sensor-spine" style={{ background: spineOf(list, colors) }} />
            <ul>
              {list.map((readings, i) => (
                <Row
                  key={readings[0]?.id}
                  room={i === 0 ? s.name : null}
                  readings={readings}
                  text={text}
                />
              ))}
            </ul>
          </div>
        );
      })}
    </>
  );
}

function Sensors({ inputs, text }: WidgetProps<Record<string, never>>) {
  const input = inputs.data;
  if (!input) return null;
  const data = kindData(input, "homedash.sensor");
  return (
    <div className="sensors">
      <ScrollList text={text} className="sensor-groups">
        {data && <SensorList data={data} text={text} />}
      </ScrollList>
      <InputStatus input={input} text={text} />
    </div>
  );
}

export const sensors = defineWidget({
  type: "sensors",
  sizes: ["medium", "large", "xlarge"],
  inputs: { data: "homedash.sensor" },
  parseOptions: () => ({ ok: true, value: {} }),
  Component: Sensors,
});
