import { toNumber } from "../binding/resolve";
import { type Catalog, fill } from "../i18n/catalog";
import { InputStatus } from "./InputStatus";
import { defineWidget, type Parsed, type WidgetProps } from "./types";

interface MetricOptions {
  precision?: number;
  unit?: string;
}

function parseOptions(
  raw: Readonly<Record<string, unknown>>,
  text: Catalog,
): Parsed<MetricOptions> {
  const { precision, unit } = raw;
  if (
    precision !== undefined &&
    (!Number.isInteger(precision) || (precision as number) < 0 || (precision as number) > 10)
  ) {
    return {
      ok: false,
      error: fill(text.option.integerRange, { name: "precision", min: 0, max: 10 }),
    };
  }
  if (unit !== undefined && typeof unit !== "string") {
    return { ok: false, error: fill(text.option.string, { name: "unit" }) };
  }
  return { ok: true, value: { precision: precision as number | undefined, unit } };
}

function Metric({ inputs, options, text }: WidgetProps<MetricOptions>) {
  const input = inputs.value;
  if (!input) return null;
  const n = input.hasValue ? toNumber(input.value) : undefined;
  const fmt = new Intl.NumberFormat(text.locale, {
    minimumFractionDigits: options.precision,
    maximumFractionDigits: options.precision,
  });
  return (
    <div className="metric">
      <span className="value">
        {typeof n === "number" ? fmt.format(n) : "–"}
        {options.unit && <span className="unit"> {options.unit}</span>}
      </span>
      <InputStatus input={input} text={text} />
    </div>
  );
}

export const metric = defineWidget({
  type: "metric",
  sizes: ["small", "medium"],
  inputs: { value: null },
  parseOptions,
  Component: Metric,
});
