import { Fragment, useContext, useEffect, useState } from "react";
import { type Catalog, fill } from "../i18n/catalog";
import type { BinaryState, HomedashBinary } from "../kinds/binary";
import type { HomedashSensor, Measurement } from "../kinds/sensor";
import { InputStatus } from "./InputStatus";
import { SensorName, shortUnit } from "./reading";
import { ListReset, ScrollList } from "./ScrollList";
import { isTrouble } from "./StateIcon";
import { sections, sensorsOf } from "./sensors";
import { defineWidget, kindData, type Parsed, type WidgetProps } from "./types";

// Both are quantities of homedash.sensor. columns are shares of a whole in percent, facts
// what stands under a machine's name while all is well. Whatever neither names is still
// among the machine's details, so that a new reading never changes the card by itself.
interface ServersOptions {
  columns: readonly string[];
  facts: readonly string[];
  limits?: Limits; // without them no share is marked
}

// Limits are the shares, in percent, from which one is high and from which it is as good
// as full.
interface Limits {
  high: number;
  full: number;
}

// Machine is a group with all that is known of it, whoever tells it: its system, or the
// controller that runs beside it.
interface Machine {
  id: string;
  name: string;
  readings: Measurement[];
  states: BinaryState[];
}

export function machinesOf(data: HomedashSensor, states?: HomedashBinary): Machine[] {
  return sections(data, states).flatMap(({ id, name, items, states }) => {
    if (name !== null) return [{ id, name, readings: items, states }];
    return sensorsOf(items).map((readings) => ({
      id: readings[0]?.id ?? "",
      name: readings[0]?.name ?? "",
      readings,
      states: [],
    }));
  });
}

type Health = "up" | "trouble" | "down" | "off";

// healthOf goes by the shares, which only a running system tells: a controller goes on
// telling its own when the system is down.
export function healthOf({ readings, states }: Machine, columns: readonly string[]): Health {
  if (states.some((s) => s.what === "power" && s.on === false)) return "off";
  const shares = readings.filter((m) => columns.includes(m.quantity));
  const told = shares.length > 0 ? shares : readings;
  if (told.length > 0 && told.every((m) => m.value === null)) return "down";
  return states.some((s) => s.on && isTrouble(s.what)) ? "trouble" : "up";
}

// labelOf names what is measured. A quantity the catalog does not know keeps its own word.
const labelOf = (quantity: string, { server: { quantities } }: Catalog) =>
  (Object.hasOwn(quantities, quantity) && quantities[quantity]) || quantity;

function written(m: Measurement, text: Catalog): string {
  if (m.value === null) return "–";
  const format = new Intl.NumberFormat(text.locale, { maximumFractionDigits: 1 });
  return format.format(m.value) + shortUnit(m.unit);
}

const factsOf = ({ readings }: Machine, facts: readonly string[]): Measurement[] =>
  facts.flatMap((q) => readings.find((m) => m.quantity === q) ?? []);

// summaryOf is the line under a machine's name: what is wrong, or else its facts.
function summaryOf(machine: Machine, health: Health, facts: readonly string[], text: Catalog) {
  const { states } = machine;
  if (health === "off") return [text.server.off];
  if (health === "down") {
    const powered = states.some((s) => s.what === "power" && s.on);
    return [powered ? text.server.silent : text.sensor.offline];
  }
  if (health === "trouble") {
    const troubles = states.filter((s) => s.on && isTrouble(s.what));
    return troubles.map(({ name }) => fill(text.server.trouble, { name }));
  }
  // A temperature is known by its unit.
  return factsOf(machine, facts).map((m) =>
    m.quantity === "temperature"
      ? written(m, text)
      : `${labelOf(m.quantity, text)} ${written(m, text)}`,
  );
}

// Share is a part of a whole, such as memory in use: its number over a bar that fills
// with it. A glance needs no decimals.
function Share({
  m,
  limits,
  text,
}: {
  m: Measurement | undefined;
  limits: Limits | undefined;
  text: Catalog;
}) {
  if (!m) return <td />;
  const whole = new Intl.NumberFormat(text.locale, { maximumFractionDigits: 0 });
  const left = 100 - Math.min(Math.max(m.value ?? 0, 0), 100);
  const v = m.value ?? 0;
  const mark = !limits || v < limits.high ? "" : v < limits.full ? " high" : " full";
  return (
    <td>
      <p className={`server-share${mark}`}>
        {m.value === null ? "–" : whole.format(m.value)}
        {m.value !== null && <small>%</small>}
      </p>
      <div className="server-bar">
        <div style={{ clipPath: `inset(0 ${left}% 0 0 round 2px)` }} />
      </div>
    </td>
  );
}

function stateWord({ what, on }: BinaryState, text: Catalog): string {
  if (on === null) return "–";
  if (isTrouble(what)) return on ? text.server.fault : text.server.fine;
  return on ? text.state.on : text.state.off;
}

