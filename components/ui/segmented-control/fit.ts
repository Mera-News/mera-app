// The header track's label rule (owner), measured widths in, a mode out, so
// it is tested without a renderer.
//  - `names`: names only, no icons (Library, You: when every NAME fits).
//  - `full`: icon and name on every option (Feed: when they all fit; else its
//    icons go and it follows the names-first rule).
//  - `compact`: icons, and only the selected option's name. Until measured,
//    and `iconsOnly`.
//  - `scroll`: names only, at the smallest size, on a track that scrolls
//    (when the names do not fit even shrunk).
// Names-first tracks shrink their names to fit first, down to 12pt (owner).

export interface HeaderTrackMetrics {
  /** An option's padding on each side. */
  readonly pad: number;
  /** An option's padding on each side in `names` mode (no icon). */
  readonly namesPad: number;
  readonly icon: number;
  /** Between icon and label. */
  readonly gap: number;
  /** The track's own padding and border, both sides. */
  readonly chrome: number;
}

/** The header track at 1.1x the board's 14pt (owner): 14pt option padding
 *  (10 for a name alone, so Library's four names fit a 375pt phone),
 *  a 16.5pt icon (15 x 1.1, owner), 7pt gaps, and the track's 3pt padding and
 *  1pt border on each side. The "new" dot is a badge on the icon (or name)
 *  and takes no room. */
export const HEADER_METRICS: HeaderTrackMetrics = { pad: 14, namesPad: 10, icon: 16.5, gap: 7, chrome: 8 };

/** One option's width: icon only (`labelWidth` null), or icon and label;
 *  `icon` false: the name alone. */
export function headerOptionWidth(
  labelWidth: number | null,
  m: HeaderTrackMetrics,
  icon: boolean = true,
): number {
  let w = 2 * (icon ? m.pad : m.namesPad) + (icon ? m.icon : 0);
  if (labelWidth !== null) w += (icon ? m.gap : 0) + labelWidth;
  return w;
}

/**
 * Whether every option fits with its label. Null until every label and the
 * available width are measured (callers show the compact track meanwhile).
 */
export function allHeaderLabelsFit(
  labelWidths: readonly (number | undefined)[],
  available: number | null,
  m: HeaderTrackMetrics,
  icons: boolean = true,
): boolean | null {
  if (available === null || available <= 0) return null;
  let total = m.chrome;
  for (let i = 0; i < labelWidths.length; i++) {
    const w = labelWidths[i];
    if (w === undefined) return null;
    total += headerOptionWidth(w, m, icons);
  }
  return total <= available;
}

export type HeaderTrackMode = 'names' | 'full' | 'compact' | 'scroll';

/** The smallest a names-first track's names shrink to: 12pt of 15.5 (owner). */
export const HEADER_MIN_NAME_SCALE = 12 / 15.5;

/**
 * The scale (1 at most) at which every name fits on one names-only track, or
 * null when even `minScale` is too wide. Undefined until measured.
 */
export function headerNamesScale(
  labelWidths: readonly (number | undefined)[],
  available: number | null,
  m: HeaderTrackMetrics,
  minScale: number = HEADER_MIN_NAME_SCALE,
): number | null | undefined {
  if (available === null || available <= 0 || labelWidths.some((w) => w === undefined)) return undefined;
  const text = (labelWidths as number[]).reduce((a, w) => a + w, 0);
  const room = available - m.chrome - labelWidths.length * 2 * m.namesPad;
  if (text <= room) return 1;
  // 2% slack: a shrunk line does not scale exactly with its size.
  const scale = (room / text) * 0.98;
  return scale >= minScale ? scale : null;
}

/**
 * The track's mode and its names' scale. `namesFirst` (Library, You): names
 * alone, shrunk down to `HEADER_MIN_NAME_SCALE` to fit, else names at that
 * size on a scrolling track. Otherwise (Feed): icons and names when they all
 * fit, else the names-first rule, so an icon never costs a name its size.
 * Compact until everything is measured.
 */
export function headerTrackMode(
  labelWidths: readonly (number | undefined)[],
  available: number | null,
  m: HeaderTrackMetrics,
  namesFirst: boolean,
): HeaderTrackMode {
  return headerTrackFit(labelWidths, available, m, namesFirst).mode;
}

export function headerTrackFit(
  labelWidths: readonly (number | undefined)[],
  available: number | null,
  m: HeaderTrackMetrics,
  namesFirst: boolean,
): { mode: HeaderTrackMode; scale: number } {
  if (!namesFirst && allHeaderLabelsFit(labelWidths, available, m, true) === true) return { mode: 'full', scale: 1 };
  const scale = headerNamesScale(labelWidths, available, m);
  if (scale === undefined) return { mode: 'compact', scale: 1 };
  return scale === null ? { mode: 'scroll', scale: HEADER_MIN_NAME_SCALE } : { mode: 'names', scale };
}

/** Whether an option shows its name, and its icon, in `mode`. */
export function headerOptionParts(selected: boolean, mode: HeaderTrackMode): { label: boolean; icon: boolean } {
  return { label: selected || mode !== 'compact', icon: mode === 'full' || mode === 'compact' };
}
