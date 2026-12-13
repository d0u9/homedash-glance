import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { BindingSpec } from "../config/types";
import { en } from "../i18n/en";
import { WidgetHost } from "./WidgetHost";

function render(binding: BindingSpec, type = "calendar", contract = "homedash.calendar") {
  const spec = { type, bindings: { [type === "json" ? "value" : "data"]: binding } };
  return renderToStaticMarkup(
    <WidgetHost spec={spec} text={en} now={0} sources={{}} contracts={{ s: contract }} />,
  );
}

it("requires the complete declared kind only for typed inputs", () => {
  expect(render({ source: "s" }, "calendar", "homedash.quote")).toContain("config-error");
  expect(render({ source: "s", path: "" })).not.toContain("config-error");
  for (const binding of [
    { source: "s", path: "/items" },
    { source: "s", transforms: [{ type: "number" }] },
  ]) {
    expect(render(binding)).toContain("config-error");
    expect(render(binding, "json")).not.toContain("config-error");
  }
});
