import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { catalogFor } from "../i18n/catalog";
import type { BinaryState } from "../kinds/binary";
import type { Measurement } from "../kinds/sensor";
import { healthOf, machinesOf, ServerList, servers } from "./servers";

const text = catalogFor("en");
const options = { columns: ["cpu", "memory"], facts: ["temperature", "uptime"] };
const groups = [
  { id: "host-b", name: "host-b" },
  { id: "host-a", name: "Attic" },
];

// reading is of the machine itself when it has the group's name, else of a part.
const reading = (
  group: string | null,
  name: string,
  quantity: string,
  unit: string,
  value: number | null,
): Measurement => ({
  id: `${group}-${name}-${quantity}`,
  name,
  group,
  quantity,
  unit,
  value,
  updated_at: null,
  ref: null,
});
const state = (group: string, name: string, what: string, on: boolean | null): BinaryState => ({
  id: `${group}-${name}`,
  name,
  group,
  what,
  on,
  updated_at: null,
  ref: null,
});

// shown is the table as plain text, by row: a machine's name, what stands under it, and its
// share of each column with how much of its bar is cut off; or its details, by name.
function shown(items: Measurement[], states: BinaryState[] = [], open: string | null = null) {
  const machines = machinesOf({ groups, items }, { groups, items: states });
  return renderToStaticMarkup(
    <ServerList machines={machines} options={options} open={open} onOpen={() => {}} text={text} />,
  )
    .split("<tr")
    .slice(1)
    .map((row) =>
      [
        ...row.matchAll(
          /<p[^>]*>(.*?)<\/p>|<(?:th scope="col"|dt|dd[^>]*)>(.*?)<\/(?:th|dt|dd)>|inset\(0 ([^ ]*)|<td><\/td>/g,
        ),
      ].map(
        ([, p, word, left]) =>
          left ?? word ?? (p ?? "").replace(/<\/span><span>/g, ", ").replace(/<[^>]+>/g, ""),
      ),
    );
}

const running = [
  reading("host-a", "Attic", "cpu", "%", 7.46),
  reading("host-b", "host-b", "temperature", "°C", 51.25),
  reading("host-b", "host-b", "memory", "%", 140),
  reading("host-a", "Attic", "uptime", "d", 9),
  reading("host-a", "Fan 1", "fan", "%", 18),
];

it("gives a column to what the options name, and to nothing else", () => {
  expect(shown(running)).toEqual([
    ["CPU", "Memory"],
    ["host-b", "51.3°", "", "140%", "0%"],
    ["Attic", "Uptime 9d", "7%", "92.54%", ""],
  ]);
});

it("keeps every other reading and state in the details", () => {
  const states = [
    state("host-a", "Supply 1", "problem", false),
    state("host-a", "Supply 2", "problem", null),
    state("host-a", "Power", "power", true),
  ];
  expect(shown(running, states, "host-a")[3]).toEqual([
    "Fan 1",
    "18%",
    "Supply 1",
    "OK",
    "Supply 2",
    "–",
    "Power",
    "on",
  ]);
});

it("says what is wrong in place of the facts, which the details then have", () => {
  const fault = [state("host-a", "Fan 2", "problem", true)];
  const rows = shown(running, fault, "host-a");
  expect(rows[2]?.slice(0, 2)).toEqual(["Attic", "Fan 2: fault"]);
  expect(rows[3]).toEqual(["Uptime", "9d", "Fan 1", "18%", "Fan 2", "fault"]);
});

it("tells a system that is down from a machine without power", () => {
  const silent = [
    reading("host-a", "Attic", "cpu", "%", null),
    reading("host-a", "Attic", "memory", "%", null),
    reading("host-a", "Inlet", "temperature", "°C", 24),
  ];
  const line = (states: BinaryState[]) => shown(silent, states)[1]?.[1];
  expect(line([])).toBe("offline");
  expect(line([state("host-a", "Power", "power", true)])).toBe("no answer, has power");
  expect(line([state("host-a", "Power", "power", false)])).toBe("switched off");

  const health = (items: Measurement[], states: BinaryState[] = []) =>
    machinesOf({ groups, items }, { groups, items: states }).map((m) =>
      healthOf(m, options.columns),
    );
  expect(health(running)).toEqual(["up", "up"]);
  expect(health(silent)).toEqual(["down"]);
  // One missing share is no outage.
  expect(health([...silent.slice(1), reading("host-a", "Attic", "cpu", "%", 0)])).toEqual(["up"]);
  expect(health(running, [state("host-a", "Door", "door", true)])).toEqual(["up", "up"]);
});

it("refuses options that are no lists of words", () => {
  const context = {
    now: 0,
    text,
    size: "large" as const,
    detail: () => ({ status: "loading" as const }),
    detailOf: () => undefined,
  };
  const ok = (raw: Record<string, unknown>) => servers.render(raw, {}, context).ok;
  expect(ok(options)).toBe(true);
  expect(ok({ columns: "cpu" })).toBe(false);
  expect(ok({ facts: [1] })).toBe(false);
  expect(ok({ limits: { high: 80, full: 90 } })).toBe(true);
  expect(ok({ limits: { high: 90, full: 80 } })).toBe(false);
  expect(ok({ limits: 80 })).toBe(false);
});

it("marks a share only from the limits it is given", () => {
  const items = [70, 80, 90].map((v, i) => reading(null, `host-${i}`, "cpu", "%", v));
  const marks = (limits?: { high: number; full: number }) =>
    renderToStaticMarkup(
      <ServerList
        machines={machinesOf({ groups, items })}
        options={{ ...options, ...(limits && { limits }) }}
        open={null}
        onOpen={() => {}}
        text={text}
      />,
    ).match(/server-share[^"]*/g);
  expect(marks()).toEqual(["server-share", "server-share", "server-share"]);
  expect(marks({ high: 80, full: 90 })).toEqual([
    "server-share",
    "server-share high",
    "server-share full",
  ]);
});
