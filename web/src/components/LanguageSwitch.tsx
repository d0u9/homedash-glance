import { nextLocale } from "../i18n/catalog";

interface Props {
  locale: string;
  onPick: (locale: string) => void;
}

// LanguageSwitch offers the next language, named in that language.
export function LanguageSwitch({ locale, onPick }: Props) {
  const next = nextLocale(locale);
  const language = new Intl.Locale(next).language;
  return (
    <button type="button" className="language" lang={next} onClick={() => onPick(next)}>
      {new Intl.DisplayNames([next], { type: "language" }).of(language)}
    </button>
  );
}
