import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { catalogs } from "../i18n/catalog";
import { LanguageSwitch } from "./LanguageSwitch";

test.each(catalogs)("$locale is marked among the languages, each named in itself", (c) => {
  const html = renderToStaticMarkup(<LanguageSwitch locale={c.locale} onPick={() => {}} />);
  for (const { language } of catalogs) expect(html).toContain(`>${language}</button>`);
  expect(html).toContain(`aria-pressed="true">${c.language}</button>`);
  expect(html.match(/aria-pressed="true"/g)).toHaveLength(1);
});
