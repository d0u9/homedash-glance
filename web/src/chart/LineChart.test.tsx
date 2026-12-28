import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { LineChart } from "./LineChart";

const colors = [
  { at: 0, color: "blue" },
  { at: 10, color: "green" },
  { at: 40, color: "red" },
];
const chart = (from: number, to: number) =>
  renderToStaticMarkup(
    <LineChart
      colors={colors}
      lines={[
        {
          points: [
            [0, from],
            [1, to],
          ],
        },
      ]}
    />,
  );

it("gives a value the same colour whatever the chart's own range is", () => {
  // The plot has 0 to 100 from the top, with 4 left free at either end.
  const ends = (html: string) =>
    [/y1="([^"]*)"/, /y2="([^"]*)"/].map((r) => Number(r.exec(html)?.[1]));
  expect(ends(chart(0, 40))).toEqual([96, 4]);
  // A chart of 0 to 20 shows the lower half of the scale: 40 is as far above its top.
  expect(ends(chart(0, 20))).toEqual([96, -88]);
  const offsets = [...chart(0, 20).matchAll(/offset="([^"]*)"/g)].map((m) => m[1]);
  expect(offsets).toEqual(["0", "0.25", "1"]);
});

it("draws a line in the chart's own colour without a scale", () => {
  const html = renderToStaticMarkup(
    <LineChart
      lines={[
        {
          points: [
            [0, 1],
            [1, 2],
          ],
        },
      ]}
    />,
  );
  expect(html).not.toContain("linearGradient");
  expect(html).not.toContain("url(");
});

it("draws a band between two lines with the lines' gaps, and marks the last known point", () => {
  const run = (d: number) =>
    [
      [0, 10 + d],
      [1, 20 + d],
      [2, null],
      [3, 20 + d],
      [4, 30 + d],
      [5, null],
    ] as const;
  const html = renderToStaticMarkup(
    <LineChart
      colors={colors}
      dot
      lines={[{ points: run(0) }]}
      band={{ low: run(-10), high: run(10) }}
      levels={[{ y: 20, text: "20°" }]}
      values={[{ x: 4, y: 40, text: "top" }]}
    />,
  );
  const band = [...html.matchAll(/class="chart-band"[^>]* d="([^"]*)"/g)].map((m) => m[1]);
  expect(band).toHaveLength(2);
  expect(band.every((d) => d?.endsWith("Z") && d.split("M").length === 2)).toBe(true);
  // The range takes the band in: 0 to 40, whose middle is the level at 20.
  expect(html).toMatch(/class="chart-level"[^>]*y1="59"/);
  expect(html).toContain('class="chart-dot" style="left:100%');
});
