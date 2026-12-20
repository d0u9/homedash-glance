import { instrumentHref } from "../app/route";
import { RangeSwitch } from "../components/RangeSwitch";
import { Segmented } from "../components/Segmented";
import { Switch } from "../components/Switch";
import type { Catalog } from "../i18n/catalog";
import { type Range, ranges } from "../market/range";
import { averages } from "../views/parts";
import type { Overlay, Overlays, Style, ViewDefinition } from "../views/types";
import { isIntraday } from "./drawing";

// Settings is what the page's controls say. Each view keeps its own
// overlays; the rest is shared, so switching views keeps the period.
export interface Settings {
  range: Range;
  weekly: boolean;
  style: Style;
  overlays: Readonly<Record<string, Overlays>>; // by view id, once changed
}

interface Props {
  id: string;
  view: ViewDefinition;
  offered: readonly ViewDefinition[]; // the views this instrument has
  settings: Settings; // with the range the view can show
  hasBars: boolean;
  hasCandles: boolean;
  onChange: (change: Partial<Settings>) => void;
  text: Catalog;
}

// Controls shows only what the instrument, view and range can use.
export function Controls(props: Props) {
  const { id, view, offered, settings, hasBars, hasCandles, onChange, text } = props;
  const { range, weekly, style } = settings;
  const line = isIntraday(range); // a plain price line: nothing to switch
  const overlays = settings.overlays[view.id] ?? view.defaults;
  const toggle = (o: Overlay) =>
    onChange({ overlays: { ...settings.overlays, [view.id]: { ...overlays, [o]: !overlays[o] } } });
  const switches = [...averages, { id: "histogram", label: text.market.histogramSwitch } as const];
  return (
    <div className="ins-controls">
      <nav className="ins-views">
        {offered.map((v) => (
          <a
            key={v.id}
            href={instrumentHref(id, v.id)}
            aria-current={v === view ? "page" : undefined}
          >
            {v.label(text)}
          </a>
        ))}
      </nav>
      {!line && (
        <>
          {hasCandles && (
            <Segmented<Style>
              options={["candles", "line"]}
              value={style}
              onPick={(s) => onChange({ style: s })}
              label={(s) => text.market[s]}
            />
          )}
          {switches.map((s) => (
            <Switch key={s.id} label={s.label} on={overlays[s.id]} onToggle={() => toggle(s.id)} />
          ))}
        </>
      )}
      <span className="ins-fill" />
      {!line && (
        <Segmented<"daily" | "weekly">
          options={["daily", "weekly"]}
          value={weekly ? "weekly" : "daily"}
          onPick={(p) => onChange({ weekly: p === "weekly" })}
          label={(p) => text.market[p]}
        />
      )}
      <RangeSwitch
        options={ranges.filter((r) => (isIntraday(r) ? view.intraday : hasBars))}
        value={range}
        onPick={(r) => onChange({ range: r })}
        text={text}
      />
    </div>
  );
}
