import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import type { BindingSpec } from "../config/types";
import { en } from "../i18n/en";
import { builtins } from "./registry";
import { WidgetHost } from "./WidgetHost";

const area = "1 / 1";

function render(binding: BindingSpec, type = "calendar", contract = "homedash.calendar") {
  const spec = {
    type,
    size: "large" as const,
    bindings: { [type === "json" ? "value" : "data"]: binding },
  };
  return renderToStaticMarkup(
    <WidgetHost
      registry={builtins()}
      area={area}
      spec={spec}
      text={en}
      now={0}
      detail={() => ({ status: "loading" })}
      detailOf={() => undefined}
      sources={{}}
      contracts={{ s: contract }}
    />,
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

it("rejects a wrong kind before rendering a plugin widget", () => {
  const registry = builtins();
  const type = "example-clock.clock";
  registry.set(type, {
    type,
    inputs: { data: "example-clock.tick" },
    sizes: ["small"],
    optional: [],
    render: () => {
      throw Error("must not render");
    },
  });
  expect(
    renderToStaticMarkup(
      <WidgetHost
        registry={registry}
        area={area}
        spec={{ type, size: "small", bindings: { data: { source: "s" } } }}
        text={en}
        now={0}
        detail={() => ({ status: "loading" })}
        detailOf={() => undefined}
        sources={{}}
        contracts={{ s: "homedash.weather" }}
      />,
    ),
  ).toContain("config-error");
});

it("renders a widget whose optional input is unbound", () => {
  const registry = builtins();
  registry.set("x.two", {
    type: "x.two",
    inputs: { data: null, extra: null },
    sizes: ["small"],
    optional: ["extra"],
    render: (_, inputs) => ({ ok: true, value: <span>{Object.keys(inputs).join(",")}</span> }),
  });
  const html = (bindings: Record<string, { source: string }>) =>
    renderToStaticMarkup(
      <WidgetHost
        registry={registry}
        area={area}
        spec={{ type: "x.two", size: "small", bindings }}
        text={en}
        now={0}
        detail={() => ({ status: "loading" })}
        detailOf={() => undefined}
        sources={{}}
        contracts={{}}
      />,
    );
  expect(html({ data: { source: "s" } })).toContain("<span>data</span>");
  expect(html({ extra: { source: "s" } })).toContain("config-error");
});
