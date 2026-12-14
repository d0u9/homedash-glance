import { useEffect, useRef, useState } from "react";
import { fileURL } from "../data/protocol";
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
  primary: Measurement | undefined;
  secondary: Measurement[];
  missing: string[]; // refs no measurement carries
}

// pins resolves each marker's refs to the measurements whose ref matches.
export function pins(layout: HomedashLayout, sensors: HomedashSensor | undefined): Pin[] {
  const byRef = new Map<string, Measurement>();
  for (const m of sensors?.items ?? []) if (m.ref !== null) byRef.set(m.ref, m);
  return layout.items.map((marker) => {
    const primary = byRef.get(marker.refs[0]);
    return {
      marker,
      name: marker.name ?? primary?.name ?? marker.refs[0],
      primary,
      secondary: marker.refs.slice(1).flatMap((r) => byRef.get(r) ?? []),
      missing: marker.refs.filter((r) => !byRef.has(r)),
    };
  });
}

// A marker shows its primary reading and up to two more.
const visibleReadings = 3;

// useBoxSize tracks an element's content size.
function useBoxSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<Size>({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof ResizeObserver === "undefined") {
      // Old TV engines (Chromium M63) lack it; the box changes with the window.
      const measure = () => setSize({ width: el.clientWidth, height: el.clientHeight });
      measure();
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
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
  const { primary } = pin;
  const rest = pin.secondary.slice(0, visibleReadings - 1);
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
  const { file, width, height } = layout.floorplan;
  const src = fileURL(file);
  // What the browser made of the file: its natural size, or failed. Mismatch
  // is derived, so a layout that changes the size alone is checked again.
  const [loaded, setLoaded] = useState<{ file: string; size?: Size }>();
  const state = loaded?.file === file ? loaded : undefined;
  const failed = state !== undefined && state.size === undefined;
  const badSize =
    state?.size !== undefined && (state.size.width !== width || state.size.height !== height);
  const image = { width, height };
  const r = size.width > 0 ? imageRect(image, size) : undefined;
  return (
    <div className="plan" ref={ref}>
      {r && (
        <img
          className="plan-image"
          src={src}
          alt={text.floorplan.alt}
          style={r}
          onLoad={(e) => {
            const { naturalWidth, naturalHeight } = e.currentTarget;
            setLoaded({ file, size: { width: naturalWidth, height: naturalHeight } });
          }}
          onError={() => setLoaded({ file })}
        />
      )}
      {r &&
        state?.size &&
        !badSize &&
        !failed &&
        pinList.map((p) => (
          <PinView key={p.marker.id} pin={p} at={markerAt(image, size, p.marker)} text={text} />
        ))}
      {badSize && <p className="plan-error">{fill(text.floorplan.sizeMismatch, { file })}</p>}
      {failed && <p className="plan-error">{fill(text.floorplan.loadFailed, { file })}</p>}
    </div>
  );
}

// Legend lists each marker's readings beside the plan, in layout order.
function Legend({ pinList, text }: { pinList: Pin[]; text: Catalog }) {
  return (
    <div className="plan-legend">
      {pinList.map((p) => (
        <div key={p.marker.id} className="sensor-row">
          <span>{p.name}</span>
          {p.primary ? (
            <span className="plan-legend-values">
              {[p.primary, ...p.secondary].map((m) => (
                <Reading key={m.id} m={m} text={text} />
              ))}
            </span>
          ) : (
            <span className="muted small">{text.floorplan.noReading}</span>
          )}
        </div>
      ))}
    </div>
  );
}

// FloorPlan shows the plan; xlarge, wider than a plan usually is, lists
// the readings beside it.
function FloorPlan({ inputs, text, size }: WidgetProps<Record<string, never>>) {
  const layoutInput = inputs.layout;
  const readingsInput = inputs.readings;
  if (!layoutInput || !readingsInput) return null;
  const layout = kindData(layoutInput, "homedash.layout");
  const readings = kindData(readingsInput, "homedash.sensor");
  const pinList = layout ? pins(layout, readings) : [];
  const wide = size === "xlarge";
  return (
    <div className={wide ? "floorplan wide" : "floorplan"}>
      {layout && <Plan layout={layout} pinList={pinList} text={text} />}
      {layout && wide && <Legend pinList={pinList} text={text} />}
      <InputStatus input={layoutInput} text={text} />
      <InputStatus input={readingsInput} text={text} />
    </div>
  );
}

export const floorplan = defineWidget({
  type: "floorplan",
  sizes: ["large", "xlarge"],
  inputs: { layout: "homedash.layout", readings: "homedash.sensor" },
  parseOptions: () => ({ ok: true, value: {} }),
  Component: FloorPlan,
});
