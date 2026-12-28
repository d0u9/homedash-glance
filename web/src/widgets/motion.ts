// scrolling is how a scroll that a press asks for moves: at once for whoever asks for less
// motion, which a style sheet cannot say of it.
export const scrolling = (): ScrollBehavior =>
  matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
