import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const read = (name: string) =>
  readFileSync(new URL(name, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

const named = /:root \{[\s\S]*?\n *\}/g;
const page = read("./app.css");
const phone = read("./phone.css");
const rules = page.replace(named, "") + phone;

// strays are the values, by property, that are not made of the names in :root.
function strays(css: string): string[] {
  return [...css.matchAll(/(?<=[{;]\s*)([a-z-]+):\s*([^;{}]*);/g)].flatMap(([, property, value]) =>
    checks.some(([of, allowed]) => of.test(property ?? "") && !allowed.test(value ?? ""))
      ? [`${property}: ${value}`]
      : [],
  );
}

// A colour: names, mixes of them, and the words and lengths a shorthand has beside it. White
// on a colour and the black of a mask are the same in both themes.
const colour =
  /^(?:(?:color-mix\(in srgb, (?:var\(--[\w-]+\)|\d+%|transparent|[, ])+\)|var\(--[\w-]+\)|rgba\(255, 255, 255, [\d.]+\)|#fff|#000|none|inherit|transparent|currentColor|solid|inset|-?[\d.]+(?:px)?)[, ]*)+$/;
const checks: readonly (readonly [RegExp, RegExp])[] = [
  [/^(color|fill|stroke|background(-color)?|box-shadow|outline(-color)?)$/, colour],
  [/^border(-(top|right|bottom|left))?(-color)?$/, colour],
  [/^font-size$/, /^(var\(--fs-(s|m|l|xl|lead|fine)\)|inherit)$/],
  [/^font$/, /^inherit$/],
  [/^border-.*radius$/, /^(var\(--r-\w+\)|calc\(var\(--r-\w+\) \+ 2px\)|50%|inherit)$/],
  // How long something waits is its own matter, not how long it moves.
  [/^(animation|transition)(-duration)?$/, /^(?!.*(?<![\w-])[\d.]+m?s\b)(?!.*\binfinite\b)/s],
  [/^animation-iteration-count$/, /^\d+$/],
];

it("takes colours, sizes of type, corners and lengths of a movement from :root", () => {
  expect(strays(rules)).toEqual([]);
});

// The two sizes that only these rules may use, for whatever property. The user grants an
// exemption; no other rule gets one because its text would look better.
const exempt = [
  "--fs-fine .server-note",
  "--fs-fine .server-share small", // the unit of a number
  "--fs-fine .server-tag",
  "--fs-lead .server-list .server-name .sensor-name",
];

// rareUses are the rules that take one of the two sizes, in any way.
const rareUses = (css: string) =>
  [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)]
    .flatMap(([, selector = "", body = ""]) =>
      [...new Set(body.match(/--fs-(?:lead|fine)\b/g))].map(
        (size) => `${size} ${selector.trim().replace(/\s+/g, " ")}`,
      ),
    )
    .sort();

it("keeps the two rare sizes of type to the rules that are exempt", () => {
  // The phone's own sizes are the one place outside :root that sets them.
  const used = rareUses(rules).filter((use) => !/^--fs-\w+ \.phone$/.test(use));
  expect(used).toEqual(exempt);
  expect(
    rareUses(".a, .b { --mine: var(--fs-fine); } @media print { .c { top: var(--fs-lead); } }"),
  ).toEqual(["--fs-fine .a, .b", "--fs-lead .c"]);
});

it("keeps them out of the components", () => {
  const src = new URL("..", import.meta.url);
  const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter(
    (f) => /\.tsx?$/.test(f) && !f.includes(".test."),
  );
  expect(
    files.filter((f) => /--fs-(?:lead|fine)\b/.test(readFileSync(new URL(f, src), "utf8"))),
  ).toEqual([]);
});

it("sees a value of a rule's own however it is written", () => {
  const own = [
    "color: tomato;",
    "color: #123456;",
    "background: rgb(1, 2, 3);",
    "border-left: 1px solid red;",
    "box-shadow: 0 1px 2px hsl(0, 0%, 0%);",
    "font-size: 17px;",
    "font: 17px serif;",
    "border-top-left-radius: 7px;",
    "transition: color 9s;",
    "transition-duration: 200ms;",
    "animation: turn var(--slow) infinite;",
    "animation-iteration-count: infinite;",
  ];
  expect(own.filter((v) => strays(`.a { ${v} }`).length === 0)).toEqual([]);
});

// inline is what a component's own style writes out in place of a name.
const inline = (tsx: string) =>
  [...tsx.matchAll(/style=\{\{[\s\S]*?\}\}/g)]
    .map(([style]) => style)
    .filter((style) =>
      /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(|\bround [\d.]|(Radius|fontSize): *["`\d]|[\d.]m?s\b/i.test(
        style,
      ),
    );

it("takes them from :root in the components too", () => {
  const src = new URL("..", import.meta.url);
  const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter(
    (f) => f.endsWith(".tsx") && !f.includes(".test."),
  );
  expect(files.length).toBeGreaterThan(10);
  expect(files.flatMap((f) => inline(readFileSync(new URL(f, src), "utf8")))).toEqual([]);
  const own = [
    "round 2px)` }}",
    'color: "#123456" }}',
    "borderRadius: 4 }}",
    'transition: "top 1s" }}',
  ];
  expect(own.filter((v) => inline(`<i style={{ ${v} />`).length === 0)).toEqual([]);
});

it("lets the phone set other sizes, but no other names", () => {
  const names = (css: string) => [...css.matchAll(/(--(?:fs|r)-\w+):/g)].map((m) => m[1]);
  const known = new Set(names(page));
  expect(names(phone).filter((n) => !known.has(n))).toEqual([]);
});
