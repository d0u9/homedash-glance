// A box by its centre, in pixels.
export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Area {
  width: number;
  height: number;
}

const gap = 2; // kept between two boxes, in pixels
const rounds = 100;
const settled = 0.01; // overlap too small to see

const clamp = (v: number, half: number, max: number) => Math.max(half, Math.min(max - half, v));

// separate pushes two overlapping boxes apart, half each, along the axis
// that needs the shorter move. It reports whether they overlapped.
function separate(a: Box, b: Box): boolean {
  const dx = b.left - a.left;
  const dy = b.top - a.top;
  const x = (a.width + b.width) / 2 + gap - Math.abs(dx);
  const y = (a.height + b.height) / 2 + gap - Math.abs(dy);
  if (x <= settled || y <= settled) return false;
  if (x < y) {
    const move = (dx < 0 ? -x : x) / 2;
    a.left -= move;
    b.left += move;
  } else {
    const move = (dy < 0 ? -y : y) / 2;
    a.top -= move;
    b.top += move;
  }
  return true;
}

// spread moves boxes just enough that none overlap, keeping them inside
// area. Boxes that overlap nothing stay where they are. Without room for
// all, some overlap remains.
// ponytail: every pair each round, fine for dozens of markers; a grid if a
// plan ever holds hundreds.
export function spread(boxes: readonly Box[], area: Area): Box[] {
  const out = boxes.map((b) => ({ ...b }));
  for (let round = 0; round < rounds; round++) {
    let moved = false;
    out.forEach((a, i) => {
      for (const b of out.slice(i + 1)) {
        if (!separate(a, b)) continue;
        moved = true;
        for (const box of [a, b]) {
          box.left = clamp(box.left, box.width / 2, area.width);
          box.top = clamp(box.top, box.height / 2, area.height);
        }
      }
    });
    if (!moved) break;
  }
  return out;
}
