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

// sensorsOf gathers a section's items by sensor: those with the same name are
// the readings of one, in item order.
export function sensorsOf(items: readonly Measurement[]): Measurement[][] {
  const names = [...new Set(items.map((m) => m.name))];
  return names.map((name) => items.filter((m) => m.name === name));
}

// Row is one sensor: its name and all its readings on one line.
function Row({ name, readings, text }: { name: string; readings: Measurement[]; text: Catalog }) {
  const value = new Intl.NumberFormat(text.locale, { maximumFractionDigits: 1 });
  const offline = <span className="muted small">{text.sensor.offline}</span>;
  if (readings.every((m) => m.value === null))
    return (
      <div className="sensor-row offline">
        <span>{name}</span>
        {offline}
      </div>
    );
  return (
    <div className="sensor-row">
      <span>{name}</span>
      <span className="sensor-values">
        {readings.map((m) => (
          <span key={m.id} className="sensor-value" data-quantity={m.quantity}>
            {m.value === null ? (
              offline
            ) : (
              <>
                {value.format(m.value)}
                <span className="unit">{m.unit}</span>
              </>
            )}
          </span>
        ))}
      </span>
    </div>
  );
}

// SensorList shows sensors by group, then the ungrouped ones. The floor
// plan lists its readings with it too.
export function SensorList({ data, text }: { data: HomedashSensor; text: Catalog }) {
  return (
    <>
      {sections(data).map((s) => (
        <div key={s.id} className={s.name ? "sensor-group named" : "sensor-group"}>
          {s.name && <h3>{s.name}</h3>}
          {sensorsOf(s.items).map((readings) => {
            const name = readings[0]?.name ?? "";
            return <Row key={name} name={name} readings={readings} text={text} />;
          })}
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
