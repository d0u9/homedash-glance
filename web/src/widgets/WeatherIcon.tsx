import type { ReactNode } from "react";
import { wmo } from "./weather";

// Line icons for the WMO groups, drawn in the text colour on a 24-unit grid.
const sun = <circle className="wx-sun" cx="12" cy="12" r="4" />;
const rays = (
  <path
    className="wx-sun"
    d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"
  />
);
const cloud = <path d="M7 19h10a4 4 0 0 0 .4-8 6 6 0 0 0-11.6 1.2A3.4 3.4 0 0 0 7 19z" />;
const highCloud = <path d="M7 15h10a4 4 0 0 0 .4-8 6 6 0 0 0-11.6 1.2A3.4 3.4 0 0 0 7 15z" />;
const peek = (
  <g className="wx-sun">
    <path d="M9.5 6.2A3.5 3.5 0 0 0 5.2 9.6" />
    <path d="M6 2.5v1.2M2.5 6h1.2M3.5 3.5l.9.9M10.5 3.5l-.9.9" />
  </g>
);
const drops = <path className="wx-fall" d="M9 18l-.6 1.6M13 18l-.6 1.6M17 18l-.6 1.6" />;
const rain = <path className="wx-fall" d="M9 18l-1.2 3M13 18l-1.2 3M17 18l-1.2 3" />;
const flakes = (
  <path className="wx-fall" d="M9 19.5h.01M13 19.5h.01M17 19.5h.01M11 21.5h.01M15 21.5h.01" />
);

const SHAPES: Record<string, ReactNode> = {
  clear: (
    <>
      {sun}
      {rays}
    </>
  ),
  mainlyClear: (
    <>
      {peek}
      {cloud}
    </>
  ),
  partlyCloudy: (
    <>
      {peek}
      {cloud}
    </>
  ),
  overcast: cloud,
  fog: <path d="M4 9h16M6 13h12M4 17h16" />,
  drizzle: (
    <>
      {highCloud}
      {drops}
    </>
  ),
  rain: (
    <>
      {highCloud}
      {rain}
    </>
  ),
  showers: (
    <>
      {peek}
      {highCloud}
      {rain}
    </>
  ),
  snow: (
    <>
      {highCloud}
      {flakes}
    </>
  ),
  snowShowers: (
    <>
      {peek}
      {highCloud}
      {flakes}
    </>
  ),
  thunderstorm: (
    <>
      {highCloud}
      <path d="M13 15l-2.5 3.5h3L11 22" />
    </>
  ),
  unknown: <path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5h.01" />,
};

// WeatherIcon draws a WMO code's group as a line icon, 1em square.
export function WeatherIcon({ code }: { code: number | null }) {
  return (
    <svg
      className="wx-ico"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {SHAPES[wmo(code).group]}
    </svg>
  );
}
