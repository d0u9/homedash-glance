import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { catalogFor } from "../i18n/catalog";
import type { Measurement } from "../kinds/sensor";
import { warmthOf } from "./heat";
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
    ["Hall Desk", "21.5°", "52.0%"],
    // One called like its room says so once.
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
    ["Hall Desk", "20.0°"],
    ["Door", "-0.5°"],
    ["Attic Desk", "40.0%"],
  ]);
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
    ["Hall Desk", "–", "52.0%"],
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
});
