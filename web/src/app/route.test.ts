import { expect, test } from "vitest";
import { instrumentHref, marketsHref, parseRoute } from "./route";

test("the list of instruments has its own address", () => {
  expect(parseRoute(marketsHref)).toEqual({ page: "markets" });
});

test("an instrument's address reads back as written", () => {
  expect(parseRoute(instrumentHref("aaa"))).toEqual({ page: "instrument", id: "aaa", view: null });
  expect(parseRoute(instrumentHref("usd-aud", "elder"))).toEqual({
    page: "instrument",
    id: "usd-aud",
    view: "elder",
  });
});

test.each(["", "#/", "#/nope", "#/markets/A%20b", "#/markets/a/b/c"])(
  "%s is the dashboard",
  (h) => {
    expect(parseRoute(h)).toEqual({ page: "dashboard" });
  },
);
