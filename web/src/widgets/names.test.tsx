import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import layout from "../../../examples/demo/assets/layout.json";
import binary from "../../../examples/demo/samples/binary.json";
import calendar from "../../../examples/demo/samples/calendar.json";
import news from "../../../examples/demo/samples/news.json";
import stocks from "../../../examples/demo/samples/quote-stocks.json";
import sensor from "../../../examples/demo/samples/sensor.json";
import weather from "../../../examples/demo/samples/weather.json";
import type { WidgetSpec } from "../config/types";
import { catalogFor } from "../i18n/catalog";
import type { BinaryState } from "../kinds/binary";
import type { HomedashLayout } from "../kinds/layout";
import type { Measurement } from "../kinds/sensor";
import { PinView } from "./floorplan";
import { PastView } from "./past";
import { builtins } from "./registry";
import { SensorList } from "./sensors";
import { ServerList } from "./servers";
import { WidgetHost } from "./WidgetHost";

const samples = {
  layout: { contract: "homedash.layout", data: layout },
  binary,
  calendar,
  news,
  stocks,
  sensor,
  weather,
};

// textsIn collects every text under one of the keys in a sample, at any depth.
function textsIn(v: unknown, keys: string[], key = ""): string[] {
  if (typeof v === "string") return keys.includes(key) ? [v] : [];
  if (Array.isArray(v)) return v.flatMap((x) => textsIn(x, keys, key));
  if (typeof v !== "object" || v === null) return [];
  return Object.entries(v).flatMap(([k, x]) => textsIn(x, keys, k));
}

const names = [
  ...new Set([...textsIn(samples, ["name"]), ...textsIn(news, ["source"])]),
  "Card title",
];
const chinese = [...new Set(textsIn(calendar, ["solar_term", "festivals"]))];
// A table that marks each name shows which of them a widget wrote without asking it.
const marked = Object.fromEntries([...names, ...chinese].map((n, i) => [n, `[[${i}]]`]));
const text = catalogFor("en", { en: marked });
const now = `${calendar.data.items[0]?.id}T12:00:00Z`;

const specs: WidgetSpec[] = [
  {
    type: "calendar",
    size: "xlarge",
    bindings: ofSources({ data: "calendar", weather: "weather" }),
  },
  {
    type: "floorplan",
    size: "xlarge",
    bindings: ofSources({ layout: "layout", readings: "sensor", states: "binary" }),
  },
  { type: "weather", size: "xlarge", bindings: ofSources({ data: "weather" }) },
  { type: "weather", size: "large", bindings: ofSources({ data: "weather" }) },
  { type: "news", size: "large", bindings: ofSources({ data: "news" }) },
  { type: "markets", size: "large", bindings: ofSources({ data: "stocks" }) },
  { type: "sensors", size: "large", bindings: ofSources({ data: "sensor" }) },
  { type: "servers", size: "large", bindings: ofSources({ data: "sensor", states: "binary" }) },
];

function ofSources(inputs: Record<string, string>) {
  return Object.fromEntries(Object.entries(inputs).map(([k, source]) => [k, { source }]));
}

// unmarked are the names in what a reader sees or hears of the page that no table gave.
function unmarked(html: string): string[] {
  const words = html.replace(/<title>|<[^>]*?(?:title|aria-label)="([^"]*)"[^>]*>/g, " $1 ");
  const shown = words.replace(/<[^>]*>/g, "\n").split("\n");
  return names.filter((n) => shown.some((s) => s.includes(n)));
}

const render = (spec: WidgetSpec, at = Date.parse(now)) =>
  renderToStaticMarkup(
    <WidgetHost
      registry={builtins()}
      spec={{ ...spec, title: "Card title" }}
      area="1 / 1"
      sources={Object.fromEntries(
        Object.entries(samples).map(([id, s]) => [
          id,
          { sample: { data: s.data, received_at: now }, error: null },
        ]),
      )}
      contracts={Object.fromEntries(Object.entries(samples).map(([id, s]) => [id, s.contract]))}
      now={at}
      text={text}
      detail={() => ({ status: "loading" })}
      detailOf={() => undefined}
    />,
  );

