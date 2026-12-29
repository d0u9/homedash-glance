import { type ReactNode, useContext, useEffect, useState } from "react";
import { type Catalog, fill, lookup, nameOf } from "../i18n/catalog";
import type { Measurement } from "../kinds/sensor";
import { InputStatus } from "./InputStatus";
import {
  healthOf,
  isShare,
  type Judged,
  type Limits,
  type Machine,
  machinesOf,
  markOf,
  type Problem,
  type Verdict,
  verdictOf,
} from "./machines";
import { readingFormat, SensorName, shortUnit, temperatureOf } from "./reading";
import { ListReset, ScrollList } from "./ScrollList";
import { isFaulty, stateWord } from "./StateIcon";
import { defineWidget, kindData, type Parsed, type WidgetProps } from "./types";

// Words are what the deployment says of machines, by their ids.
type Words = Readonly<Record<string, string>>;

// columns are the quantities of homedash.sensor that have a column each. facts are the names
// of a machine's parts, such as a fan: the first reading of each stands in a line of its own
// under them, no more than there are columns. Whatever neither names is still among the machine's details, so
// that a new reading never changes the card by itself. tags gives a machine, by its id, a
// short mark before its name, such as the code of its country, and notes a line under the
// name, such as who hosts it.
interface ServersOptions extends Judged {
  facts: readonly string[];
  tags: Words;
  notes: Words;
}

// labelOf names what is measured. A quantity the catalog does not know goes by the deployment's word or its own.
const labelOf = (quantity: string, text: Catalog) =>
  lookup(text.server.quantities, quantity) ?? nameOf(quantity, text);

function written(m: Measurement, text: Catalog): string {
  if (m.value === null) return "–";
  return readingFormat(text.locale, 0, 1).format(m.value) + shortUnit(m.unit, text);
}

function problemText(p: Problem, text: Catalog): string {
  switch (p.is) {
    case "down":
      return p.powered ? text.server.silent : text.sensor.offline;
    case "full":
      return `${labelOf(p.reading.quantity, text)} ${written(p.reading, text)}`;
    case "trouble":
      return fill(text.server.trouble, { name: nameOf(p.state.name, text) });
    case "unknown":
      return fill(text.server.unclear, { name: nameOf(p.state.name, text) });
  }
}

// Its mark tells a shield from the others without the colour.
const marks: Readonly<Record<Verdict["is"], string>> = {
  well: "M11 18l3.6 3.6L21.2 14.5",
  wrong: "M16 12v7.5M16 23.5v.2",
  unknown: "M13 14.2a3 3 0 1 1 4.6 2.5c-1 .65-1.600 1.2-1.6 2.6M16 23.5v.2",
};

function Shield({ is }: { is: Verdict["is"] }) {
  return (
    <svg className="server-shield" viewBox="0 0 32 36" aria-hidden="true">
      <path
        className="guard"
        d="M16 1.5l14 5v10.5c0 8.5-5.8 14.6-14 17.5-8.2-2.9-14-9-14-17.5V6.5z"
      />
      <path
        className="body"
        d="M16 5l10.5 3.8v8.2c0 6.6-4.3 11.3-10.5 13.7-6.2-2.4-10.5-7.1-10.5-13.7V8.8z"
      />
      <path className="mark" pathLength="1" d={marks[is]} />
    </svg>
  );
}

// HealthBand says before all else what is wrong and with which machine, that nothing is, or
// that nobody can tell.
export function HealthBand({ verdict, text }: { verdict: Verdict; text: Catalog }) {
  const { is, problems, running, passed } = verdict;
  const proof = [
    fill(text.server.online, { n: String(running) }),
    ...(passed > 0 ? [fill(text.server.passed, { n: String(passed) })] : []),
  ];
  return (
    <div className={`server-health ${is}`}>
      <Shield key={is} is={is} />
      <div className="server-verdict">
        {is !== "wrong" && <p>{is === "well" ? text.server.well : text.server.unknown}</p>}
        {is === "well" && <p className="server-proof">{proof.join(" · ")}</p>}
        {problems.map((p) => (
          <p
            key={`${p.machine.id} ${p.is} ${"state" in p ? p.state.id : "reading" in p ? p.reading.id : ""}`}
            className={p.is === "unknown" ? "server-proof" : undefined}
          >
            {problemText(p, text)} <span className="muted">{nameOf(p.machine.name, text)}</span>
          </p>
        ))}
      </div>
    </div>
  );
}

