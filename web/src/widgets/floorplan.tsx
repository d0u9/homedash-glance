import { useEffect, useRef, useState } from "react";
import { type Catalog, fill } from "../i18n/catalog";
import type { HomedashLayout, Marker } from "../kinds/layout";
import type { HomedashSensor, Measurement } from "../kinds/sensor";
import { InputStatus } from "./InputStatus";
import { defineWidget, kindData, type WidgetProps } from "./types";

export interface Size {
  width: number;
  height: number;
}

// imageRect is where the image lands when shown whole in box, keeping its
// aspect ratio (object-fit: contain): its offset and size in pixels.
export function imageRect(image: Size, box: Size) {
  const s = Math.min(box.width / image.width, box.height / image.height);
  const width = image.width * s;
  const height = image.height * s;
  return { left: (box.width - width) / 2, top: (box.height - height) / 2, width, height };
}

// markerAt is where a marker's centre lands in box, in pixels from its
// top-left corner, as contracts/layout/vectors.json fixes it.
export function markerAt(image: Size, box: Size, point: Pick<Marker, "x" | "y">) {
  const r = imageRect(image, box);
  return { left: r.left + point.x * r.width, top: r.top + point.y * r.height };
}

export interface Pin {
  marker: Marker;
  name: string;
  readings: Measurement[]; // in refs order; the first is the primary
  missing: string[]; // refs no measurement carries
}

// pins resolves each marker's refs to the measurements whose ref matches.
export function pins(layout: HomedashLayout, sensors: HomedashSensor | undefined): Pin[] {
  const byRef = new Map<string, Measurement>();
  for (const m of sensors?.items ?? []) if (m.ref !== null) byRef.set(m.ref, m);
  return layout.items.map((marker) => {
    const readings = marker.refs.flatMap((r) => byRef.get(r) ?? []);
    return {
      marker,
      name: marker.name ?? readings[0]?.name ?? marker.refs[0],
      readings,
      missing: marker.refs.filter((r) => !byRef.has(r)),
    };
  });
}

// filesPath is where the server serves assets_dir.
const filesPath = "/files/";
// A marker shows its primary reading and up to two more.
const visibleReadings = 3;

// useBoxSize tracks an element's content size.
function useBoxSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => {
      if (e) setSize({ width: e.contentRect.width, height: e.contentRect.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return { ref, size };
}

function Reading({ m, text }: { m: Measurement; text: Catalog }) {
  const value = new Intl.NumberFormat(text.locale, { maximumFractionDigits: 1 });
  return (
    <span className="plan-reading">
      {m.value === null ? "–" : value.format(m.value)}
      <span className="unit">{m.unit}</span>
    </span>
  );
}

function PinView({
  pin,
  at,
  text,
}: {
  pin: Pin;
  at: { left: number; top: number };
  text: Catalog;
}) {
  const [primary, ...rest] = pin.readings.slice(0, visibleReadings);
  const title = pin.missing.length
    ? `${pin.name} · ${fill(text.floorplan.unmatched, { refs: pin.missing.join(", ") })}`
    : pin.name;
  return (
    <div className={`plan-pin ${primary ? "" : "offline"}`} style={at} title={title}>
      {primary ? <Reading m={primary} text={text} /> : text.floorplan.noReading}
      {rest.length > 0 && (
        <span className="plan-more muted small">
          {rest.map((m) => (
            <Reading key={m.id} m={m} text={text} />
          ))}
        </span>
      )}
    </div>
  );
}

function Plan({
  layout,
  pinList,
  text,
}: {
  layout: HomedashLayout;
  pinList: Pin[];
  text: Catalog;
}) {
  const { ref, size } = useBoxSize();
  const [badSize, setBadSize] = useState(false);
  const { file, width, height } = layout.floorplan;
  const image = { width, height };
  const r = size.width > 0 ? imageRect(image, size) : undefined;
  return (
    <div className="plan" ref={ref}>
      {r && (
        <img
          className="plan-image"
          src={filesPath + encodeURIComponent(file)}
          alt={text.floorplan.alt}
          style={r}
          onLoad={(e) =>
            setBadSize(
              e.currentTarget.naturalWidth !== width || e.currentTarget.naturalHeight !== height,
            )
          }
        />
      )}
      {r &&
        !badSize &&
        pinList.map((p) => (
          <PinView key={p.marker.id} pin={p} at={markerAt(image, size, p.marker)} text={text} />
        ))}
      {badSize && <p className="plan-error">{fill(text.floorplan.sizeMismatch, { file })}</p>}
    </div>
  );
}

function FloorPlan({ inputs, text }: WidgetProps<Record<string, never>>) {
  const layoutInput = inputs.layout;
  const readingsInput = inputs.readings;
  if (!layoutInput || !readingsInput) return null;
  const layout = kindData(layoutInput, "homedash.layout");
  const readings = kindData(readingsInput, "homedash.sensor");
  return (
    <div>
      {layout && <Plan layout={layout} pinList={pins(layout, readings)} text={text} />}
      <InputStatus input={layoutInput} text={text} />
      <InputStatus input={readingsInput} text={text} />
    </div>
  );
}

export const floorplan = defineWidget({
  type: "floorplan",
  inputs: { layout: "homedash.layout", readings: "homedash.sensor" },
  parseOptions: () => ({ ok: true, value: {} }),
  Component: FloorPlan,
});
