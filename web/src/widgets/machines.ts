import type { BinaryState, HomedashBinary } from "../kinds/binary";
import type { HomedashSensor, Measurement } from "../kinds/sensor";
import { isFaulty, isTrouble } from "./StateIcon";
import { sections } from "./sensors";

// What the servers widget judges machines by; servers.tsx draws what is found here.

// Limits are the shares of a whole, in percent, from which one is high and from which it is
// as good as full.
export interface Limits {
  high: number;
  full: number;
}

// Judged is what a machine is judged by: the quantities that only a running system tells,
// and the limits of those that are shares. One without limits is never marked.
export interface Judged {
  columns: readonly string[];
  limits: Readonly<Record<string, Limits>>;
}

// Machine is a group with all that is known of it, whoever tells it: its system, or the
// controller that runs beside it.
export interface Machine {
  id: string;
  name: string;
  readings: Measurement[];
  states: BinaryState[];
}

// machinesOf takes what has no group for a machine of its own, by its name, so that no
// trouble is lost.
export function machinesOf(data: HomedashSensor, states?: HomedashBinary): Machine[] {
  return sections(data, states).flatMap(({ id, name, items, states }) => {
    if (name !== null) return [{ id, name, readings: items, states }];
    return [...new Set([...items, ...states].map((m) => m.name))].map((own) => ({
      id: `alone-${own}`,
      name: own,
      readings: items.filter((m) => m.name === own),
      states: states.filter((s) => s.name === own),
    }));
  });
}

// isShare tells whether a reading is a part of a whole.
export const isShare = (m: Measurement) => m.unit === "%";

export type Mark = "high" | "full";

// markOf is how far a share has come, undefined while it is no matter.
export function markOf(m: Measurement, limits: Judged["limits"]): Mark | undefined {
  const limit = Object.hasOwn(limits, m.quantity) ? limits[m.quantity] : undefined;
  if (!limit || !isShare(m) || m.value === null || m.value < limit.high) return undefined;
  return m.value < limit.full ? "high" : "full";
}

const fullOf = ({ readings }: Machine, { columns, limits }: Judged) =>
  readings.filter((m) => columns.includes(m.quantity) && markOf(m, limits) === "full");

const troublesOf = ({ states }: Machine) => states.filter(isFaulty);

export type Health = "up" | "trouble" | "down" | "off";

// healthOf goes by the columns, which only a running system tells: a controller goes on
// telling its own when the system is down.
export function healthOf(machine: Machine, judged: Judged): Health {
  const { readings, states } = machine;
  if (states.some((s) => s.what === "power" && s.on === false)) return "off";
  const shares = readings.filter((m) => judged.columns.includes(m.quantity));
  const told = shares.length > 0 ? shares : readings;
  if (told.length > 0 && told.every((m) => m.value === null)) return "down";
  return troublesOf(machine).length + fullOf(machine, judged).length > 0 ? "trouble" : "up";
}

// Problem is one thing that is wrong with a machine, or that nobody knows of it.
export type Problem = { machine: Machine } & (
  | { is: "down"; powered: boolean }
  | { is: "trouble" | "unknown"; state: BinaryState }
  | { is: "full"; reading: Measurement }
);

export interface Verdict {
  is: "well" | "wrong" | "unknown";
  problems: Problem[];
  running: number; // machines
  passed: number; // checks
}

// verdictOf is what can be said of all machines, undefined when surely none runs. sure is whether
// all that could tell of a problem is there and new: without it none is no good news, as
// with a check that nobody knows. A machine that is switched off is no problem.
export function verdictOf(machines: Machine[], judged: Judged, sure: boolean): Verdict | undefined {
  const running = machines.filter((m) => healthOf(m, judged) !== "off");
  if (sure && running.length === 0) return undefined;
  const checks = running.flatMap((machine) =>
    machine.states.filter((s) => isTrouble(s.what)).map((state) => ({ machine, state })),
  );
  const wrong = running.flatMap((machine): Problem[] => [
    ...(healthOf(machine, judged) === "down"
      ? [
          {
            machine,
            is: "down" as const,
            powered: machine.states.some((s) => s.what === "power" && s.on),
          },
        ]
      : []),
    ...troublesOf(machine).map((state) => ({ machine, is: "trouble" as const, state })),
    ...fullOf(machine, judged).map((reading) => ({ machine, is: "full" as const, reading })),
  ]);
  const unknown = checks
    .filter(({ state }) => state.on === null)
    .map((c): Problem => ({ ...c, is: "unknown" }));
  return {
    is: wrong.length > 0 ? "wrong" : sure && unknown.length === 0 ? "well" : "unknown",
    problems: [...wrong, ...unknown],
    running: running.length,
    passed: checks.filter(({ state }) => state.on === false).length,
  };
}
