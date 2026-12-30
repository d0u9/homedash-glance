import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { BindingIssue, BindingResult } from "../binding/resolve";
import type { DetailState } from "../data/details";
import type { Freshness } from "../data/freshness";
import type { SampleDTO } from "../data/protocol";
import { catalogFor } from "../i18n/catalog";
import type { BinaryState } from "../kinds/binary";
import type { Measurement } from "../kinds/sensor";
import { healthOf, type Judged, type Machine, machinesOf, verdictOf } from "./machines";
import type { PastRead } from "./past";
import { scaled } from "./reading";
import { HealthLine, ServerList, servers } from "./servers";

const text = catalogFor("en");
const options = {
  columns: ["cpu", "memory"],
  facts: ["Case", "Fan 1"],
  limits: {},
  tags: {},
  notes: {},
};
const limits = { memory: { high: 80, full: 90 } };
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

// list is the table as HTML, of machines without a past unless one is given. The first column
// is picked unless another one is.
type List = Partial<ComponentProps<typeof ServerList>> & { machines: Machine[] };
const list = ({ machines, ...rest }: List) =>
  renderToStaticMarkup(
    <ServerList
      machines={machines}
      options={options}
      problems={verdictOf(machines, rest.options ?? options, true)?.problems ?? []}
      past={undefined}
      picked={(rest.options ?? options).columns[0]}
      onPick={() => {}}
      open={null}
      onOpen={() => {}}
      text={text}
      {...rest}
    />,
  );

// shown is the table as plain text, by machine: its name, what is under it, how much of the
// bar of the picked column is cut off, its share of each column, and its facts; or its
// details, by name.
const shown = (items: Measurement[], states: BinaryState[] = [], open: string | null = null) =>
  list({ machines: machinesOf({ groups, items }, { groups, items: states }), open })
    .split(/<thead|<tbody|<tr class="server-details"/)
    .slice(1)
    .map((row) =>
      [
        ...row.matchAll(
          /<p(?: [^>]*)?>(.*?)<\/p>|<(?:th scope="col"|dt|dd[^>]*|span class="server-frame"|td class="server-share[^"]*")>(.*?)<\/(?:th|dt|dd|span|td)>|inset\(0 ([^ ]*)|<td><\/td>|<div><\/div>/g,
        ),
      ].map(([, p, word, left]) => left ?? (word ?? p ?? "").replace(/<[^>]+>/g, "")),
    );

const running = [
  reading("host-a", "Attic", "cpu", "%", 7.46),
  reading("host-b", "Case", "temperature", "°C", 51.25),
  reading("host-b", "host-b", "memory", "%", 140),
  reading("host-a", "Attic", "uptime", "d", 9),
  reading("host-a", "Fan 1", "fan", "%", 18),
];

it("puts what the options name into columns, facts in a line, each always in the same place, and nothing else", () => {
  expect(shown(running)).toEqual([
    ["CPU", "RAM"],
    // One fact alone stands under the name.
    ["host-b", "51.3°", "", "", "140%"],
    ["Attic", "92.54%", "7%", "", "", "Fan 1 18%"],
  ]);
  const both = [...running, reading("host-b", "Fan 1", "fan", "%", 30)];
  expect(shown(both)[1]).toEqual(["host-b", "", "", "140%", "Case 51.3°", "Fan 1 30%"]);
});

it("says under a machine's name what is wrong with it, first of all", () => {
  const states = [
    state("host-b", "Raid", "problem", true),
    state("host-b", "Clock", "problem", null),
    state("host-a", "Clock", "problem", null),
  ];
  const [, first, , ...more] = shown(running, states, "host-b");
  expect(first?.slice(0, 2)).toEqual(["host-b", "Raid: trouble +1"]);
  // What it took the place of is among the details.
  expect(shown(running, states, "host-b")[2]).toEqual([
    "Case",
    "51.3°",
    "Raid",
    "trouble",
    "Clock",
    "not known",
  ]);
  expect(more[0]?.slice(0, 2)).toEqual(["Attic", "Clock: not known"]);
  // A line of facts stays.
  const both = [...running, reading("host-b", "Fan 1", "fan", "%", 30)];
  expect(shown(both, states)[1]?.slice(-2)).toEqual(["Case 51.3°", "Fan 1 30%"]);
});

