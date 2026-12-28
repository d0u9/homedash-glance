import contract from "../../../contracts/binary/schema.json";
import { type Catalog, nameOf } from "../i18n/catalog";
import type { BinaryState } from "../kinds/binary";

// Icons by what a thing is, 24 units square, drawn in lines. Another word gets a dot.
const outlet = "M9 3v5M15 3v5M6.5 8h11v3.5a5.5 5.5 0 0 1-11 0zM12 17v4";
const icons: Readonly<Record<string, string>> = {
  switch: outlet,
  outlet,
  light: "M9 18h6M10 21h4M8.5 14.5a6 6 0 1 1 7 0c-.6.5-1 1.1-1 2h-5c0-.9-.4-1.5-1-2z",
  moisture: "M12 3.5c3.5 4 5.5 6.8 5.5 9.7a5.5 5.5 0 0 1-11 0c0-2.9 2-5.7 5.5-9.7z",
  door: "M6 21V3.5h12V21M3.5 21h17M14.5 12v1",
};
const dot = "M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6z";

// Those that are a trouble when they are on, as the contract lists them.
const alarms: ReadonlySet<string> = new Set(
  contract.$defs.BinaryState.properties.what["x-troubles"],
);

// isTrouble tells whether being on is a trouble for what a thing is.
export const isTrouble = (what: string) => alarms.has(what);

// isFaulty tells whether a thing is in trouble now.
export const isFaulty = ({ what, on }: BinaryState) => on === true && isTrouble(what);

// stateWord says it in a word, where there is room for one.
export function stateWord({ what, on }: BinaryState, { state }: Catalog): string {
  if (on === null) return state.unknown;
  if (isTrouble(what)) return on ? state.trouble : state.fine;
  return on ? state.on : state.off;
}

// StateIcon says on by a filled disc, off by bare lines and not known by a stroke through
// them, so that the shape alone tells; the words are for who points at it or hears it.
// name is what they call it, in the page's language, when that is not its own name.
export function StateIcon({
  state,
  name,
  text,
}: {
  state: BinaryState;
  name?: string;
  text: Catalog;
}) {
  const { on, what } = state;
  const tone = on === null ? "unknown" : !on ? "off" : isFaulty(state) ? "on alarm" : "on";
  return (
    <svg className={`state-icon ${tone}`} viewBox="0 0 24 24" role="img">
      <title>{`${name ?? nameOf(state.name, text)} · ${stateWord(state, text)}`}</title>
      <path d={Object.hasOwn(icons, what) ? icons[what] : dot} />
      {on === null && <path d="M4.5 4.5l15 15" />}
    </svg>
  );
}
