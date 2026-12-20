import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { catalogFor } from "../i18n/catalog";
import type { Measurement } from "../kinds/sensor";
import { SensorList } from "./sensors";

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

// lines is each heading and row as plain text, in order.
function lines(items: Measurement[]): string[] {
  const groups = [
    { id: "hall", name: "Hall" },
    { id: "attic", name: "Attic" },
  ];
  const html = renderToStaticMarkup(
    <SensorList data={{ groups, items }} text={catalogFor("en")} />,
  );
  return html
    .split(/<h3[^>]*>|<div class="sensor-row[^>]*>/)
    .slice(1)
    .map((part) =>
      part
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim(),
    );
}

it("shows one sensor's readings on one row, under its group's name", () => {
  expect(
    lines([
      item("hall-temperature", "Hall", "hall", 21.5),
      item("attic-temperature", "Attic", "attic", 18),
      item("hall-humidity", "Hall", "hall", 52),
    ]),
  ).toEqual(["Hall", "Hall 21.5 °C 52 %", "Attic", "Attic 18 °C"]);
});

it("keeps different sensors of a group, and same names in different groups, apart", () => {
  expect(
    lines([
      item("a-temperature", "Desk", "hall", 20),
      item("b-temperature", "Door", "hall", 19),
      item("c-humidity", "Desk", "attic", 40),
    ]),
  ).toEqual(["Hall", "Desk 20 °C", "Door 19 °C", "Attic", "Desk 40 %"]);
});

it("marks a missing reading, and says offline once when all are missing", () => {
  expect(
    lines([
      item("hall-temperature", "Hall", "hall", null),
      item("hall-humidity", "Hall", "hall", 52),
      item("attic-temperature", "Attic", "attic", null),
      item("attic-humidity", "Attic", "attic", null),
    ]),
  ).toEqual(["Hall", "Hall offline 52 %", "Attic", "Attic offline"]);
});
