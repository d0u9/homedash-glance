import type { Catalog } from "../i18n/catalog";
import { type Range, ranges } from "../market/range";
import { Segmented } from "./Segmented";

interface Props {
  options?: readonly Range[]; // the ranges to offer; all by default
  value: Range;
  onPick: (r: Range) => void;
  text: Catalog;
  className?: string;
}

export function RangeSwitch({ text, options = ranges, ...rest }: Props) {
  const label = (r: Range) => (r === "All" ? text.market.all : r);
  return <Segmented options={options} label={label} {...rest} />;
}
