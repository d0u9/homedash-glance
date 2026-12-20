import "./markets.css";
import { useMemo, useRef, useState } from "react";
import { usePhone } from "../app/phone";
import { marketsHref } from "../app/route";
import type { BindingResult } from "../binding/resolve";
import { Chart } from "../chart/Chart";
import { LanguageSwitch } from "../components/LanguageSwitch";
import type { MarketsSpec } from "../config/types";
import type { DetailState } from "../data/details";
import { type Catalog, fill } from "../i18n/catalog";
import { isoDate } from "../i18n/time";
import type { Bar, HomedashBars } from "../kinds/bars";
import type { Instrument } from "../kinds/quote";
import { invertBars, trading } from "../market/quote";
import { withToday } from "../market/today";
import { weekOf } from "../market/weekly";
import { badLimits, viewFor, viewsFor } from "../views/registry";
import type { ViewDefinition } from "../views/types";
import { Controls, type Settings } from "./Controls";
import { barsPicture, intradayPicture, isIntraday, type Picture } from "./drawing";
import { useFullscreen, useNoPageZoom, useTurnedInput } from "./fullscreen";
import { type QuoteState, quotes } from "./quotes";
import { Facts, Headline } from "./Summary";
import { type Swaps, useShown } from "./swaps";

interface Props extends QuoteState {
  id: string;
  view: string | null;
  limits: MarketsSpec["views"];
  swaps: Swaps;
  detail: (name: string, key: string) => DetailState;
  detailOf: (contract: string) => string | undefined;
  text: Catalog;
  onLocale: (locale: string) => void;
}

// InstrumentPage is one instrument's page: its figures, and the chosen view
// over its bars. It stays open until the user leaves it.
export function InstrumentPage(props: Props) {
  const { id, text } = props;
  const found = quotes(props).find((q) => q.ins.id === id);
  if (found) return <Page key={id} {...props} quoted={found.ins} input={found.list.input} />;
  return (
    <div className="ins">
      <header className="ins-head">
        <a href={marketsHref}>{text.market.back}</a>
        <LanguageSwitch locale={text.locale} onPick={props.onLocale} />
      </header>
      <p className="status">{fill(text.market.notFound, { id })}</p>
    </div>
  );
}

function Page(props: Props & { quoted: Instrument; input: BindingResult }) {
  const { id, quoted, input, swaps, limits, detail, detailOf, now, text } = props;
  const swapped = swaps.has(id);
  const ins = useShown(quoted, swapped);
  const history = detailOf("homedash.bars");
  const offered = viewsFor(ins.category, limits);
  const bad = badLimits(limits);
  const phone = usePhone();
  const [wanted, toggleFull] = useFullscreen();
  const full = phone && wanted;
  const root = useRef<HTMLDivElement>(null);
  useTurnedInput(root, full);
  useNoPageZoom(phone);
  return (
    <div className={full ? "ins full" : "ins"} ref={root}>
      <header className="ins-head">
        <a href={marketsHref}>{text.market.back}</a>
        <Headline ins={ins} input={input} swaps={swaps} now={now} text={text} />
        <LanguageSwitch locale={text.locale} onPick={props.onLocale} />
      </header>
      <Facts ins={ins} text={text} />
      {bad.length > 0 && (
        <p className="status">{fill(text.market.badLimits, { ids: bad.join(", ") })}</p>
      )}
      <Body
        ins={ins}
        swapped={swapped}
        view={viewFor(props.view, offered)}
        offered={offered}
        bars={history ? detail(history, id) : null}
        now={now}
        phone={phone}
        full={full}
        onFull={toggleFull}
        text={text}
      />
    </div>
  );
}

interface BodyProps {
  ins: Instrument;
  swapped: boolean; // ins is; the bars are not yet
  view: ViewDefinition;
  offered: readonly ViewDefinition[];
  bars: DetailState | null; // null: no source of bars is configured
  now: number;
  phone: boolean;
  full: boolean; // the chart fills a phone's screen
  onFull: () => void;
  text: Catalog;
}

const initial: Settings = { range: "1Y", weekly: false, style: "candles", overlays: {} };

