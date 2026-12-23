import { catalogs } from "../i18n/catalog";
import { Segmented } from "./Segmented";

interface Props {
  locale: string;
  onPick: (locale: string) => void;
}

const names = new Map(catalogs.map((c) => [c.locale, c.language]));

// LanguageSwitch picks one of the languages, each named in itself.
export function LanguageSwitch({ locale, onPick }: Props) {
  return (
    <Segmented
      className="language"
      options={[...names.keys()]}
      value={locale}
      onPick={onPick}
      label={(l) => names.get(l) ?? l}
    />
  );
}
