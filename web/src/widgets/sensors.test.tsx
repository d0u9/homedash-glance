import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { warmthOf } from "../chart/colors";
import { catalogFor } from "../i18n/catalog";
import type { BinaryState } from "../kinds/binary";
import type { Measurement } from "../kinds/sensor";
import { floorplan, PinView } from "./floorplan";
import { StateIcon } from "./StateIcon";
import { SensorList, spineOf } from "./sensors";

const item = (
  id: string,
  name: string,
  group: string | null,
  value: number | null,
): Measurement => ({
  id,
  name,
  group,
  quantity: id.endsWith("humidity") ? "humidity" : "temperature",
  unit: id.endsWith("humidity") ? "%" : "°C",
  value,
  updated_at: null,
  ref: null,
});

// rows is each sensor as plain text: its name, its first reading, the others.
function rows(items: Measurement[]): string[][] {
  const groups = [
    { id: "hall", name: "Hall" },
    { id: "attic", name: "Attic" },
  ];
  const html = renderToStaticMarkup(
    <SensorList data={{ groups, items }} text={catalogFor("en")} />,
  );
  return html
    .split("<li")
    .slice(1)
    .map((row) =>
      [...row.matchAll(/<p[^>]*>(.*?)<\/p>/g)].map(([, p]) =>
        (p ?? "").replace(/<\/span><span>/g, " ").replace(/<[^>]+>/g, ""),
      ),
    );
}

it("shows each sensor's first reading before the others, by group", () => {
  expect(
    rows([
      item("desk-temperature", "Desk", "hall", 21.54),
      item("attic-temperature", "Attic", "attic", 18),
      item("desk-humidity", "Desk", "hall", 52),
      item("loose-humidity", "Loose", null, 40),
    ]),
  ).toEqual([
    ["Desk", "21.5°", "52.0%"],
    ["Attic", "18.0°"],
    ["Loose", "40.0%"],
  ]);
});

it("keeps different sensors of a group, and same names in different groups, apart", () => {
  expect(
    rows([
      item("a-temperature", "Desk", "hall", 20),
      item("b-temperature", "Door", "hall", -0.5),
      item("c-humidity", "Desk", "attic", 40),
    ]),
  ).toEqual([
    ["Desk", "20.0°"],
    ["Door", "-0.5°"],
    ["Desk", "40.0%"],
  ]);
});

it("puts a room's name over its sensors, once when its only sensor is called like it", () => {
  const html = renderToStaticMarkup(
    <SensorList
      data={{
        groups: [
          { id: "hall", name: "Hall" },
          { id: "attic", name: "Attic" },
        ],
        items: [
          item("a-temperature", "Desk", "hall", 20),
          item("b-temperature", "Attic", "attic", 18),
          item("c-temperature", "Loose", null, 19),
        ],
      }}
      text={catalogFor("en")}
    />,
  );
  expect([...html.matchAll(/<h3>(.*?)<\/h3>/g)].map(([, name]) => name)).toEqual(["Hall"]);
  expect(html.split("Attic")).toHaveLength(2);
});

it("marks a missing reading, and says offline when all are missing", () => {
  expect(
    rows([
      item("a-temperature", "Desk", "hall", null),
      item("a-humidity", "Desk", "hall", 52),
      item("b-temperature", "Door", "hall", null),
      item("b-humidity", "Door", "hall", null),
    ]),
  ).toEqual([
    ["Desk", "–", "52.0%"],
    ["Door", "–", "offline"],
  ]);
});

it("colours a group's line by its temperatures, and leaves it plain without one or without colours", () => {
  const colors = [
    { at: 0, color: "#0000ff" },
    { at: 40, color: "#ff0000" },
  ];
  const colour = (t: number) => `rgb(${warmthOf(t, colors).join(", ")})`;
  expect(
    spineOf(
      [[item("a-temperature", "Desk", "hall", 20)], [item("b-temperature", "Door", "hall", 30)]],
      colors,
    ),
  ).toBe(`linear-gradient(${colour(20)}, ${colour(30)}, ${colour(30)})`);
  expect(spineOf([[item("c-humidity", "Desk", "hall", 40)]], colors)).not.toContain("rgb");
  expect(spineOf([[item("a-temperature", "Desk", "hall", null)]], colors)).not.toContain("rgb");
  expect(spineOf([[item("a-temperature", "Desk", "hall", 20)]], undefined)).not.toContain("rgb");
  expect(spineOf([], colors)).toBe("var(--line)");
});

