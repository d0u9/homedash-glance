import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { en } from "../i18n/en";
import { defineWidget } from "./index";
import Shared, { useState } from "./react";

it("shares React and the hook dispatcher with the host", () => {
  expect(Shared).toBe(React);
  const widget = defineWidget({
    type: "example",
    inputs: {},
    parseOptions: () => ({ ok: true, value: {} }),
    Component() {
      const [value] = useState(7);
      return <span>{value}</span>;
    },
  });
  const rendered = widget.render({}, {}, { text: en, now: 0 });
  expect(rendered.ok && renderToStaticMarkup(rendered.value)).toBe("<span>7</span>");
});
