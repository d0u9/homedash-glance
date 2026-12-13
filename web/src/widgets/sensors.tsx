import { InputStatus } from "./InputStatus";
import { clock, isRecord } from "./time";
import { defineWidget, type WidgetProps } from "./types";

// Shape from docs/topics.md §4.
interface Sensor {
  name: string;
  unit: string;
  value: number | null;
  humidity: number | null;
  available: boolean;
  last_reported: string | null;
}

function Tile({ s }: { s: Sensor }) {
  const ok = s.available && s.value !== null;
  return (
    <div className={`sensor ${ok ? "" : "offline"}`}>
      <span className="muted">{s.name}</span>
      <span className="sensor-value">
        {ok ? (s.value as number).toFixed(1) : "–"}
        <span className="unit">{s.unit}</span>
      </span>
      <span className="muted small">
        {!s.available ? "Offline" : s.humidity !== null ? `Humidity ${s.humidity}%` : " "}
        {s.last_reported && ` · ${clock(s.last_reported)}`}
      </span>
    </div>
  );
}

function Sensors({ inputs }: WidgetProps<Record<string, never>>) {
  const input = inputs.data;
  if (!input) return null;
  const v = input.hasValue && isRecord(input.value) ? input.value : undefined;
  const all = isRecord(v?.sensors) ? (v.sensors as Record<string, Sensor>) : {};
  const order = Array.isArray(v?.order) ? (v.order as string[]) : [];
  return (
    <div>
      <div className="sensors">
        {order.map((id) => {
          const s = all[id];
          return s && <Tile key={id} s={s} />;
        })}
      </div>
      <InputStatus input={input} />
    </div>
  );
}

export const sensors = defineWidget({
  type: "sensors",
  inputs: ["data"],
  parseOptions: () => ({ ok: true, value: {} }),
  Component: Sensors,
});