const state = (id: string, group: string | null, on: boolean | null, what = "switch") =>
  ({ id, name: id, group, what, on, updated_at: null, ref: null }) satisfies BinaryState;

it("lists what is on or off beside its room's name, apart from the sensors, and rooms that only have such", () => {
  const html = renderToStaticMarkup(
    <SensorList
      data={{
        groups: [{ id: "hall", name: "Hall" }],
        items: [item("a-temperature", "Desk", "hall", 20), item("b-humidity", "Loose", null, 40)],
      }}
      states={{
        groups: [
          { id: "hall", name: "Hall" },
          { id: "attic", name: "Attic" },
        ],
        items: [
          state("fan", "hall", false),
          state("lamp", "attic", true),
          state("leak", "attic", null),
        ],
      }}
      text={catalogFor("en")}
    />,
  );
  const heads = html
    .split('<div class="room-head">')
    .slice(1)
    .map((head) => head.split("</div>")[0]?.replace(/<title>.*?<\/title>/g, ""))
    .map((head) => [...(head ?? "").matchAll(/>([^<]+)</g)].map(([, word]) => word));
  expect(heads).toEqual([
    ["Hall", "fan"],
    ["Attic", "lamp", "leak"],
  ]);
  const names = [...html.matchAll(/<p class="sensor-name">(.*?)<\/p>/g)].map(([, p]) => p);
  expect(names).toEqual(["Desk", "Loose"]);
  // A line is for sensors: the room without any has none.
  expect(html.split("sensor-spine")).toHaveLength(3);
  const titles = [...html.matchAll(/<title>(.*?)<\/title>/g)].map(([, t]) => t);
  expect(titles).toEqual(["fan · off", "lamp · on", "leak · not known"]);
});

it("tells on, off and not known apart by shape, and a trouble by its colour too", () => {
  const icon = (on: boolean | null, what: string) => {
    const html = renderToStaticMarkup(
      <StateIcon state={state("x", null, on, what)} text={catalogFor("en")} />,
    );
    return [html.match(/class="state-icon ([^"]*)"/)?.[1], html.split("<path").length - 1];
  };
  expect([icon(true, "switch"), icon(false, "switch"), icon(null, "switch")]).toEqual([
    ["on", 1],
    ["off", 1],
    ["unknown", 2],
  ]);
  expect([icon(true, "moisture"), icon(false, "moisture")]).toEqual([
    ["on alarm", 1],
    ["off", 1],
  ]);
  expect(icon(true, "carbon-monoxide")[0]).toBe("on alarm");
  // A word it has no icon for is shown all the same.
  expect(icon(true, "constructor")).toEqual(["on", 1]);
});

it("lists what is on or off beside the plan before any reading has come", () => {
  const some = (value: unknown) => ({ hasValue: true, value, freshness: "fresh" as const });
  const drawn = floorplan.render(
    {},
    {
      layout: some({ floorplan: { file: "plan.svg", width: 10, height: 10 }, items: [] }),
      readings: { hasValue: false, freshness: "empty" },
      states: some({ groups: [], items: [state("lamp", null, true)] }),
    },
    {
      now: 0,
      text: catalogFor("en"),
      size: "xlarge",
      detail: () => ({ status: "loading" }),
      detailOf: () => undefined,
    },
  );
  if (!drawn.ok) throw new Error(drawn.error);
  expect(renderToStaticMarkup(drawn.value)).toContain("<title>lamp · on</title>");
});

it("calls a state on the plan what its marker does, and says which refs nothing carries", () => {
  const pin = {
    marker: { id: "a", name: "Corner", x: 0, y: 0, refs: ["x", "gone"] as [string, string] },
    name: "Corner",
    primary: undefined,
    state: state("lamp", null, true),
    missing: ["gone"],
  };
  const html = renderToStaticMarkup(
    <PinView pin={pin} at={{ left: 0, top: 0 }} text={catalogFor("en")} />,
  );
  expect(html).toContain("<title>Corner · no reading for gone · on</title>");
});
