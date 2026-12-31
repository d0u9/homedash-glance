import { expect, it } from "vitest";
import { where } from "./ScrollList";

it("tells where a list is scrolled to", () => {
  const at = (scrollTop: number, scrollHeight = 300) =>
    where({ scrollTop, scrollHeight, clientHeight: 100 } as HTMLElement);
  expect(at(0, 100)).toBe("fits");
  expect(at(0, 102)).toBe("fits");
  expect(at(0)).toBe("start");
  expect(at(50)).toBe("middle");
  expect(at(198)).toBe("end");
  expect(at(200)).toBe("end");
});

it("fits again once the rows need no more than the list and its button's line", () => {
  const list = { scrollTop: 0, scrollHeight: 120, clientHeight: 100 } as HTMLElement;
  expect(where(list)).toBe("start");
  expect(where(list, 24)).toBe("fits");
});
