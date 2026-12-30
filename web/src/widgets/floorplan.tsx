import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { fileURL } from "../data/protocol";
import { type Catalog, fill, nameOf } from "../i18n/catalog";
import type { BinaryState, HomedashBinary } from "../kinds/binary";
import type { HomedashLayout, Marker } from "../kinds/layout";
import type { HomedashSensor, Measurement } from "../kinds/sensor";
import {
  type Cells,
  cellsOf,
  type HeatPoint,
  type HeatSettings,
  paint,
  wrongSetting,
} from "./heat";
import { InputStatus } from "./InputStatus";
import { type PastOf, PastView } from "./past";
import { Figure, temperatureOf } from "./reading";
import { ListReset, ScrollList } from "./ScrollList";
import { StateIcon } from "./StateIcon";
import { SensorList } from "./sensors";
import { spread } from "./spread";
import { defineWidget, kindData, type Parsed, type WidgetProps } from "./types";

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
  state: BinaryState | undefined; // instead, when the first ref is something on or off
  missing: string[]; // refs that nothing carries
}

const byRefOf = <T extends { ref: string | null }>(items: readonly T[] = []) =>
  new Map(items.flatMap((i) => (i.ref === null ? [] : [[i.ref, i] as const])));

// pins resolves each marker's refs to the measurements and states whose ref matches.
export function pins(
  layout: HomedashLayout,
  sensors: HomedashSensor | undefined,
  states?: HomedashBinary,
): Pin[] {
  const measured = byRefOf(sensors?.items);
  const onOff = byRefOf(states?.items);
  return layout.items.map((marker) => {
    const [first] = marker.refs;
    const primary = measured.get(first);
    const state = primary ? undefined : onOff.get(first);
    return {
      marker,
      name: marker.name ?? primary?.name ?? state?.name ?? first,
      primary,
      state,
      missing: marker.refs.filter((r) => !measured.has(r) && !onOff.has(r)),
    };
  });
}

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
  return (
    <span className="plan-reading">
      {m.value === null ? "–" : <Figure value={m.value} unit={m.unit} text={text} />}
    </span>
  );
}

export function PinView({
  pin,
  at,
  text,
}: {
  pin: Pin;
  at: { left: number; top: number };
  text: Catalog;
}) {
  const { primary, state } = pin;
  const name = nameOf(pin.name, text);
  const title = pin.missing.length
    ? `${name} · ${fill(text.floorplan.unmatched, { refs: pin.missing.join(", ") })}`
    : name;
  return (
    <div
      className={`plan-pin ${state ? "state" : primary ? "" : "offline"}`}
      style={at}
      title={title}
    >
      {primary && <Reading m={primary} text={text} />}
      {state && <StateIcon state={state} name={title} text={text} />}
      {!primary && !state && text.floorplan.noReading}
    </div>
  );
}

// pixelsOf reads a loaded image; undefined where there is no canvas.
function pixelsOf(img: HTMLImageElement): ImageData | undefined {
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) return undefined;
  ctx.drawImage(img, 0, 0);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

// heatPoints are the markers whose first reading is a temperature.
export const heatPoints = (pinList: readonly Pin[]): HeatPoint[] =>
  pinList.flatMap(({ marker, primary }) => {
    const value = temperatureOf(primary);
    return value === null ? [] : [{ x: marker.x, y: marker.y, value }];
  });

