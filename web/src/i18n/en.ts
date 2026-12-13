import type { Catalog } from "./catalog";

export const en: Catalog = {
  locale: "en",
  connecting: "Connecting…",
  reconnecting: "Reconnecting…",
  disconnected: "Disconnected",
  noWidgets: "No widgets configured.",
  unknownWidget: 'Unknown widget type "{type}"',
  missingBinding: "Binding {name} is required",
  configError: "Configuration error: {message}",
  option: {
    integerRange: "options.{name} must be an integer from {min} to {max}",
    string: "options.{name} must be a string",
  },
  widgetFailed: "This widget failed to render.",
  wrongKind: "source {source} serves {contract}; this input takes {kind}",
  status: {
    noData: "no data yet",
    stale: "stale",
    missing: "no such field",
    invalid: "invalid value",
    acquisition: "update failed",
  },
};