// shownRange is the chosen range, or the nearest one that can be shown:
// some views need bars, and without bars only the quote's line is left.
function shownRange(range: Settings["range"], view: ViewDefinition, hasBars: boolean) {
  if (!hasBars) return isIntraday(range) ? range : "1D";
  return isIntraday(range) && !view.intraday ? "1M" : range;
}

function usePicture({ ins, swapped, view, bars, text }: BodyProps, s: Settings) {
  const sample = bars?.status === "ok" ? bars.sample : null;
  const days = useMemo(() => {
    const items = (sample?.data as HomedashBars | undefined)?.items ?? [];
    return sample ? withToday(swapped ? invertBars(items) : items, ins) : [];
  }, [sample, swapped, ins]);
  const { range, weekly } = s;
  // Without opens there are no candles to draw, only closes.
  const candles = useMemo(() => days.some((d) => d.open !== null), [days]);
  const style = candles ? s.style : "line";
  const overlays = s.overlays[view.id] ?? view.defaults;
  const picture = useMemo((): Picture | null => {
    if (isIntraday(range)) return view.intraday ? intradayPicture(ins, range, text) : null;
    if (!days.length) return null;
    return barsPicture({ ins, days, range, weekly, view, style, overlays, text });
  }, [ins, days, range, weekly, view, style, overlays, text]);
  return { picture, days, candles };
}

function Body(props: BodyProps) {
  const { ins, view, offered, bars, now, phone, text } = props;
  const [chosen, setChosen] = useState(initial);
  const [hover, setHover] = useState<number | null>(null);
  const settings = { ...chosen, range: shownRange(chosen.range, view, bars !== null) };
  const { picture, days, candles } = usePicture(props, settings);
  const message = bars?.status === "loading" ? text.market.loading : text.market.noBars;
  return (
    <>
      <Controls
        id={ins.id}
        view={view}
        offered={offered}
        settings={settings}
        hasBars={bars !== null}
        hasCandles={candles}
        onChange={(c) => setChosen((s) => ({ ...s, ...c }))}
        text={text}
      />
      {phone && <FullButton full={props.full} onFull={props.onFull} text={text} />}
      {picture?.spec.times.length ? (
        <>
          <Readout
            picture={picture}
            hover={hover}
            unfinished={!isIntraday(settings.range) && inProgress(ins, days, settings.weekly, now)}
            text={text}
          />
          <Chart spec={picture.spec} inside={phone} onHover={setHover} text={text} />
        </>
      ) : (
        <p className="status">{message}</p>
      )}
    </>
  );
}

// FullButton fills a phone's screen with the chart, sideways, and returns.
function FullButton({ full, onFull, text }: Pick<BodyProps, "full" | "onFull" | "text">) {
  const label = full ? text.market.exitFull : text.market.full;
  return (
    <button type="button" className="ins-full" aria-label={label} title={label} onClick={onFull}>
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d={full ? "M3 3l10 10M13 3L3 13" : "M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4"} />
      </svg>
    </button>
  );
}

// inProgress reports whether the last bar can still change.
function inProgress(ins: Instrument, days: readonly Bar[], weekly: boolean, now: number): boolean {
  const id = days.at(-1)?.id;
  const today = isoDate(now, ins.timezone);
  if (!id) return false;
  if (weekly) return weekOf(id) === weekOf(today);
  return id === today && (ins.session === null || trading(ins, now));
}

interface ReadoutProps {
  picture: Picture;
  hover: number | null;
  unfinished: boolean;
  text: Catalog;
}

// Readout is the values under the crosshair, or of the last bar.
function Readout({ picture, hover, unfinished, text }: ReadoutProps) {
  const last = picture.spec.times.length - 1;
  const i = hover !== null && hover >= 0 && hover <= last ? hover : last;
  return (
    <div className="ins-readout">
      <span>{picture.title(i)}</span>
      {unfinished && i === last && <span className="ins-unfinished">{text.market.unfinished}</span>}
      {picture.readings(i).map((r) => (
        <span key={r.label}>
          <span className={r.color ? `c-${r.color}` : "muted"}>{r.label}</span> {r.value}
        </span>
      ))}
    </div>
  );
}
