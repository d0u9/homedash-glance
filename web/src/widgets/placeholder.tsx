import { defineWidget, type WidgetProps } from "./types";

// Building is a line drawing of a traffic cone before stacked blocks, in
// the card's muted ink with the accent on the cone's band.
function Building() {
  return (
    <svg className="placeholder-art" viewBox="0 0 120 96" aria-hidden="true">
      <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
        <rect x="14" y="54" width="34" height="30" rx="4" />
        <rect x="52" y="54" width="34" height="30" rx="4" />
        <rect x="33" y="22" width="34" height="30" rx="4" strokeDasharray="5 4" />
        <path d="M96 40 L106 84 H86 Z" />
        <path d="M82 84 H110" strokeLinecap="round" />
      </g>
      <path d="M92.6 55 H99.4 L101.2 63 H90.8 Z" className="placeholder-band" />
    </svg>
  );
}

// Placeholder holds a card's place while what it will show is being
// built. It takes no input.
function Placeholder({ text }: WidgetProps<Record<string, never>>) {
  return (
    <div className="placeholder">
      <Building />
      <p className="muted">{text.placeholder.building}</p>
    </div>
  );
}

export const placeholder = defineWidget({
  type: "placeholder",
  sizes: ["small", "medium", "large", "xlarge"],
  inputs: {},
  parseOptions: () => ({ ok: true, value: {} }),
  Component: Placeholder,
});