// Details is what the row does not say. A reading of the machine itself goes by what it
// measures, one of a part by the part's name.
function Details({
  machine,
  rest,
  span,
  text,
}: {
  machine: Machine;
  rest: Measurement[];
  span: number;
  text: Catalog;
}) {
  return (
    <tr className="server-details">
      <td colSpan={span}>
        <dl>
          {rest.map((m) => (
            <div key={m.id} className="server-detail">
              <dt>{m.name === machine.name ? labelOf(m.quantity, text) : m.name}</dt>
              <dd>{written(m, text)}</dd>
            </div>
          ))}
          {machine.states.map((s) => (
            <div key={s.id} className="server-detail">
              <dt>{s.name}</dt>
              <dd className={s.on && isTrouble(s.what) ? "fault" : undefined}>
                {stateWord(s, text)}
              </dd>
            </div>
          ))}
        </dl>
      </td>
    </tr>
  );
}

interface ListProps {
  machines: Machine[];
  options: ServersOptions;
  open: string | null; // the machine whose details show
  onOpen: (id: string | null) => void;
  text: Catalog;
}

// Server is one machine: how it is, its name, and its share of each column.
function Server({ machine, options, open, onOpen, text }: ListProps & { machine: Machine }) {
  const { id, name, readings, states } = machine;
  const health = healthOf(machine, options.columns);
  const shares = options.columns.map((q) => readings.find((m) => m.quantity === q));
  const told = health === "up" ? factsOf(machine, options.facts) : [];
  const rest = readings.filter((m) => !shares.includes(m) && !told.includes(m));
  const more = rest.length + states.length > 0;
  const shown = more && open === id;
  return (
    <Fragment>
      {/* The button in it takes the keyboard. */}
      <tr
        className={`server ${health}${more ? " more" : ""}`}
        onClick={more ? () => onOpen(shown ? null : id) : undefined}
      >
        <th scope="row">
          <span className="server-state" />
          <div className="server-name">
            <SensorName room={null} name={name} />
            {more && (
              <button
                type="button"
                className="server-more"
                aria-expanded={shown}
                aria-label={fill(text.server.details, { name })}
              >
                <svg viewBox="0 0 14 14" aria-hidden="true">
                  <path d="M5.5 4l3 3-3 3" />
                </svg>
              </button>
            )}
          </div>
          <p className="sensor-rest">
            {summaryOf(machine, health, options.facts, text).map((part) => (
              <span key={part}>{part}</span>
            ))}
          </p>
        </th>
        {shares.map((m, i) => (
          <Share key={options.columns[i]} m={m} limits={options.limits} text={text} />
        ))}
      </tr>
      {shown && <Details machine={machine} rest={rest} span={shares.length + 1} text={text} />}
    </Fragment>
  );
}

// ServerList is a line for each machine, in the order of their groups.
export function ServerList(props: ListProps) {
  return (
    <table>
      <thead>
        <tr>
          <th />
          {props.options.columns.map((q) => (
            <th key={q} scope="col">
              {labelOf(q, props.text)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {props.machines.map((machine) => (
          <Server key={machine.id} machine={machine} {...props} />
        ))}
      </tbody>
    </table>
  );
}

function Servers({ inputs, options, text }: WidgetProps<ServersOptions>) {
  const [open, setOpen] = useState<string | null>(null);
  const reset = useContext(ListReset);
  // An idle return closes it. reset is the trigger.
  useEffect(() => setOpen(null), [reset]);
  const input = inputs.data;
  if (!input) return null;
  const data = kindData(input, "homedash.sensor");
  const states = inputs.states && kindData(inputs.states, "homedash.binary");
  return (
    <div className="sensors">
      <ScrollList text={text} className="server-list">
        {data && (
          <ServerList
            machines={machinesOf(data, states)}
            options={options}
            open={open}
            onOpen={setOpen}
            text={text}
          />
        )}
      </ScrollList>
      <InputStatus input={input} text={text} />
      {inputs.states && <InputStatus input={inputs.states} text={text} />}
    </div>
  );
}

function parseOptions(
  { columns = [], facts = [], limits }: Readonly<Record<string, unknown>>,
  text: Catalog,
): Parsed<ServersOptions> {
  const isList = (v: unknown): v is string[] =>
    Array.isArray(v) && v.every((q) => typeof q === "string");
  if (!isList(columns)) {
    return { ok: false, error: fill(text.option.strings, { name: "columns" }) };
  }
  if (!isList(facts)) {
    return { ok: false, error: fill(text.option.strings, { name: "facts" }) };
  }
  const { high, full } = (limits ?? { high: 0, full: 0 }) as Partial<Limits>;
  if (typeof high !== "number" || typeof full !== "number" || high > full) {
    return { ok: false, error: fill(text.option.wrong, { name: "limits" }) };
  }
  return {
    ok: true,
    value: {
      columns: [...new Set(columns)],
      facts: [...new Set(facts)],
      ...(limits !== undefined && { limits: { high, full } }),
    },
  };
}

export const servers = defineWidget({
  type: "servers",
  sizes: ["medium", "large", "xlarge"],
  inputs: { data: "homedash.sensor", states: "homedash.binary" },
  optional: ["states"],
  parseOptions,
  Component: Servers,
});