it("keeps every other reading and state in the details", () => {
  const states = [
    state("host-a", "Supply 1", "problem", false),
    state("host-a", "Supply 2", "problem", null),
    state("host-a", "Power", "power", true),
  ];
  expect(shown(running, states, "host-a")[3]).toEqual([
    "Uptime",
    "9d",
    "Supply 1",
    "OK",
    "Supply 2",
    "not known",
    "Power",
    "on",
  ]);
});

// told is what the title's line says of all machines, then what each says of itself.
const told = (
  items: Measurement[],
  states: BinaryState[],
  limits: Judged["limits"] = {},
  sure = true,
) => {
  const machines = machinesOf({ groups, items }, { groups, items: states });
  const verdict = verdictOf(machines, { ...options, limits }, sure);
  const line = renderToStaticMarkup(verdict ? <HealthLine verdict={verdict} text={text} /> : null);
  const reasons = list({
    machines,
    options: { ...options, limits },
    problems: verdict?.problems ?? [],
  }).match(/<p class="sensor-name">[^<]*<\/p><\/div><p class="server-reason.*?<\/p>/g);
  return [line, ...(reasons ?? [])]
    .map((html) => html.replace(/<\/p><\/div><p/g, "</p>: <p").replace(/<[^>]+>/g, ""))
    .filter(Boolean);
};

it("says what is wrong and with which machine, or that all is well", () => {
  const states = [
    state("host-a", "Fan 2", "problem", true),
    state("host-a", "Clock", "problem", false),
    state("host-b", "Door", "door", true),
  ];
  expect(told(running, states)).toEqual(["In trouble: 1", "Attic: Fan 2: trouble"]);
  expect(told(running, states, limits)).toEqual([
    "In trouble: 2",
    "host-b: RAM 140%",
    "Attic: Fan 2: trouble",
  ]);
  expect(told(running, states.slice(1))).toEqual(["All is well 2 online · 1 checks"]);
  // What nobody knows is said, and what still can be told, but no good news.
  const unknown = state("host-a", "Supply 1", "problem", null);
  expect(told(running, [...states.slice(1), unknown])).toEqual([
    "Not all is known",
    "Attic: Supply 1: not known",
  ]);
  expect(told(running, [...states, unknown])).toEqual([
    "In trouble: 1",
    "Attic: Fan 2: trouble +1",
  ]);
  expect(told([], [])).toEqual([]);
  expect(told(running, states.slice(1), {}, false)).toEqual(["Not all is known"]);
  expect(told(running, states, {}, false)).toEqual(["In trouble: 1", "Attic: Fan 2: trouble"]);
});

it("tells a system that is down from a machine without power", () => {
  const silent = [
    reading("host-a", "Attic", "cpu", "%", null),
    reading("host-a", "Attic", "memory", "%", null),
    reading("host-a", "Inlet", "temperature", "°C", 24),
  ];
  const power = (on: boolean) => [state("host-a", "Power", "power", on)];
  expect(told(silent, [])).toEqual(["In trouble: 1", "Attic: offline"]);
  expect(told(silent, power(true))).toEqual(["In trouble: 1", "Attic: no answer, has power"]);
  expect(told(silent, power(false))).toEqual([]);
  expect(shown(silent, power(false))[1]).toContain("switched off");

  const health = (items: Measurement[], states: BinaryState[] = []) =>
    machinesOf({ groups, items }, { groups, items: states }).map((m) => healthOf(m, options));
  expect(health(running)).toEqual(["up", "up"]);
  expect(health(silent)).toEqual(["down"]);
  // One missing share is no outage.
  expect(health([...silent.slice(1), reading("host-a", "Attic", "cpu", "%", 0)])).toEqual(["up"]);
  expect(health(running, [state("host-a", "Door", "door", true)])).toEqual(["up", "up"]);
});

it("takes what has no group for a machine of its own, and loses no trouble", () => {
  const leak = { ...state("host-a", "Leak", "moisture", true), group: null };
  const alone = [...running, reading(null, "Leak", "cpu", "%", 5)];
  expect(told(running, [leak])).toEqual(["In trouble: 1", "Leak: Leak: trouble"]);
  expect(machinesOf({ groups, items: alone }, { groups, items: [leak] })).toHaveLength(3);
});

it("marks a machine as in trouble when a share is as good as full", () => {
  const [machine] = machinesOf({ groups, items: running });
  expect(machine && healthOf(machine, { ...options, limits })).toBe("trouble");
});

const context = {
  now: 0,
  text,
  size: "large" as const,
  detail: () => ({ status: "loading" as const }),
  detailOf: () => undefined,
};

it("says that all is well only from data that is there and new", () => {
  const input = (value: unknown, freshness: Freshness = "fresh", issue?: BindingIssue) => ({
    hasValue: true,
    value,
    freshness,
    ...(issue && { issue }),
  });
  const data = input({ groups, items: running });
  const checks = { groups, items: [state("host-a", "Clock", "problem", false)] };
  const card = (states: BindingResult) => {
    const made = servers.render(options, { data, states }, context);
    return made.ok ? renderToStaticMarkup(made.value) : "";
  };
  expect(card(input(checks))).toContain("All is well");
  const unsure = [
    input(checks, "stale"),
    input(checks, "fresh", "acquisition"),
    { hasValue: false, freshness: "empty" as const },
  ];
  for (const states of unsure) {
    expect(card(states)).not.toContain("All is well");
    expect(card(states)).toContain("Not all is known");
  }
});

it("tells a trouble, and that not all is known, without any reading", () => {
  const missing = { hasValue: false, freshness: "empty" as const };
  const card = (items?: BinaryState[]) => {
    const states = items
      ? { hasValue: true, value: { groups, items }, freshness: "fresh" as const }
      : missing;
    const made = servers.render(options, { data: missing, states }, context);
    return made.ok ? renderToStaticMarkup(made.value) : "";
  };
  expect(card([state("host-a", "Fan 2", "problem", true)])).toContain("Fan 2: trouble");
  expect(card([state("host-a", "Fan 2", "problem", false)])).toContain("Not all is known");
  expect(card()).toContain("Not all is known");
});

it("writes a rate of bytes in the unit in which it is short", () => {
  const written = (value: number, unit = "B/s") => {
    const got = scaled(value, unit);
    return `${got.value.toFixed(got.most)} ${got.unit}`;
  };
  expect([0, 999, 1000, 9940, 9960, 86_400, 999_600, 3.4e6, 2e13].map((v) => written(v))).toEqual([
    "0 B/s",
    "999 B/s",
    "1.0 kB/s",
    "9.9 kB/s",
    "10 kB/s",
    "86 kB/s",
    "1.0 MB/s",
    "3.4 MB/s",
    "20000 GB/s",
  ]);
  expect(written(4000, "W")).toBe("4000 W");
});

it("refuses options that are no lists of words", () => {
  const ok = (raw: Record<string, unknown>) => servers.render(raw, {}, context).ok;
  expect(ok(options)).toBe(true);
  expect(ok({ columns: "cpu" })).toBe(false);
  expect(ok({ facts: [1] })).toBe(false);
  expect(ok({ limits })).toBe(true);
  expect(ok({ limits: { memory: { high: 90, full: 80 } } })).toBe(false);
  expect(ok({ limits: { memory: null } })).toBe(false);
  expect(ok({ limits: { high: 80, full: 90 } })).toBe(false);
  expect(ok({ limits: 80 })).toBe(false);
  expect(ok({ limits: null })).toBe(false);
  expect(ok({ tags: { "host-a": "AU" } })).toBe(true);
  expect(ok({ tags: { "host-a": 1 } })).toBe(false);
  expect(ok({ tags: ["AU"] })).toBe(false);
  expect(ok({ notes: { "host-a": "Example Cloud" } })).toBe(true);
  expect(ok({ notes: { "host-a": null } })).toBe(false);
});

it("puts a tag beside the name and a note under it, of the machine they are given to and of no other", () => {
  const html = list({
    machines: machinesOf({ groups, items: running }),
    options: { ...options, tags: { "host-a": "AU" }, notes: { "host-a": "Cloud" } },
    open: null,
    text: catalogFor("en", { en: { Cloud: "Example Cloud" } }),
  });
  expect(html.match(/server-tag/g)).toHaveLength(1);
  expect(html.match(/server-note/g)).toHaveLength(1);
  expect(html).toContain(
    '<p class="sensor-name">Attic</p><span class="server-tag">AU</span></div><div class="server-under"><p class="server-note">Example Cloud</p></div>',
  );
});

it("keeps a machine's tag when what is wrong takes the place of its note", () => {
  const html = list({
    machines: machinesOf(
      { groups, items: running },
      { groups, items: [state("host-a", "Raid", "problem", true)] },
    ),
    options: { ...options, tags: { "host-a": "AU" }, notes: { "host-a": "Example Cloud" } },
  });
  expect(html).toContain('<span class="server-tag">AU</span></div><p class="server-reason">');
  expect(html).not.toContain("Example Cloud");
});

it("draws every fact that has a value in a frame, and a share with a pie before it", () => {
  const facts = (value: number | null, unit = "%") =>
    list({
      machines: machinesOf({
        groups,
        items: [
          reading("host-a", "Attic", "cpu", "%", 7),
          reading("host-a", "Case", "temperature", "°C", 45),
          reading("host-a", "Fan 1", "fan", unit, value),
        ],
      }),
      options: options,
      open: null,
      text: text,
    });
  expect(facts(25)).toContain('<span class="server-frame">45°</span>');
  const [, part, whole] = facts(25).match(/stroke-dasharray="([\d.]+) ([\d.]+)"/) ?? [];
  expect(Number(part) / Number(whole)).toBeCloseTo(0.25);
  expect(facts(25)).toContain('</svg><span class="server-frame">25%</span>');
  expect(facts(2272, "rpm")).toContain('<span class="server-frame">2,272rpm</span>');
  expect(facts(2272, "rpm")).not.toContain("server-pie");
  expect(facts(null)).toContain("<span>–</span>");
  expect(facts(null)).not.toContain("server-pie");
});

it("leaves facts beyond the number of columns to the details", () => {
  const html = list({
    machines: machinesOf({ groups, items: running }),
    options: { ...options, columns: ["cpu"] },
    open: "host-a",
    text: text,
  });
  expect(html).toContain("<dt>Fan 1</dt><dd>18%</dd>");
});

it("draws a bar for the picked column if it is a share, and no limit marks anything else", () => {
  const items = [
    reading("host-a", "Attic", "cpu", "%", 10),
    reading("host-a", "Attic", "uptime", "d", 95),
  ];
  const of = {
    machines: machinesOf({ groups, items }),
    options: {
      ...options,
      columns: ["cpu", "uptime"],
      limits: { uptime: { high: 80, full: 90 } },
    },
  };
  expect(list(of).match(/inset/g)).toHaveLength(1);
  expect(list(of)).toContain('<td class="server-share">95<small>d</small></td>');
  expect(list({ ...of, picked: "uptime" })).not.toContain("inset");
});

it("marks a share only from the limits it is given", () => {
  const items = [70, 80, 90].map((v, i) => reading(null, `host-${i}`, "cpu", "%", v));
  const marks = (limits: Judged["limits"]) =>
    [
      ...list({
        machines: machinesOf({ groups, items }),
        options: { ...options, columns: ["cpu"], limits },
      }).matchAll(/<td(?: class="([^"]*)")?><div class="server-bar"/g),
    ].map(([, mark]) => mark);
  expect(marks({ memory: { high: 1, full: 2 } })).toEqual([undefined, undefined, undefined]);
  expect(marks({ cpu: { high: 80, full: 90 } })).toEqual([undefined, "high", "full"]);
});

// ago is a past of 24 hours, hour by hour, that ends at 0.
const ago = (unit: string, means: number[]): DetailState => ({
  status: "ok",
  sample: {
    data: {
      unit,
      items: [
        {
          id: "24h",
          from: new Date(-24 * 3_600_000).toISOString(),
          to: new Date(0).toISOString(),
          step_seconds: 3600,
          points: means.map((mean, i) => ({
            at: new Date((i - means.length) * 3_600_000).toISOString(),
            mean,
            low: mean,
            high: mean,
          })),
        },
      ],
    },
    observed_at: new Date(0).toISOString(),
    received_at: new Date(0).toISOString(),
    expires_at: null,
  } as unknown as SampleDTO,
});

it("draws how the picked column was in place of its bar, also one that is no share", () => {
  const items = [
    reading("host-a", "Attic", "cpu", "%", 10),
    reading("host-a", "Attic", "network", "B/s", 1_240_000),
  ];
  const asked = new Set<string>();
  const past: PastRead = {
    read: (id) => {
      asked.add(id);
      return id.endsWith("cpu") ? ago("%", [5, 8, 9]) : ago("B/s", [1e5, 2e6, 1e6]);
    },
    now: 0,
  };
  const of = {
    machines: machinesOf({ groups, items }),
    options: { ...options, columns: ["cpu", "network"] },
  };
  const drawn = list({ ...of, past, picked: "network" });
  // There is the line, and what is under it. No other column's past is asked for.
  expect(drawn.match(/<path/g)).toHaveLength(2 + (drawn.match(/server-more/g)?.length ?? 0));
  expect([...asked]).toEqual(["host-a-Attic-network"]);
  expect(drawn).not.toContain("server-bar");
  // How long it is stands over it.
  expect(drawn).toContain("<th>24 hours</th>");
  expect(list(of)).not.toContain("24 hours");
  expect(drawn).toContain("1.2<small> MB/s</small>");
  expect(list(of)).toContain("server-bar");
  // Without an answer the number still stands.
  expect(
    list({ ...of, past: { read: () => ({ status: "error", error: null }), now: 0 } }),
  ).toContain("10<small>%");
});

it("picks a column by its name, begins with the first, and has its number stand out", () => {
  const items = [
    reading("host-a", "Attic", "cpu", "%", 7),
    reading("host-a", "Attic", "memory", "%", 60),
  ];
  const of = { machines: machinesOf({ groups, items }) };
  const pressed = (html: string) =>
    [...html.matchAll(/aria-pressed="(\w+)"[^>]*>(\w+)</g)].map(([, on, name]) => [name, on]);
  const leads = (html: string) =>
    [...html.matchAll(/class="server-share on">(\d+)/g)].map(([, value]) => value);
  const first = list(of);
  expect(pressed(first)).toEqual([
    ["CPU", "true"],
    ["RAM", "false"],
  ]);
  expect(leads(first)).toEqual(["7"]);
  expect(first).toContain("inset(0 93%");
  const second = list({ ...of, picked: "memory" });
  expect(pressed(second)).toEqual([
    ["CPU", "false"],
    ["RAM", "true"],
  ]);
  expect(leads(second)).toEqual(["60"]);
  expect(second).toContain("inset(0 40%");
});

it("reads the past of its own input, and shows bars where there is none", () => {
  const data = { hasValue: true, value: { groups, items: running }, freshness: "fresh" as const };
  const asked: (string | undefined)[] = [];
  const card = (name?: string) => {
    const detailOf = (contract: string, input?: string) => {
      asked.push(contract, input);
      return name;
    };
    const made = servers.render(options, { data }, { ...context, detailOf });
    return made.ok ? renderToStaticMarkup(made.value) : "";
  };
  expect(card()).toContain("server-bar");
  expect(asked.slice(0, 2)).toEqual(["homedash.past", "data"]);
  expect(card("machines")).not.toContain("server-bar");
});

it("shows machines, parts, checks and what the catalog does not know by the deployment's words", () => {
  const items = [
    reading("host-a", "Attic", "noise", "dB", 30),
    reading("host-a", "Case", "temperature", "°C", 31),
  ];
  const states = [
    state("host-a", "Raid", "problem", true),
    state("host-a", "Clk", "problem", null),
  ];
  const words = { Attic: "Loft", Case: "Housing", noise: "Loudness", Raid: "Array", Clk: "Time" };
  const own = { columns: ["noise"], facts: ["Case"], limits: {}, tags: {}, notes: {} };
  const named = catalogFor("en", { en: words });
  const machines = machinesOf({ groups, items }, { groups, items: states });
  const verdict = verdictOf(machines, own, true);
  if (!verdict) throw Error("no verdict");
  const band = renderToStaticMarkup(<HealthLine verdict={verdict} text={named} />);
  const html = list({ machines, options: own, open: "host-a", text: named });
  for (const word of Object.values(words)) expect(html).toContain(word);
  for (const word of Object.keys(words)) expect(band + html).not.toContain(word);
});
