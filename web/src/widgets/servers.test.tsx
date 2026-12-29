import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { BindingIssue, BindingResult } from "../binding/resolve";
import type { Freshness } from "../data/freshness";
import { catalogFor } from "../i18n/catalog";
import type { BinaryState } from "../kinds/binary";
import type { Measurement } from "../kinds/sensor";
import { healthOf, type Judged, machinesOf, verdictOf } from "./machines";
import { HealthBand, ServerList, servers } from "./servers";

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

// shown is the table as plain text, by machine: its name, its share of each column
// with how much of its bar is cut off, and what stands under them; or its details, by name.
function shown(items: Measurement[], states: BinaryState[] = [], open: string | null = null) {
  const machines = machinesOf({ groups, items }, { groups, items: states });
  return renderToStaticMarkup(
    <ServerList machines={machines} options={options} open={open} onOpen={() => {}} text={text} />,
  )
    .split(/<thead|<tbody|<tr class="server-details"/)
    .slice(1)
    .map((row) =>
      [
        ...row.matchAll(
          /<p(?: [^>]*)?>(.*?)<\/p>|<(?:th scope="col"|dt|dd[^>]*)>(.*?)<\/(?:th|dt|dd)>|inset\(0 ([^ ]*)|<td><\/td>|<div><\/div>/g,
        ),
      ].map(
        ([, p, word, left]) =>
          left ?? word ?? (p ?? "").replace(/<\/span><span>/g, ", ").replace(/<[^>]+>/g, ""),
      ),
    );
}

const running = [
  reading("host-a", "Attic", "cpu", "%", 7.46),
  reading("host-b", "Case", "temperature", "°C", 51.25),
  reading("host-b", "host-b", "memory", "%", 140),
  reading("host-a", "Attic", "uptime", "d", 9),
  reading("host-a", "Fan 1", "fan", "%", 18),
];

it("puts what the options name into columns, facts in a line, each always in the same place, and nothing else", () => {
  expect(shown(running)).toEqual([
    ["CPU", "Memory"],
    ["host-b", "", "140%", "0%", "Case 51.3°", ""],
    ["Attic", "7%", "92.54%", "", "Fan 1 18%"],
  ]);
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

// told is what the band above the machines say.
const told = (
  items: Measurement[],
  states: BinaryState[],
  limits: Judged["limits"] = {},
  sure = true,
) => {
  const machines = machinesOf({ groups, items }, { groups, items: states });
  const verdict = verdictOf(machines, { ...options, limits }, sure);
  return renderToStaticMarkup(verdict ? <HealthBand verdict={verdict} text={text} /> : null)
    .split(/<p(?=[ >])/)
    .slice(1)
    .map((line) => `<p${line}`.replace(/<[^>]+>/g, ""));
};

it("says what is wrong and with which machine, or that all is well", () => {
  const states = [
    state("host-a", "Fan 2", "problem", true),
    state("host-a", "Clock", "problem", false),
    state("host-b", "Door", "door", true),
  ];
  expect(told(running, states)).toEqual(["Fan 2: trouble Attic"]);
  expect(told(running, states, limits)).toEqual(["Memory 140% host-b", "Fan 2: trouble Attic"]);
  expect(told(running, states.slice(1))).toEqual(["All is well", "Online: 2 · Checks passed: 1"]);
  // What nobody knows is said, and what still can be told, but no good news.
  const unknown = state("host-a", "Supply 1", "problem", null);
  expect(told(running, [...states.slice(1), unknown])).toEqual([
    "Not all is known",
    "Supply 1: not known Attic",
  ]);
  expect(told(running, [...states, unknown])).toEqual([
    "Fan 2: trouble Attic",
    "Supply 1: not known Attic",
  ]);
  expect(told([], [])).toEqual([]);
  expect(told(running, states.slice(1), {}, false)).toEqual(["Not all is known"]);
  expect(told(running, states, {}, false)).toEqual(["Fan 2: trouble Attic"]);
  // The facts stay.
  expect(shown(running, states)[2]).toContain("Fan 1 18%");
});

it("tells a system that is down from a machine without power", () => {
  const silent = [
    reading("host-a", "Attic", "cpu", "%", null),
    reading("host-a", "Attic", "memory", "%", null),
    reading("host-a", "Inlet", "temperature", "°C", 24),
  ];
  const power = (on: boolean) => [state("host-a", "Power", "power", on)];
  expect(told(silent, [])).toEqual(["offline Attic"]);
  expect(told(silent, power(true))).toEqual(["no answer, has power Attic"]);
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
  expect(told(running, [leak])).toEqual(["Leak: trouble Leak"]);
  expect(machinesOf({ groups, items: alone }, { groups, items: [leak] })).toHaveLength(3);
});

it("marks a machine as the band does when a share is as good as full", () => {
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

it("puts a tag before the name and a note under it, of the machine they are given to and of no other", () => {
  const html = renderToStaticMarkup(
    <ServerList
      machines={machinesOf({ groups, items: running })}
      options={{ ...options, tags: { "host-a": "AU" }, notes: { "host-a": "Cloud" } }}
      open={null}
      onOpen={() => {}}
      text={catalogFor("en", { en: { Cloud: "Example Cloud" } })}
    />,
  );
  expect(html.match(/server-tag/g)).toHaveLength(1);
  expect(html.match(/server-note/g)).toHaveLength(1);
  expect(html).toContain(
    '<span class="server-tag">AU</span><div class="server-title"><p class="sensor-name">Attic</p><p class="server-note">Example Cloud</p></div>',
  );
});

it("draws a fact by its unit: a temperature in a frame, a share as a pie", () => {
  const facts = (value: number | null) =>
    renderToStaticMarkup(
      <ServerList
        machines={machinesOf({
          groups,
          items: [
            reading("host-a", "Attic", "cpu", "%", 7),
            reading("host-a", "Case", "temperature", "°C", 45),
            reading("host-a", "Fan 1", "fan", "%", value),
          ],
        })}
        options={options}
        open={null}
        onOpen={() => {}}
        text={text}
      />,
    );
  expect(facts(25)).toContain('<span class="server-frame">45°</span>');
  const [, part, whole] = facts(25).match(/stroke-dasharray="([\d.]+) ([\d.]+)"/) ?? [];
  expect(Number(part) / Number(whole)).toBeCloseTo(0.25);
  expect(facts(null)).not.toContain("server-pie");
});

it("leaves facts beyond the number of columns to the details", () => {
  const html = renderToStaticMarkup(
    <ServerList
      machines={machinesOf({ groups, items: running })}
      options={{ ...options, columns: ["cpu"] }}
      open="host-a"
      onOpen={() => {}}
      text={text}
    />,
  );
  expect(html).toContain("<dt>Fan 1</dt><dd>18%</dd>");
});

it("draws a bar for a share only, and no limit marks anything else", () => {
  const items = [
    reading("host-a", "Attic", "cpu", "%", 10),
    reading("host-a", "Attic", "uptime", "d", 95),
  ];
  const html = renderToStaticMarkup(
    <ServerList
      machines={machinesOf({ groups, items })}
      options={{
        columns: ["cpu", "uptime"],
        facts: [],
        limits: { uptime: { high: 80, full: 90 } },
        tags: {},
        notes: {},
      }}
      open={null}
      onOpen={() => {}}
      text={text}
    />,
  );
  expect(html.match(/inset/g)).toHaveLength(1);
  expect(html).toContain('<p class="server-share">95<small>d</small></p>');
});

it("marks a share only from the limits it is given", () => {
  const items = [70, 80, 90].map((v, i) => reading(null, `host-${i}`, "cpu", "%", v));
  const marks = (limits: Judged["limits"]) =>
    renderToStaticMarkup(
      <ServerList
        machines={machinesOf({ groups, items })}
        options={{ ...options, limits }}
        open={null}
        onOpen={() => {}}
        text={text}
      />,
    ).match(/server-share[^"]*/g);
  expect(marks({ memory: { high: 1, full: 2 } })).toEqual([
    "server-share",
    "server-share",
    "server-share",
  ]);
  expect(marks({ cpu: { high: 80, full: 90 } })).toEqual([
    "server-share",
    "server-share high",
    "server-share full",
  ]);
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
  const band = renderToStaticMarkup(<HealthBand verdict={verdict} text={named} />);
  const list = renderToStaticMarkup(
    <ServerList machines={machines} options={own} open="host-a" onOpen={() => {}} text={named} />,
  );
  for (const word of ["Loft", "Array", "Time"]) expect(band).toContain(word);
  for (const word of Object.values(words)) expect(list).toContain(word);
  for (const word of Object.keys(words)) expect(band + list).not.toContain(word);
});
