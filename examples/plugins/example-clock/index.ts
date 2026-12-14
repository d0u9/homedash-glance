import {defineWidget} from "@homedash/plugin-api";
import React from "react";

const id = "example-clock";

const clock = defineWidget({
  type: "clock",
  sizes: ["small", "medium"],
  inputs: {data: "example-clock.tick"},
  parseOptions: () => ({ok:true, value:{}}),
  Component({ inputs, text }) {
    const labels = text.plugins?.[id];
    const formatter = React.useMemo(() => new Intl.DateTimeFormat(text.locale, {
      hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC",
    }), [text.locale]);
    const tick = inputs.data?.value as {items: {at:string}[]} | undefined;
    const at = tick?.items[0]?.at;
    return React.createElement("div", null,
      React.createElement("h2", null, labels?.title),
      at ? React.createElement("time", {dateTime: at}, formatter.format(new Date(at))) : labels?.empty,
    );
  },
});

export default { id, api_version: 1, widgets: [clock] };