it.each(specs)("$type, $size, shows every name through the deployment's table", (spec) => {
  const html = render(spec);
  expect(html).toContain(`<h2>${marked["Card title"]}</h2>`);
  expect(html).not.toContain("config-error");
  // More than the title: the widget did show names of its data.
  expect(new Set(html.match(/\[\[\d+\]\]/g)).size).toBeGreaterThan(1);
  expect(unmarked(html)).toEqual([]);
});

// The rest shows only once something is pressed or measured in a browser.
const [group] = sensor.data.groups;
const readings = sensor.data.items as Measurement[];
const [first] = readings;
const [state] = binary.data.items as BinaryState[];

it("a machine's details show the names of parts and states through the table", () => {
  if (!group || !first || !state) throw Error("the samples have no names");
  const machine = { id: group.id, name: group.name, readings: [first], states: [state] };
  const html = renderToStaticMarkup(
    <ServerList
      machines={[machine]}
      options={{ columns: [], facts: [], limits: {}, tags: {}, notes: {} }}
      problems={[]}
      past={undefined}
      picked={undefined}
      onPick={() => undefined}
      open={group.id}
      onOpen={() => undefined}
      text={text}
    />,
  );
  for (const { name } of [group, first, state]) expect(html).toContain(marked[name]);
  expect(unmarked(html)).toEqual([]);
});

it("a marker and the past of a reading show names through the table", () => {
  if (!group || !first) throw Error("the samples have no names");
  const [marker] = (layout as HomedashLayout).items;
  if (!marker) throw Error("the sample has no marker");
  const pin = { marker, name: first.name, primary: first, state: undefined };
  const at = { left: 0, top: 0 };
  const past = {
    read: () => ({ status: "loading" as const }),
    now: 0,
    colors: undefined,
    picked: first.id,
    onPick: () => undefined,
  };
  for (const view of [
    <PinView pin={{ ...pin, missing: [] }} at={at} text={text} />,
    <PinView pin={{ ...pin, missing: ["x"] }} at={at} text={text} />,
    <PastView room={group.name} m={first} past={past} text={text} />,
    <SensorList data={{ groups: [group], items: [first] }} past={past} text={text} />,
  ]) {
    const html = renderToStaticMarkup(view);
    expect(html).toContain(marked[first.name]);
    expect(unmarked(html)).toEqual([]);
  }
});

it("the tag of a holiday shows its name through the table", () => {
  const day = calendar.data.items.find((d) => d.holidays.length > 0);
  const [holiday] = day?.holidays ?? [];
  if (!day || !holiday) throw Error("the sample has no holiday");
  const html = render(
    { type: "calendar", size: "large", bindings: ofSources({ data: "calendar" }) },
    Date.parse(`${day.id}T04:00:00Z`),
  );
  expect(html).toContain(`>${marked[holiday.name]} ${text.calendar.off}<`);
  expect(unmarked(html)).toEqual([]);
});

it("the Chinese calendar stays as the data has it, whatever a table says", () => {
  const term = calendar.data.items.find((d) => d.solar_term);
  const festival = calendar.data.items.find((d) => d.festivals.length > 0);
  if (!term || !festival) throw Error("the sample has no solar term or festival");
  for (const { id } of [term, festival]) {
    const today = Date.parse(`${id}T04:00:00Z`);
    const html = render(
      { type: "calendar", size: "xlarge", bindings: ofSources({ data: "calendar" }) },
      today,
    );
    const day = calendar.data.items.find((d) => d.id === id);
    for (const word of [day?.solar_term, ...(day?.festivals ?? [])])
      if (word) expect(html).toContain(word);
    for (const word of chinese) expect(html).not.toContain(marked[word]);
  }
});
