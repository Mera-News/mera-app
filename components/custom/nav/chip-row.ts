// Explore's chip row maths, pure and worklet-safe: how much of a chip the
// edge fade lets through, and how far a selection scrolls the row.

/** The row's inset at both ends (the page side inset). */
export const CHIP_ROW_INSET = 14;
/** The gap between chips. */
export const CHIP_GAP = 8;
/** How much of the next chip a longest chip leaves showing. */
const NEXT_CHIP_PEEK = 48;

/** The widest a chip may be in a row `viewport` wide: whole in view, with the next one showing. */
export function chipMaxWidth(viewport: number): number {
  return viewport - CHIP_ROW_INSET - CHIP_GAP - NEXT_CHIP_PEEK;
}
/** A chip the viewport edge cuts is never fainter than this. */
export const CHIP_MIN_OPACITY = 0.35;

/**
 * A chip's opacity from its on-screen edges: 1 while the viewport shows all
 * of it, then the visible share of its width, never below the floor. Only a
 * chip the edge actually cuts fades; one fully in view never does.
 */
export function chipOpacity(left: number, width: number, viewport: number): number {
  'worklet';
  if (width <= 0 || viewport <= 0) return 1;
  const visible = Math.min(left + width, viewport) - Math.max(left, 0);
  if (visible >= width) return 1;
  return Math.max(CHIP_MIN_OPACITY, visible / width);
}

/**
 * The scroll offset that just reveals a chip at content `x` (with its inset
 * of room), or null when it is already fully in view: a selection never
 * moves a row that already shows it.
 */
export function revealOffset(
  x: number,
  width: number,
  scrollX: number,
  viewport: number,
  contentWidth: number,
): number | null {
  const max = Math.max(0, contentWidth - viewport);
  let target = scrollX;
  if (x - CHIP_ROW_INSET < scrollX) target = x - CHIP_ROW_INSET;
  else if (x + width + CHIP_ROW_INSET > scrollX + viewport) target = x + width + CHIP_ROW_INSET - viewport;
  target = Math.min(max, Math.max(0, target));
  return target === scrollX ? null : target;
}

/** A hold this long lifts a chip and shows × on the row. */
export const LONG_PRESS_MS = 400;
/** A held chip's finger this close to the row's edge, having moved toward it, scrolls the row. */
const EDGE_ZONE = 48;
const EDGE_MOVE = 8;

/** A chip's place in the row's content, physical (x from the left in either direction). */
export interface ChipFrame {
  readonly x: number;
  readonly width: number;
}

/** The chip at content `x`, or -1. */
export function chipAt(frames: readonly ChipFrame[], x: number): number {
  'worklet';
  return frames.findIndex((f) => x >= f.x && x <= f.x + f.width);
}

/**
 * Where the chip lifted from `from` goes after moving `dx`: past every neighbour its front edge covers
 * half of. `frames` are the places at the lift, in reading order, so the answer never flickers while the
 * others make room.
 */
export function dropIndex(frames: readonly ChipFrame[], from: number, dx: number, rtl: boolean): number {
  'worklet';
  const left = frames[from].x + dx;
  const right = left + frames[from].width;
  let to = 0;
  frames.forEach((f, i) => {
    if (i === from) return;
    const middle = f.x + f.width / 2;
    const isLeft = f.x < frames[from].x ? middle <= left : middle < right;
    if (isLeft !== rtl) to += 1;
  });
  return to;
}

/** The x the chip from `from` has once the row is drawn with it at `to`. */
export function landingX(frames: readonly ChipFrame[], from: number, to: number, rtl: boolean): number {
  'worklet';
  const slot = frames[to];
  return to > from !== rtl ? slot.x + slot.width - frames[from].width : slot.x;
}

/** Which way a held chip scrolls the row: 1 right, -1 left, 0 not. `at` is the finger inside the row. */
export function edgeDirection(at: number, moved: number, viewport: number): number {
  'worklet';
  if (moved > EDGE_MOVE && at > viewport - EDGE_ZONE) return 1;
  if (moved < -EDGE_MOVE && at < EDGE_ZONE) return -1;
  return 0;
}
