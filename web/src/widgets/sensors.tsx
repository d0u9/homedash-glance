import type { Catalog } from "../i18n/catalog";
import type { HomedashSensor, Measurement } from "../kinds/sensor";
import { InputStatus } from "./InputStatus";
import { clock } from "./time";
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

function Tile({ m, text }: { m: Measurement; text: Catalog }) {
  const value = new Intl.NumberFormat(text.locale, { maximumFractionDigits: 1 });
  return (
    <div className={`sensor ${m.value === null ? "offline" : ""}`}>
      <span className="muted">{m.name}</span>
      <span className="sensor-value">
        {m.value === null ? "–" : value.format(m.value)}
        <span className="unit">{m.unit}</span>
      </span>
      <span className="muted small">
        {m.value === null && text.sensor.offline}
        {m.value !== null && m.updated_at && clock(m.updated_at, text.locale)}
      </span>
    </div>
  );
}

function Sensors({ inputs, text }: WidgetProps<Record<string, never>>) {
  const input = inputs.data;
  if (!input) return null;
  const data = kindData(input, "homedash.sensor");
  return (
    <div className="sensor-groups">
      {data &&
        sections(data).map((s) => (
          <div key={s.id} className="sensor-group">
            {s.name && <h3 className="muted small">{s.name}</h3>}
            <div className="sensors">
              {s.items.map((m) => (
                <Tile key={m.id} m={m} text={text} />
              ))}
            </div>
          </div>
        ))}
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