// Warmth lies over the plan, one canvas pixel a cell; the browser smooths it. The walls are
// read again only for another image or other shades.
function Warmth({
  img,
  points,
  settings,
  at,
}: {
  img: HTMLImageElement;
  points: HeatPoint[];
  settings: HeatSettings;
  at: ReturnType<typeof imageRect>;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { wall_shade, line_shade } = settings;
  const cells = useMemo(() => {
    const pixels = pixelsOf(img);
    return pixels && cellsOf(pixels, { wall_shade, line_shade });
  }, [img, wall_shade, line_shade]);
  const key = JSON.stringify([points, settings]);
  useLayoutEffect(() => {
    if (!cells) return;
    const [warm, how]: [HeatPoint[], HeatSettings] = JSON.parse(key);
    const image = new ImageData(paint(cells, warm, how), cells.width, cells.height);
    ref.current?.getContext("2d")?.putImageData(image, 0, 0);
  }, [cells, key]);
  if (!cells) return null;
  return (
    <canvas
      ref={ref}
      className="plan-warmth"
      width={cells.width}
      height={cells.height}
      style={at}
      aria-hidden
    />
  );
}

// Pins places each marker on its point, then moves apart those whose
// rendered boxes would overlap. Sizes come from the DOM, since they depend
// on the readings' text and the font.
function Pins({
  pinList,
  image,
  box,
  text,
}: {
  pinList: Pin[];
  image: Size;
  box: Size;
  text: Catalog;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [sizes, setSizes] = useState<Size[]>([]);
  useLayoutEffect(() => {
    const next = Array.from(ref.current?.children ?? [], (el) => ({
      width: (el as HTMLElement).offsetWidth,
      height: (el as HTMLElement).offsetHeight,
    }));
    setSizes((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
  });
  const placed = spread(
    pinList.map((p, i) => ({
      ...markerAt(image, box, p.marker),
      ...(sizes[i] ?? { width: 0, height: 0 }),
    })),
    box,
  );
  return (
    <div ref={ref}>
      {pinList.map((p, i) => (
        <PinView
          key={p.marker.id}
          pin={p}
          at={{ left: placed[i]?.left ?? 0, top: placed[i]?.top ?? 0 }}
          text={text}
        />
      ))}
    </div>
  );
}

// useImage loads a file into an image that is never on the page: undefined while it does,
// without an img when it failed. WebKit gives as the natural size of an SVG on the page the
// one it is drawn at, so neither its size nor its pixels are read from there.
function useImage(file: string): { img?: HTMLImageElement } | undefined {
  const [loaded, setLoaded] = useState<{ file: string; img?: HTMLImageElement }>();
  useEffect(() => {
    const img = new Image();
    img.onload = () => setLoaded({ file, img });
    img.onerror = () => setLoaded({ file });
    img.src = fileURL(file);
    return () => {
      img.onload = null;
      img.onerror = null;
    };
  }, [file]);
  return loaded?.file === file ? loaded : undefined;
}

function Plan({
  layout,
  pinList,
  warmth,
  text,
}: {
  layout: HomedashLayout;
  pinList: Pin[];
  warmth: HeatSettings | undefined;
  text: Catalog;
}) {
  const { ref, size } = useBoxSize();
  const { file, width, height } = layout.floorplan;
  const state = useImage(file);
  const failed = state !== undefined && state.img === undefined;
  const img = state?.img;
  // Derived, so a layout that changes the size alone is checked again.
  const badSize = img !== undefined && (img.naturalWidth !== width || img.naturalHeight !== height);
  const image = { width, height };
  const r = size.width > 0 ? imageRect(image, size) : undefined;
  return (
    <div className="plan" ref={ref}>
      {r && img && <img className="plan-image" src={img.src} alt={text.floorplan.alt} style={r} />}
      {r && warmth && img && !badSize && (
        <Warmth img={img} points={heatPoints(pinList)} settings={warmth} at={r} />
      )}
      {r && img && !badSize && <Pins pinList={pinList} image={image} box={size} text={text} />}
      {badSize && <p className="plan-error">{fill(text.floorplan.sizeMismatch, { file })}</p>}
      {failed && <p className="plan-error">{fill(text.floorplan.loadFailed, { file })}</p>}
    </div>
  );
}

interface Options {
  warmth?: HeatSettings; // colours the plan by temperature; without it the plan is plain
}

export function parseOptions(
  raw: Readonly<Record<string, unknown>>,
  text: Catalog,
): Parsed<Options> {
  const { warmth, ...unknown } = raw;
  const name = Object.keys(unknown)[0];
  if (name) return { ok: false, error: fill(text.option.unknown, { name }) };
  if (warmth === undefined) return { ok: true, value: {} };
  const wrong = wrongSetting(warmth);
  if (wrong) return { ok: false, error: fill(text.option.wrong, { name: `warmth.${wrong}` }) };
  return { ok: true, value: { warmth: warmth as HeatSettings } };
}

// FloorPlan shows the plan; xlarge, wider than a plan usually is, lists
// every reading beside it, by group. Where a source of the past is configured, a
// temperature picked there takes the plan's place with how it was.
function FloorPlan(props: WidgetProps<Options>) {
  const { inputs, options, now, text, size, detail, detailOf } = props;
  const [picked, setPicked] = useState<string>();
  const reset = useContext(ListReset);
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset is the trigger
  useEffect(() => {
    setPicked(undefined);
  }, [reset]);
  const layoutInput = inputs.layout;
  const readingsInput = inputs.readings;
  if (!layoutInput || !readingsInput) return null;
  const layout = kindData(layoutInput, "homedash.layout");
  const readings = kindData(readingsInput, "homedash.sensor");
  const statesInput = inputs.states;
  const states = statesInput && kindData(statesInput, "homedash.binary");
  const pinList = layout ? pins(layout, readings, states) : [];
  const wide = size === "xlarge";
  const colors = options.warmth?.colors;
  const name = detailOf("homedash.past", "readings");
  const past: PastOf | undefined = name
    ? { read: (id) => detail(name, id), now, colors, picked, onPick: setPicked }
    : undefined;
  const shown = readings?.items.find((m) => m.id === picked);
  const room = readings?.groups.find((g) => g.id === shown?.group)?.name ?? null;
  return (
    <div className={wide ? "floorplan wide" : "floorplan"}>
      {wide && past && shown ? (
        <PastView key={shown.id} room={room} m={shown} past={past} text={text} />
      ) : (
        layout && <Plan layout={layout} pinList={pinList} warmth={options.warmth} text={text} />
      )}
      {wide && (readings || states) && (
        <div className="plan-legend">
          <ScrollList text={text} className="sensor-groups">
            <SensorList
              data={readings ?? { groups: [], items: [] }}
              states={states}
              past={past}
              text={text}
              colors={colors}
            />
          </ScrollList>
        </div>
      )}
      <InputStatus input={layoutInput} text={text} />
      <InputStatus input={readingsInput} text={text} />
      {statesInput && <InputStatus input={statesInput} text={text} />}
    </div>
  );
}

export const floorplan = defineWidget({
  type: "floorplan",
  sizes: ["large", "xlarge"],
  inputs: { layout: "homedash.layout", readings: "homedash.sensor", states: "homedash.binary" },
  optional: ["states"],
  parseOptions,
  Component: FloorPlan,
});