// partOf is a share as it can be drawn: no less than nothing and no more than all.
const partOf = (m: Measurement) => Math.min(Math.max(m.value ?? 0, 0), 100);

// Cell is what a machine has in a column. A part of a whole in percent, such as memory in
// use, stands over a bar that fills with it. A glance needs no decimals.
function Cell({
  m,
  limits,
  text,
  children,
}: {
  m: Measurement | undefined;
  limits: Judged["limits"];
  text: Catalog;
  children: ReactNode;
}) {
  if (!m) return <td>{children}</td>;
  const whole = readingFormat(text.locale, 0);
  const share = isShare(m);
  const mark = markOf(m, limits);
  return (
    <td>
      <p className={`server-share${mark ? ` ${mark}` : ""}`}>
        {m.value === null ? "–" : whole.format(m.value)}
        {m.value !== null && <small>{shortUnit(m.unit, text)}</small>}
      </p>
      <div className={`server-bar${share ? "" : " none"}`}>
        {share && (
          <div style={{ clipPath: `inset(0 ${100 - partOf(m)}% 0 0 round var(--r-bar))` }} />
        )}
      </div>
      {children}
    </td>
  );
}

// Pie is a part of a whole in the size of a letter: a ring, and in it a piece as large as
// the part. A circle's line as wide as its radius fills it.
function Pie({ m }: { m: Measurement }) {
  const whole = 2 * Math.PI * 2;
  const part = (partOf(m) / 100) * whole;
  return (
    <svg className="server-pie" viewBox="0 0 14 14" aria-hidden="true">
      <circle cx="7" cy="7" r="6.5" />
      <circle cx="7" cy="7" r="2" strokeDasharray={`${part} ${whole}`} />
    </svg>
  );
}

// Fact is a part's reading in the line under the columns. Its unit says how it is drawn: a temperature in a
// frame, and a part of a whole as a pie.
function Fact({ m, text }: { m: Measurement; text: Catalog }) {
  return (
    <p>
      <span className="muted">{nameOf(m.name, text)}</span>{" "}
      {isShare(m) && m.value !== null && <Pie m={m} />}
      <span className={temperatureOf(m) !== null ? "server-frame" : undefined}>
        {written(m, text)}
      </span>
    </p>
  );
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
              <dt>{m.name === machine.name ? labelOf(m.quantity, text) : nameOf(m.name, text)}</dt>
              <dd>{written(m, text)}</dd>
            </div>
          ))}
          {machine.states.map((s) => (
            <div key={s.id} className="server-detail">
              <dt>{nameOf(s.name, text)}</dt>
              <dd className={isFaulty(s) ? "fault" : undefined}>{stateWord(s, text)}</dd>
            </div>
          ))}
        </dl>
      </td>
    </tr>
  );
}

// Opener takes the keyboard. Its press reaches the line it is in, which opens by itself.
function Opener({ name, shown, text }: { name: string; shown: boolean; text: Catalog }) {
  return (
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
  );
}

interface ListProps {
  machines: Machine[];
  options: ServersOptions;
  open: string | null; // the machine whose details show
  onOpen: (id: string | null) => void;
  text: Catalog;
}

const wordOf = (words: Words, id: string) => (Object.hasOwn(words, id) ? words[id] : undefined);

