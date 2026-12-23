import { SwapButton } from "../components/SwapButton";
import "./markets.css";
import { useRef } from "react";
import { dashboardHref, instrumentHref } from "../app/route";
import { type Reading, useReading } from "../app/scroll";
import type { BindingResult } from "../binding/resolve";
import { LineChart } from "../chart/LineChart";
import { LanguageSwitch } from "../components/LanguageSwitch";
import { OpenMark } from "../components/OpenMark";
import { type Catalog, fill } from "../i18n/catalog";
import type { Instrument } from "../kinds/quote";
import { formatPrice, formatVolume } from "../market/format";
import { changePct, type Group, groupOf, groups, trading } from "../market/quote";
import { seriesPoints } from "../market/range";
import { InputStatus } from "../widgets/InputStatus";
import { moment } from "./drawing";
import { type QuoteState, quotes } from "./quotes";
import { Change, Session } from "./Summary";
import { code, type Swaps, useShown } from "./swaps";

interface Props extends QuoteState {
  phone: boolean;
  text: Catalog;
  swaps: Swaps;
  onLocale: (locale: string) => void;
  // place is where the reader left the list, kept while an instrument is open.
  place: { current: Reading | null };
}

const phoneGroups: readonly Group[] = ["rates", "stocks", "others"];

// MarketsPage lists every instrument, by group, as a card that opens its page.
export function MarketsPage({ phone, text, swaps, onLocale, place, ...state }: Props) {
  const listed = quotes(state);
  const el = useRef<HTMLDivElement>(null);
  const onScroll = useReading(el, place, ".mks-card");
  return (
    <div ref={el} className="ins mks" onScroll={onScroll}>
      <header className="ins-head">
        <a href={dashboardHref}>{text.market.back}</a>
        <h1>{text.market.markets}</h1>
        <LanguageSwitch locale={text.locale} onPick={onLocale} />
      </header>
      {listed.length === 0 && <p className="status">{text.status.noData}</p>}
      {(phone ? phoneGroups : groups).map((group) => {
        const members = listed.filter(({ ins }) => groupOf(ins) === group);
        if (!members.length) return null;
        return (
          <section key={group}>
            <h2>{text.market[group]}</h2>
            <div className="mks-cards">
              {members.map(({ ins, list }) => (
                <Card
                  key={ins.id}
                  ins={ins}
                  input={list.input}
                  swaps={swaps}
                  now={state.now}
                  phone={phone}
                  text={text}
                />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

interface CardProps {
  ins: Instrument;
  input: BindingResult;
  swaps: Swaps;
  now: number;
  phone: boolean; // a short row, marked as on the dashboard
  text: Catalog;
}

function Card({ ins: quoted, input, swaps, now, phone, text }: CardProps) {
  const ins = useShown(quoted, swaps.has(quoted.id));
  const { session } = ins;
  const facts = [
    [text.market.previousClose, formatPrice(ins.previous_close, text.locale)],
    ...(ins.day_volume === null
      ? []
      : [[text.market.volume, formatVolume(ins.day_volume, text.locale)]]),
  ];
  return (
    <div className="mks-card" data-card={ins.id}>
      <div className="mks-row">
        <span className="mks-name">
          <a href={instrumentHref(ins.id)}>{ins.name}</a> <span className="muted">{code(ins)}</span>
        </span>
        <span className="mks-state muted">
          <InputStatus input={input} text={text} />
          {!phone && <Session ins={ins} now={now} text={text} />}
          {phone && !ins.pair && <OpenMark open={trading(ins, now)} text={text} />}
          {ins.pair && <SwapButton onSwap={() => swaps.toggle(ins.id)} text={text} />}
        </span>
      </div>
      <div className="mks-row">
        <span className="mks-price">{formatPrice(ins.price, text.locale)}</span>
        <Change ins={ins} text={text} />
      </div>
      <LineChart
        className={`spark ${(changePct(ins) ?? 0) >= 0 ? "up" : "down"}`}
        lines={[{ points: seriesPoints(ins.spark) }]}
        base={ins.previous_close ?? undefined}
        span={session ? [Date.parse(session.start), Date.parse(session.end)] : undefined}
        exact={!phone} // a row's chart is too small for every point
      />
      <Band label={text.market.day} low={ins.day_low} high={ins.day_high} ins={ins} text={text} />
      <Band label={text.market.year} low={ins.low_52w} high={ins.high_52w} ins={ins} text={text} />
      <div className="mks-row mks-small muted">
        {facts.map(([label, value]) => (
          <span key={label}>
            {label} {value}
          </span>
        ))}
      </div>
      <div className="mks-small muted">
        {ins.as_of && fill(text.market.asOf, { t: moment(ins.as_of, ins, text.locale) })}
      </div>
    </div>
  );
}

interface BandProps {
  label: string;
  low: number | null;
  high: number | null;
  ins: Instrument;
  text: Catalog;
}

// bandPosition is where price lies between low and high in percent, kept
// within them; null when one is unknown or there is no distance.
export function bandPosition(
  price: number | null,
  low: number | null,
  high: number | null,
): number | null {
  if (price === null || low === null || high === null || high <= low) return null;
  return Math.min(100, Math.max(0, ((price - low) / (high - low)) * 100));
}

// Band marks the price between a low and a high.
function Band({ label, low, high, ins, text }: BandProps) {
  const at = bandPosition(ins.price, low, high);
  return (
    <div className="mks-band mks-small">
      <span className="muted">{label}</span>
      <span>{formatPrice(low, text.locale)}</span>
      <span className="mks-track">{at !== null && <i style={{ left: `${at}%` }} />}</span>
      <span>{formatPrice(high, text.locale)}</span>
    </div>
  );
}
