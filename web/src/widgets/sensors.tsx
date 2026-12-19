import type { Catalog } from "../i18n/catalog";
import type { HomedashSensor, Measurement } from "../kinds/sensor";
import { InputStatus } from "./InputStatus";
import { ScrollList } from "./ScrollList";
import { defineWidget, kindData, type WidgetProps } from "./types";

interface Section {
  id: string;
  name: string | null; // null: items with no group
  items: Measurement[];
}

// sections lists groups in their order, each with its items in item
// order, then ungrouped items. Empty groups are left out.
export function sections(data: HomedashSensor): Section[] {
  const out: Section[] = data.groups.map((g) => ({
    id: g.id,
    name: g.name,
    items: data.items.filter((m) => m.group === g.id),
  }));
  out.push({ id: "", name: null, items: data.items.filter((m) => m.group === null) });
  return out.filter((s) => s.items.length > 0);
}

function Row({ m, text }: { m: Measurement; text: Catalog }) {
  const value = new Intl.NumberFormat(text.locale, { maximumFractionDigits: 1 });
  return (
    <div className={`sensor-row ${m.value === null ? "offline" : ""}`}>
      <span>{m.name}</span>
      {m.value === null ? (
        <span className="muted small">{text.sensor.offline}</span>
      ) : (
        <span className="sensor-value" data-quantity={m.quantity}>
          {value.format(m.value)}
          <span className="unit">{m.unit}</span>
        </span>
      )}
    </div>
  );
}

// SensorList shows readings by group, then the ungrouped ones. The floor
// plan lists its readings with it too.
export function SensorList({ data, text }: { data: HomedashSensor; text: Catalog }) {
  return (
    <>
      {sections(data).map((s) => (
        <div key={s.id} className="sensor-group">
          {s.name && <h3 className="muted small">{s.name}</h3>}
          {s.items.map((m) => (
            <Row key={m.id} m={m} text={text} />
          ))}
        </div>
      ))}
    </>
  );
}

function Sensors({ inputs, text }: WidgetProps<Record<string, never>>) {
  const input = inputs.data;
  if (!input) return null;
  const data = kindData(input, "homedash.sensor");
  return (
    <div className="sensors">
      <ScrollList text={text} className="sensor-groups">
        {data && <SensorList data={data} text={text} />}
      </ScrollList>
      <InputStatus input={input} text={text} />
    </div>
  );
}

export const sensors = defineWidget({
  type: "sensors",
  sizes: ["medium", "large", "xlarge"],
  inputs: { data: "homedash.sensor" },
  parseOptions: () => ({ ok: true, value: {} }),
  Component: Sensors,
});
