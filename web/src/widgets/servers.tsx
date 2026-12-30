import { type CSSProperties, useContext, useEffect, useState } from "react";
import { Segmented } from "../components/Segmented";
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
import { type PastRead, Spark, spanName, spanOf } from "./past";
import { readingFormat, SensorName, scaled, shortUnit, temperatureOf } from "./reading";
import { ListReset, ScrollList } from "./ScrollList";
import { isFaulty, stateWord } from "./StateIcon";
import { defineWidget, kindData, type Parsed, type WidgetProps } from "./types";

// Words are what the deployment says of machines, by their ids.
type Words = Readonly<Record<string, string>>;

// columns are the quantities of homedash.sensor that have a column each. facts are the names
// of a machine's parts, such as a fan: the first reading of each stands in a line of its own
// under them, no more than there are columns. A temperature that is a machine's only one is beside
// the note, where it takes no line. Whatever neither names is still among the machine's
// details, so that a new reading never changes the card by itself. tags gives a machine, by
// its id, a short mark beside its name, such as the code of its country, and notes a line
// under the name, such as who hosts it.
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
  const { value, unit, most } = scaled(m.value, m.unit);
  const space = unit === m.unit ? "" : " ";
  return (
    readingFormat(text.locale, 0, Math.max(most, 1)).format(value) + space + shortUnit(unit, text)
  );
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

// HealthLine says beside the card's title that nothing is wrong and of how much that is said,
// how many machines something is wrong with, or that nobody can tell. What it is stands at
// the machine.
export function HealthLine({ verdict, text }: { verdict: Verdict; text: Catalog }) {
  const { is, problems, running, passed } = verdict;
  if (is === "wrong") {
    const machines = new Set(problems.filter((p) => p.is !== "unknown").map((p) => p.machine.id));
    return <p className="wrong">{fill(text.server.troubled, { n: String(machines.size) })}</p>;
  }
  if (is === "unknown") return <p className="unknown">{text.server.unknown}</p>;
  const proof = [
    fill(text.server.online, { n: String(running) }),
    ...(passed > 0 ? [fill(text.server.passed, { n: String(passed) })] : []),
  ];
  return (
    <p className="well">
      {text.server.well} <small>{proof.join(" · ")}</small>
    </p>
  );
}

// Reason is the first thing that is wrong with a machine, or that nobody knows of it, and how
// many more there are. The details have them all.
function Reason({ problems, text }: { problems: Problem[]; text: Catalog }) {
  const [first] = problems;
  if (!first) return null;
  return (
    <p className={`server-reason${first.is === "unknown" ? " muted" : ""}`}>
      {problemText(first, text)}
      {problems.length > 1 && ` +${problems.length - 1}`}
    </p>
  );
}

// partOf is a share as it can be drawn: no less than nothing and no more than all.
const partOf = (m: Measurement) => Math.min(Math.max(m.value ?? 0, 0), 100);

// leastOf is how much a measurement must move before its line does: ten points of a share,
// and a fifth of anything else, so that what hardly changes looks as if it does not.
const leastOf = (m: Measurement) => (isShare(m) ? 10 : (m.value ?? 0) / 5);

// Bar is a part of a whole, such as memory in use: a line that fills with it. Anything else has
// none.
function Bar({ m }: { m: Measurement }) {
  if (!isShare(m)) return null;
  return (
    <div className="server-bar">
      <div style={{ clipPath: `inset(0 ${100 - partOf(m)}% 0 0 round var(--r-bar))` }} />
    </div>
  );
}

// Cell is what a machine has in a column now. A glance needs no decimals.
function Cell({
  m,
  limits,
  on,
  text,
}: {
  m: Measurement | undefined;
  limits: Judged["limits"];
  on: boolean; // whether it is the column whose past shows
  text: Catalog;
}) {
  if (!m) return <td />;
  const { value, unit, most } = scaled(m.value ?? 0, m.unit);
  const classes = ["server-share", on && "on", markOf(m, limits)].filter(Boolean);
  return (
    <td className={classes.join(" ")}>
      {m.value === null ? "–" : readingFormat(text.locale, 0, most).format(value)}
      {m.value !== null && (
        <small>
          {unit !== m.unit && " "}
          {shortUnit(unit, text)}
        </small>
      )}
    </td>
  );
}

