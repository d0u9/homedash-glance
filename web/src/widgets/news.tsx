import { nameOf } from "../i18n/catalog";
import { ago } from "../i18n/time";
import { InputStatus } from "./InputStatus";
import { defineWidget, kindData, type WidgetProps } from "./types";

// News lists headlines with their source and age; the card clips what
// does not fit.
function News({ inputs, now, text }: WidgetProps<Record<string, never>>) {
  const input = inputs.data;
  if (!input) return null;
  const items = kindData(input, "homedash.news")?.items ?? [];
  return (
    <div className="news">
      {items.map((n) => (
        <div key={n.id} className="news-item">
          {n.url ? (
            <a href={n.url} target="_blank" rel="noopener noreferrer">
              {n.title}
            </a>
          ) : (
            <span>{n.title}</span>
          )}
          <span className="muted small">
            {nameOf(n.source, text)}
            {n.published_at && ` · ${ago(n.published_at, now, text.locale)}`}
          </span>
        </div>
      ))}
      <InputStatus input={input} text={text} />
    </div>
  );
}

export const news = defineWidget({
  type: "news",
  sizes: ["medium", "large", "xlarge"],
  inputs: { data: "homedash.news" },
  parseOptions: () => ({ ok: true, value: {} }),
  Component: News,
});
