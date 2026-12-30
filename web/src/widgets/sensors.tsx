import { type ColorStop, colorAt } from "../chart/colors";
import { type Catalog, fill, nameOf } from "../i18n/catalog";
import type { BinaryState, HomedashBinary } from "../kinds/binary";
import type { HomedashSensor, Measurement } from "../kinds/sensor";
import { InputStatus } from "./InputStatus";
import { type PastOf, Spark } from "./past";
import { Primary, readingFormat, SensorName, shortUnit, temperatureOf } from "./reading";
import { ScrollList } from "./ScrollList";
import { StateIcon } from "./StateIcon";
import { defineWidget, kindData, type WidgetProps } from "./types";

interface Section {
  id: string;
  name: string | null; // null: items with no group
  items: Measurement[];
  states: BinaryState[];
}

// sections lists groups in their order, each with its measurements and then its states,
// then what has no group. Groups that only states have come after the others. Empty groups
// are left out.
export function sections(data: HomedashSensor, states?: HomedashBinary): Section[] {
  const known = new Set(data.groups.map((g) => g.id));
  const more = states?.groups.filter((g) => !known.has(g.id)) ?? [];
  const of = (group: string | null) => ({
    items: data.items.filter((m) => m.group === group),
    states: states?.items.filter((s) => s.group === group) ?? [],
  });
  const out: Section[] = [...data.groups, ...more].map((g) => ({
    id: g.id,
    name: g.name,
    ...of(g.id),
  }));
  out.push({ id: "", name: null, ...of(null) });
  return out.filter((s) => s.items.length + s.states.length > 0);
}

// sensorsOf gathers a section's items by sensor: those with the same name are
// the readings of one, in item order.
export function sensorsOf(items: readonly Measurement[]): Measurement[][] {
  const names = [...new Set(items.map((m) => m.name))];
  return names.map((name) => items.filter((m) => m.name === name));
}

// Row is one sensor: its name with the smaller readings under it, and its first reading
// large at the end. A temperature whose past can be had shows the last day between them,
// and is picked by a press.
function Row({
  room,
  readings,
  past,
  text,
}: {
  room: string | null;
  readings: Measurement[];
  past: PastOf | undefined;
  text: Catalog;
}) {
  const [first, ...rest] = readings;
  if (!first) return null;
  const drawn = first.quantity === "temperature" ? past : undefined;
  const picked = drawn?.picked === first.id;
  const value = readingFormat(text.locale);
  const offline = readings.every((m) => m.value === null);
  return (
    <li className={`sensor-row${drawn ? " with-past" : ""}${picked ? " picked" : ""}`}>
      {drawn && (
        <button
          type="button"
          className="sensor-pick"
          aria-label={fill(text.past.show, { name: nameOf(first.name, text) })}
          aria-pressed={picked}
          onClick={() => drawn.onPick(picked ? undefined : first.id)}
        />
      )}
      <SensorName room={room} name={first.name} text={text} />
      {drawn && <Spark m={first} past={drawn} colors={drawn.colors} />}
      <Primary m={first} text={text} />
      {(offline || rest.length > 0) && (
        <p className="sensor-rest">
          {offline
            ? text.sensor.offline
            : rest.map((m) => (
                <span key={m.id}>
                  {m.value === null ? "–" : value.format(m.value)}
                  {shortUnit(m.unit, text)}
                </span>
              ))}
        </p>
      )}
    </li>
  );
}

// StateRow is one thing that is on or off: its name, and an icon where a sensor has its
// number.
function StateRow({
  room,
  state,
  text,
}: {
  room: string | null;
  state: BinaryState;
  text: Catalog;
}) {
  return (
    <li className="sensor-row state">
      <SensorName room={room} name={state.name} text={text} />
      <StateIcon state={state} text={text} />
    </li>
  );
}

// spineOf is a group's line: how warm its sensors are, from the first to the last, in the
// colours of the plan. Without a temperature or colours it is plain.
export function spineOf(
  sensorList: readonly Measurement[][],
  colors: readonly ColorStop[] | undefined,
): string {
  const spine = sensorList.map(([m]) => {
    const t = temperatureOf(m);
    return colors && t !== null ? colorAt(t, colors) : "var(--line)";
  });
  if (spine.length === 0) return "var(--line)";
  return `linear-gradient(${[...spine, ...spine.slice(-1)].join(", ")})`;
}

// SensorList shows the sensors of each group beside one line, then the ungrouped ones. The
// group's name stands before its first sensor's. The floor plan lists its readings with
// it too.
export function SensorList({
  data,
  states,
  past,
  text,
  colors,
}: {
  data: HomedashSensor;
  states?: HomedashBinary | undefined;
  past?: PastOf | undefined;
  text: Catalog;
  colors?: readonly ColorStop[] | undefined;
}) {
  return (
    <>
      {sections(data, states).map((s) => {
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
                  past={past}
                  text={text}
                />
              ))}
              {s.states.map((state, i) => (
                <StateRow
                  key={state.id}
                  room={i === 0 && list.length === 0 ? s.name : null}
                  state={state}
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
