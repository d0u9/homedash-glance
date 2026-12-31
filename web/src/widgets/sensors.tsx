import { type ColorStop, colorAt } from "../chart/colors";
import { type Catalog, fill, nameOf } from "../i18n/catalog";
import type { BinaryState, HomedashBinary } from "../kinds/binary";
import type { HomedashSensor, Measurement } from "../kinds/sensor";
import { InputStatus } from "./InputStatus";
import { type PastOf, Spark } from "./past";
import {
  calledLike,
  Primary,
  readingFormat,
  SensorName,
  shortUnit,
  temperatureOf,
} from "./reading";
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
  readings,
  past,
  text,
}: {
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
      <SensorName room={null} name={first.name} text={text} />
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

// RoomHead is a group's own line: its name, and what is on or off there. That has no
// temperature, so it stands apart from the sensors and their coloured line.
function RoomHead({
  name,
  states,
  text,
}: {
  name: string | null;
  states: readonly BinaryState[];
  text: Catalog;
}) {
  return (
    <div className="room-head">
      {name !== null && <h3>{nameOf(name, text)}</h3>}
      {states.length > 0 && (
        <ul className="room-states">
          {states.map((state) => (
            <li key={state.id} className={state.on ? "on" : undefined}>
              <StateIcon state={state} text={text} />
              {nameOf(state.name, text)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// needsHead tells whether a group has a line of its own: not when it has no name and
// nothing on or off, nor when its one sensor is called like it and says so already.
function needsHead(s: Section, list: readonly Measurement[][], text: Catalog): boolean {
  if (s.states.length > 0) return true;
  if (s.name === null) return false;
  const [first] = s.items;
  return !(list.length === 1 && first && calledLike(first.name, s.name, text));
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

// SensorList shows each group under its name, its sensors beside one line, then what has no
// group. The floor plan lists its readings with it too.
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
            {needsHead(s, list, text) && <RoomHead name={s.name} states={s.states} text={text} />}
            {list.length > 0 && (
              <>
                <span className="sensor-spine" style={{ background: spineOf(list, colors) }} />
                <ul>
                  {list.map((readings) => (
                    <Row key={readings[0]?.id} readings={readings} past={past} text={text} />
                  ))}
                </ul>
              </>
            )}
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
