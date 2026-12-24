// Where a floating choice menu goes, as pure functions. `menuTop`: under its
// chip when it fits, above it when it does not, and clamped inside the safe
// area when it fits neither way. `growMenu`: where a chip that grows into its
// own menu ends up. The panel's size is MEASURED by the caller, never derived
// from a row count.

export interface MenuPlacementInput {
  /** The chip's top and height, in window points. */
  readonly chipTop: number;
  readonly chipHeight: number;
  /** The measured panel height. */
  readonly panelHeight: number;
  readonly windowHeight: number;
  /** Safe-area insets: the menu never draws under them. */
  readonly safeTop: number;
  readonly safeBottom: number;
  /** Space between the chip and the menu. */
  readonly gap: number;
}

/** The menu's top, in window points. */
export function menuTop({
  chipTop,
  chipHeight,
  panelHeight,
  windowHeight,
  safeTop,
  safeBottom,
  gap,
}: MenuPlacementInput): number {
  const floor = windowHeight - safeBottom;
  const below = chipTop + chipHeight + gap;
  if (below + panelHeight <= floor) return below;
  const above = chipTop - gap - panelHeight;
  if (above >= safeTop) return above;
  return Math.max(safeTop, Math.min(below, floor - panelHeight));
}

/** The least space between a grown menu and the safe area's edges. */
const EDGE = 8;

export interface GrowMenuInput {
  /** The pill, in window points. */
  readonly pill: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  /** The menu's measured natural size. */
  readonly menu: { readonly width: number; readonly height: number };
  /** The current value's row: its centre from the menu's top. */
  readonly rowCenter: number;
  /** The menu keeps the pill's left edge, else its right one. */
  readonly fromLeft: boolean;
  /** How far the menu reaches past that edge, so its padding clears the value. */
  readonly outset: number;
  readonly window: { readonly width: number; readonly height: number };
  readonly insets: { readonly top: number; readonly bottom: number; readonly left: number; readonly right: number };
}

/** The menu with the current value's row on the pill, kept inside the safe area and scrolled
 *  when taller than it. */
export function growMenu({ pill, menu, rowCenter, fromLeft, outset, window, insets }: GrowMenuInput) {
  const left = insets.left + EDGE;
  const right = window.width - insets.right - EDGE;
  const top = insets.top + EDGE;
  const bottom = window.height - insets.bottom - EDGE;
  const wanted = fromLeft ? pill.x - outset : pill.x + pill.width + outset - menu.width;
  const x = Math.max(left, Math.min(wanted, right - menu.width));
  const height = Math.min(menu.height, bottom - top);
  const center = pill.y + pill.height / 2;
  const y = Math.max(top, Math.min(center - rowCenter, bottom - height));
  const scroll = Math.max(0, Math.min(y + rowCenter - center, menu.height - height));
  return { x, y, width: menu.width, height, scroll };
}
