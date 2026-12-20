import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import sample from "../../../examples/demo/assets/tick.json";
import zh from "../../../examples/plugins/example-clock/locales/zh-CN.json";
import manifest from "../../../examples/plugins/example-clock/plugin.json";
import { Dashboard } from "../dashboard/Dashboard";
import { register } from "./loader";

it("renders the file sample through the built example module and host", async () => {
  const modules = import.meta.glob<{ default: unknown }>("../../../examples/plugins/*/index.js");
  const load = modules["../../../examples/plugins/example-clock/index.js"];
  if (!load) throw Error("missing plugin");
  const state = await register(
    [{ ...manifest, entry: "/plugins/example-clock/index.js", locales: ["zh-CN"] }],
    "https://dash.example.test",
    async () => (await load()).default,
    async () => zh,
  );
  const html = renderToStaticMarkup(
    <Dashboard
      registry={state.widgets}
      text={state.catalog("zh-CN")}
      serverNow={0}
      detail={() => ({ status: "loading" })}
      detailOf={() => undefined}
      phone={false}
      place={{ page: { current: 0 }, reading: { current: null } }}
      spec={{
        idle_return: 0,
        pages: [
          {
            widgets: [
              {
                type: "example-clock.clock",
                size: "small",
                bindings: { data: { source: "clock" } },
              },
            ],
          },
        ],
      }}
      contracts={{ clock: "example-clock.tick" }}
      sources={{
        clock: { sample: { data: sample, received_at: sample.items[0]?.at ?? "" }, error: null },
      }}
    />,
  );
  expect(html).toContain(zh.title);
  expect(html).toContain("09:41");
});
