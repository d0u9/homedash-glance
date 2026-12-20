import { type BindingResult, resolveBinding } from "../binding/resolve";
import type { SourceDTO } from "../data/protocol";
import type { Instrument } from "../kinds/quote";
import { type Listed, listInstruments } from "../market/quote";
import { kindData } from "../widgets/types";

export interface QuoteState {
  sources: Readonly<Record<string, SourceDTO>>;
  contracts: Readonly<Record<string, string>>; // by source
  now: number;
}

export interface QuoteList {
  input: BindingResult; // the source's freshness and error
  items: readonly Instrument[];
}

// quotes are the instruments of every quote source.
export function quotes({ sources, contracts, now }: QuoteState): Listed<QuoteList>[] {
  const lists = Object.keys(contracts)
    .filter((s) => contracts[s] === "homedash.quote")
    .map((source): QuoteList => {
      const input = resolveBinding({ source }, sources[source], now);
      return { input, items: kindData(input, "homedash.quote")?.items ?? [] };
    });
  return listInstruments(lists);
}
