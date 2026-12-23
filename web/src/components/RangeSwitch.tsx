import type { Catalog } from "../i18n/catalog";
import { type Range, ranges } from "../market/range";
import { Segmented } from "./Segmented";

interface Props {
  value: Range;
  onPick: (r: Range) => void;
  text: Catalog;
  className?: string;
}

export function RangeSwitch({ text, ...rest }: Props) {
  const label = (r: Range) => (r === "All" ? text.market.all : r);
  return <Segmented options={ranges} label={label} {...rest} />;
}
