import { expect, test } from "vitest";
import { badLimits, viewFor, viewsFor } from "./registry";

const ids = (...args: Parameters<typeof viewsFor>) => viewsFor(...args).map((v) => v.id);

test("a view is offered for the categories markets.views names, or for all", () => {
  expect(ids("currency")).toEqual(["price", "elder"]);
  expect(ids("stock", { elder: ["stock"] })).toEqual(["price", "elder"]);
  expect(ids("currency", { elder: ["stock"] })).toEqual(["price"]);
  expect(ids("stock", { elder: [] })).toEqual(["price"]);
});

test("an address naming a view that is not offered opens the default", () => {
  const offered = viewsFor("currency", { elder: ["stock"] });
  expect(viewFor("elder", offered).id).toBe("price");
  expect(viewFor("elder", viewsFor("stock")).id).toBe("elder");
});

test("the default view stays, and a limit on it or on an unknown view is reported", () => {
  expect(ids("stock", { price: [] })).toContain("price");
  expect(badLimits({ price: [], eldr: ["stock"], elder: ["stock"] })).toEqual(["price", "eldr"]);
});