// Course is how the picked column was, or without a past how full it is.
function Course({
  m,
  limits,
  past,
}: {
  m: Measurement | undefined;
  limits: Judged["limits"];
  past: PastRead | undefined;
}) {
  if (!m) return <td />;
  return (
    <td className={markOf(m, limits)}>
      {past ? (
        <Spark m={m} past={past} least={leastOf(m)} filled className="server-spark" />
      ) : (
        <Bar m={m} />
      )}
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

// Framed is a part's reading. Its unit says how it is drawn: a temperature in a frame,
// and a part of a whole as a pie.
function Framed({ m, text }: { m: Measurement; text: Catalog }) {
  return (
    <>
      {isShare(m) && m.value !== null && <Pie m={m} />}
      <span className={temperatureOf(m) !== null ? "server-frame" : undefined}>
        {written(m, text)}
      </span>
    </>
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
  problems: readonly Problem[]; // of all machines
  past: PastRead | undefined; // where to read how a column was
  picked: string | undefined; // the column whose past shows
  onPick: (quantity: string) => void;
  open: string | null; // the machine whose details show
  onOpen: (id: string | null) => void;
  text: Catalog;
}

const wordOf = (words: Words, id: string) => (Object.hasOwn(words, id) ? words[id] : undefined);

// factsOf are the readings that the options call facts, in their places. Only a machine that
// runs has them.
function factsOf(machine: Machine, options: ServersOptions) {
  const health = healthOf(machine, options);
  if (health !== "up" && health !== "trouble") return [];
  return options.facts
    .slice(0, options.columns.length)
    .map((part) => machine.readings.find((m) => m.name === part));
}

// Server is one machine: its name, what it has in each column, and under the name what is
// wrong with it, or else its note.
function Server(props: ListProps & { machine: Machine }) {
  const { machine, options, open, onOpen, text } = props;
  const { id, name, readings, states } = machine;
  const health = healthOf(machine, options);
  const problems = props.problems.filter((p) => p.machine.id === id);
  const shares = options.columns.map((q) => readings.find((m) => m.quantity === q));
  const facts = factsOf(machine, options);
  const [lone, ...others] = facts.filter((m) => m !== undefined);
  // Without its name only a temperature is known for what it is. A reason leaves it no room:
  // it is then among the details.
  const line = others.length > 0 || (lone !== undefined && lone.quantity !== "temperature");
  const beside = line || problems.length > 0 ? undefined : lone;
  const told = [...shares, ...(line ? facts : [beside])];
  const rest = readings.filter((m) => !told.includes(m));
  const more = rest.length + states.length > 0;
  const shown = more && open === id;
  const tag = wordOf(options.tags, id);
  const note = health === "off" ? text.server.off : nameOf(wordOf(options.notes, id) ?? "", text);
  const onClick = more ? () => onOpen(shown ? null : id) : undefined;
  return (
    <tbody className={`server ${health}${more ? " more" : ""}${line ? " parts" : ""}`}>
      <tr onClick={onClick}>
        <th scope="row">
          <div className="server-name">
            <SensorName room={null} name={name} text={text} />
            {tag && <span className="server-tag">{tag}</span>}
          </div>
          <Reason problems={problems} text={text} />
          {problems.length === 0 && (note || beside) && (
            <div className="server-under">
              {note && <p className="server-note">{note}</p>}
              {beside && (
                <span title={nameOf(beside.name, text)}>
                  <Framed m={beside} text={text} />
                </span>
              )}
            </div>
          )}
          {more && <Opener name={nameOf(name, text)} shown={shown} text={text} />}
        </th>
        <Course
          m={readings.find((m) => m.quantity === props.picked)}
          limits={options.limits}
          past={props.past}
        />
        {shares.map((m, i) => (
          <Cell
            key={options.columns[i]}
            m={m}
            limits={options.limits}
            on={options.columns[i] === props.picked}
            text={text}
          />
        ))}
      </tr>
      {line && (
        <tr className="server-facts" onClick={onClick}>
          <td colSpan={shares.length + 2}>
            <div
              className="server-line"
              style={{ "--server-columns": shares.length } as CSSProperties}
            >
              {facts.map((m, i) => (
                <div key={options.facts[i]}>
                  {m && (
                    <p>
                      <span className="muted">{nameOf(m.name, text)}</span>{" "}
                      <Framed m={m} text={text} />
                    </p>
                  )}
                </div>
              ))}
            </div>
          </td>
        </tr>
      )}
      {shown && <Details machine={machine} rest={rest} span={shares.length + 2} text={text} />}
    </tbody>
  );
}

// ServerList is a line for each machine, in the order of their groups. The name of a column
// picks it as the one whose past shows, and over the past stands how long it is.
export function ServerList(props: ListProps) {
  const { machines, options, past, picked, onPick, text } = props;
  const spans = machines.flatMap(({ readings }) => {
    const m = readings.find((r) => r.quantity === picked);
    return (past && m && spanOf(past, m)) ?? [];
  });
  return (
    <table>
      <thead>
        <tr>
          <th />
          <th>{spans[0] && spanName(spans[0], text.locale)}</th>
          {options.columns.map((q) => (
            <th key={q} scope="col">
              <Segmented
                options={[q]}
                value={picked ?? ""}
                onPick={onPick}
                label={(column) => labelOf(column, text)}
              />
            </th>
          ))}
        </tr>
      </thead>
      {machines.map((machine) => (
        <Server key={machine.id} machine={machine} {...props} />
      ))}
    </table>
  );
}

function Servers(props: WidgetProps<ServersOptions>) {
  const { inputs, options, now, text, detail, detailOf } = props;
  const [open, setOpen] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const reset = useContext(ListReset);
  // An idle return closes it and goes back to the first column. reset is the trigger.
  useEffect(() => {
    setOpen(null);
    setPicked(null);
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
  const name = detailOf("homedash.past", "data");
  const past = name ? { read: (id: string) => detail(name, id), now } : undefined;
  return (
    <div className="servers">
      <div className="server-top">{verdict && <HealthLine verdict={verdict} text={text} />}</div>
      <ScrollList text={text} className="server-list">
        {machines.length > 0 && (
          <ServerList
            machines={machines}
            options={options}
            problems={verdict?.problems ?? []}
            past={past}
            picked={options.columns.find((q) => q === picked) ?? options.columns[0]}
            onPick={setPicked}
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
