import { useEffect, useRef, useState } from "react";
import type { Catalog } from "../i18n/catalog";
import type { ChartHandle, ChartSpec, Theme } from "./types";

// The one line that names the renderer: replacing the chart library is a
// new adapter and this import.
const load = () => import("./renderers/lightweight/renderer");

// themeOf reads the chart's colours from the CSS variables in force at el.
function themeOf(el: Element): Theme {
  const css = getComputedStyle(el);
  return (color) => css.getPropertyValue(`--chart-${color}`).trim();
}

interface Props {
  spec: ChartSpec; // memoise it: every new one is drawn again
  onHover: (index: number | null) => void; // must be stable
  text: Catalog;
}

// Chart draws a spec with the chart library, loaded when first needed.
export function Chart({ spec, onHover, text }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const handle = useRef<ChartHandle | null>(null);
  const latest = useRef(spec);
  const [failed, setFailed] = useState(false);
  latest.current = spec;

  useEffect(() => {
    const host = el.current;
    if (!host) return;
    let gone = false;
    const draw = () => handle.current?.update(latest.current, themeOf(host));
    const dark = matchMedia("(prefers-color-scheme: dark)");
    dark.addEventListener("change", draw);
    load()
      .then(({ renderer }) => {
        if (gone) return;
        handle.current = renderer.mount(host, onHover);
        draw();
      })
      .catch(() => setFailed(true));
    return () => {
      gone = true;
      dark.removeEventListener("change", draw);
      handle.current?.destroy();
      handle.current = null;
    };
  }, [onHover]);

  useEffect(() => {
    if (el.current) handle.current?.update(spec, themeOf(el.current));
  }, [spec]);

  if (failed) return <p className="status">{text.market.chartFailed}</p>;
  return (
    <div className="lib-chart">
      <div className="lib-chart-plot" ref={el} aria-hidden="true" />
      <a
        className="lib-chart-by"
        href="https://www.tradingview.com/"
        target="_blank"
        rel="noreferrer"
      >
        {text.market.chartBy}
      </a>
    </div>
  );
}
