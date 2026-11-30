// The baked Lottie files carry the old orange and pure white. This returns a
// copy with orange -> accentMark and white -> ink, so the pieces follow the
// palette without touching the assets. Only colour properties (`c`) are
// rewritten, so positions and scales that happen to hold 1s are never touched.

import type { ThemeColors } from '@/lib/theme/tokens';

type Rgb = [number, number, number];

const BAKED_ORANGE: Rgb = [0.906, 0.541, 0.325];
const ORANGE_TOLERANCE = 0.04;
const WHITE_MIN = 0.98;

function hexToRgb(hex: string): Rgb {
  const n = parseInt(hex.replace('#', '').slice(0, 6), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function isNumbers(v: unknown): v is number[] {
  return Array.isArray(v) && v.length >= 3 && v.every((x) => typeof x === 'number');
}

function recolourVec(v: number[], accent: Rgb, ink: Rgb): number[] {
  const near = BAKED_ORANGE.every((b, i) => Math.abs(v[i] - b) <= ORANGE_TOLERANCE);
  if (near) return [...accent, ...v.slice(3)];
  if (v[0] >= WHITE_MIN && v[1] >= WHITE_MIN && v[2] >= WHITE_MIN) return [...ink, ...v.slice(3)];
  return v;
}

function walk(node: unknown, accent: Rgb, ink: Rgb, inColour = false): unknown {
  if (Array.isArray(node)) {
    if (inColour && isNumbers(node)) return recolourVec(node, accent, ink);
    return node.map((x) => walk(x, accent, ink, inColour));
  }
  if (node && typeof node === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node)) {
      // A colour property is `c`; its value is {a, k} or keyframes holding `s` / `e` vectors.
      const colour = inColour ? k === 'k' || k === 's' || k === 'e' : k === 'c';
      out[k] = walk(v, accent, ink, colour || (inColour && !isNumbers(v) && Array.isArray(v)));
    }
    return out;
  }
  return node;
}

const cache = new WeakMap<object, Map<string, unknown>>();

export function lottiePalette(source: unknown, colors: Pick<ThemeColors, 'accentMark' | 'ink'>): unknown {
  if (!source || typeof source !== 'object') return source;
  const key = `${colors.accentMark}|${colors.ink}`;
  let byTheme = cache.get(source);
  if (!byTheme) cache.set(source, (byTheme = new Map()));
  let out = byTheme.get(key);
  if (!out) {
    out = walk(source, hexToRgb(colors.accentMark), hexToRgb(colors.ink));
    byTheme.set(key, out);
  }
  return out;
}
