import { expect, test } from "vitest";
import { DetailStore, detailFor, detailURL } from "./details";

const hour = 60 * 60 * 1000;
const sample = { data: { items: [] }, received_at: "2030-01-01T00:00:00Z" };

test("a read fetches once, then serves the result and refreshes after an hour", async () => {
  let now = 0;
  const asked: string[] = [];
  const store = new DetailStore(
    async (url) => {
      asked.push(url);
      return new Response(JSON.stringify({ sample, error: null }));
    },
    () => now,
    () => hour,
  );
  let changes = 0;
  store.subscribe(() => changes++);
  expect(store.read("bars", "aaa")).toEqual({ status: "loading" });
  store.read("bars", "aaa");
  await new Promise((r) => setTimeout(r));
  expect(store.read("bars", "aaa")).toEqual({ status: "ok", sample });
  expect(asked).toEqual([detailURL("bars", "aaa")]);
  expect(changes).toBe(1);
  now = 2 * 60 * 60 * 1000;
  expect(store.read("bars", "aaa")).toEqual({ status: "ok", sample });
  expect(asked).toHaveLength(2);
});

test("a failed refresh keeps the data", async () => {
  let now = 0;
  let fail = false;
  const store = new DetailStore(
    async () => {
      if (fail) throw new Error("offline");
      return new Response(JSON.stringify({ sample, error: null }));
    },
    () => now,
    () => hour,
  );
  store.read("bars", "aaa");
  await new Promise((r) => setTimeout(r));
  fail = true;
  now = 2 * 60 * 60 * 1000;
  store.read("bars", "aaa");
  await new Promise((r) => setTimeout(r));
  expect(store.read("bars", "aaa")).toEqual({ status: "ok", sample });
});

test("each detail refreshes as configured; a failure is retried within the hour", async () => {
  let now = 0;
  let fail = false;
  const asked: string[] = [];
  const store = new DetailStore(
    async (url) => {
      asked.push(url);
      if (fail) throw new Error("offline");
      return new Response(JSON.stringify({ sample, error: null }));
    },
    () => now,
    (name) => (name === "ticks" ? hour / 12 : 24 * hour),
  );
  const readAt = async (at: number) => {
    now = at;
    asked.length = 0;
    store.read("ticks", "aaa");
    store.read("bars", "aaa");
    await new Promise((r) => setTimeout(r));
    return [...asked];
  };
  const ticks = detailURL("ticks", "aaa");
  const bars = detailURL("bars", "aaa");
  expect(await readAt(0)).toEqual([ticks, bars]);
  expect(await readAt(hour / 6)).toEqual([ticks]);
  fail = true;
  expect(await readAt(25 * hour)).toEqual([ticks, bars]);
  fail = false;
  expect(await readAt(26.5 * hour)).toEqual([ticks, bars]);
  expect(await readAt(28 * hour)).toEqual([ticks]);
});

test("a source has its own detail of a contract, else the one that is for any", () => {
  const details = {
    rooms: { contract: "homedash.past", source: "sensors", refresh: 1 },
    others: { contract: "homedash.past", refresh: 1 },
    bars: { contract: "homedash.bars", source: "quotes", refresh: 1 },
  };
  expect(detailFor(details, "homedash.past", "sensors")).toBe("rooms");
  expect(detailFor(details, "homedash.past", "machines")).toBe("others");
  expect(detailFor(details, "homedash.past")).toBe("others");
  expect(detailFor(details, "homedash.bars")).toBeUndefined();
  expect(detailFor(details, "homedash.bars", "sensors")).toBeUndefined();
});
