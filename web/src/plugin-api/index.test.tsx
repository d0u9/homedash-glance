import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import schema from "../../../contracts/plugin/schema.json";
import { en } from "../i18n/en";
import * as api from "./index";
import { defineWidget } from "./index";
import Shared, * as shared from "./react";
import { useState } from "./react";

it("shares React and the hook dispatcher with the host", () => {
  expect(Shared).toBe(React);
  const widget = defineWidget({
    type: "example",
    inputs: {},
    sizes: ["small"],
    parseOptions: () => ({ ok: true, value: {} }),
    Component() {
      const [value] = useState(7);
      return <span>{value}</span>;
    },
  });
  const rendered = widget.render(
    {},
    {},
    {
      text: en,
      now: 0,
      size: "small",
      detail: () => ({ status: "loading" }),
      detailOf: () => undefined,
    },
  );
  expect(rendered.ok && renderToStaticMarkup(rendered.value)).toBe("<span>7</span>");
});

it("exposes exactly the contracted host runtime", () => {
  expect(Object.keys(api)).toEqual(schema.$defs.host.properties.runtime.const);
});

// A React upgrade that adds or drops an export fails here until react.ts
// re-exports it or this list withholds it on purpose.
const withheld = [
  "ViewTransition",
  "act",
  "addTransitionType",
  "cache",
  "cacheSignal",
  "captureOwnerStack",
];
it("re-exports every public React export except the withheld ones", () => {
  const exported = Object.keys(shared).filter((k) => k !== "default");
  const expected = Object.keys(React).filter(
    (k) => !k.startsWith("__") && !k.startsWith("unstable_") && !withheld.includes(k),
  );
  expect(exported.sort()).toEqual(expected.sort());
});