// Server is one machine: how it is, its name, and what it has in each column.
function Server({ machine, options, open, onOpen, text }: ListProps & { machine: Machine }) {
  const { id, name, readings, states } = machine;
  const health = healthOf(machine, options);
  const shares = options.columns.map((q) => readings.find((m) => m.quantity === q));
  const facts = options.facts
    .slice(0, options.columns.length)
    .map((part) =>
      health === "up" || health === "trouble" ? readings.find((m) => m.name === part) : undefined,
    );
  const rest = readings.filter((m) => !shares.includes(m) && !facts.includes(m));
  const more = rest.length + states.length > 0;
  const shown = more && open === id;
  const tag = wordOf(options.tags, id);
  const note = wordOf(options.notes, id);
  // At the end of the line, where it takes no room from the name.
  const opener = more && <Opener name={nameOf(name, text)} shown={shown} text={text} />;
  const onClick = more ? () => onOpen(shown ? null : id) : undefined;
  return (
    <tbody className={`server ${health}${more ? " more" : ""}`}>
      <tr onClick={onClick}>
        <th scope="row">
          <span className="server-state" />
          <div className="server-name">
            {tag && <span className="server-tag">{tag}</span>}
            <div className="server-title">
              <SensorName room={null} name={name} text={text} />
              {note && <p className="server-note">{nameOf(note, text)}</p>}
            </div>
            {shares.length === 0 && opener}
          </div>
        </th>
        {shares.map((m, i) => (
          <Cell key={options.columns[i]} m={m} limits={options.limits} text={text}>
            {i === shares.length - 1 && opener}
          </Cell>
        ))}
      </tr>
      {facts.some(Boolean) && (
        <tr className="server-facts" onClick={onClick}>
          <td colSpan={shares.length + 1}>
            <div className="server-line">
              {facts.map((m, i) => (
                <div key={options.facts[i]}>{m && <Fact m={m} text={text} />}</div>
              ))}
            </div>
          </td>
        </tr>
      )}
      {health === "off" && (
        <tr className="server-off" onClick={onClick}>
          <td colSpan={shares.length + 1}>
            <p className="sensor-rest">{text.server.off}</p>
          </td>
        </tr>
      )}
      {shown && <Details machine={machine} rest={rest} span={shares.length + 1} text={text} />}
    </tbody>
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
      {props.machines.map((machine) => (
        <Server key={machine.id} machine={machine} {...props} />
      ))}
    </table>
  );
}

function Servers({ inputs, options, text }: WidgetProps<ServersOptions>) {
  const [open, setOpen] = useState<string | null>(null);
  const reset = useContext(ListReset);
  // An idle return closes it. reset is the trigger.
  useEffect(() => {
    setOpen(null);
  }, [reset]);
  const input = inputs.data;
  if (!input) return null;
  const data = kindData(input, "homedash.sensor");
  const states = inputs.states && kindData(inputs.states, "homedash.binary");
  // Without readings the troubles are still told.
  const machines = machinesOf(data ?? { groups: [], items: [] }, states);
  const sure = [input, inputs.states ?? input].every(
    ({ hasValue, freshness, issue }) => hasValue && freshness !== "stale" && !issue,
  );
  const verdict = verdictOf(machines, options, sure);
  return (
    <div className="sensors">
      <ScrollList text={text} className="server-list">
        {verdict && <HealthBand verdict={verdict} text={text} />}
        {data && (
          <ServerList
            machines={machines}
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

// isLimits tells whether v gives quantities the shares from which each is high and full.
function isLimits(v: unknown): v is Judged["limits"] {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  return Object.values(v).every(
    (l: Partial<Limits> | null) =>
      typeof l?.high === "number" && typeof l.full === "number" && l.high <= l.full,
  );
}

// isWords tells whether v gives machines a word each.
const isWords = (v: unknown): v is Words =>
  typeof v === "object" &&
  v !== null &&
  !Array.isArray(v) &&
  Object.values(v).every((word) => typeof word === "string");

function parseOptions(
  {
    columns = [],
    facts = [],
    limits = {},
    tags = {},
    notes = {},
  }: Readonly<Record<string, unknown>>,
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
  if (!isLimits(limits)) {
    return { ok: false, error: fill(text.option.wrong, { name: "limits" }) };
  }
  if (!isWords(tags)) {
    return { ok: false, error: fill(text.option.wrong, { name: "tags" }) };
  }
  if (!isWords(notes)) {
    return { ok: false, error: fill(text.option.wrong, { name: "notes" }) };
  }
  return {
    ok: true,
    value: { columns: [...new Set(columns)], facts: [...new Set(facts)], limits, tags, notes },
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
