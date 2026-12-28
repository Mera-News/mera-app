// A sorted list whose order may change at any moment, read by someone in the middle of it (owner:
// nothing they look at is pushed up or down). For a one-column FlatList with
// `maintainVisibleContentPosition` on while its header is scrolled away (use-anchor-past-header).
//
// THE RULE: the order is applied outside the view. A row that changes its place while on screen keeps
// it until it has left the screen, then goes where it belongs. The rows on screen that still agree on
// their order (the longest run of them) say where all the others go. A new row whose place is between
// two rows on screen may appear there. At the top of the list new rows push the others down as usual.
//
// What the list gives (react-native 0.88, iOS and Android): it keeps the first row it finds in the
// viewport where it is, whatever changes above, but only while that row stays mounted and does not
// move itself. What it does not give, and this makes up for:
// - That row can be hidden behind the tab header: a row landing right under it would push what the
//   reader sees, so it goes above it instead.
// - VirtualizedList renders about two screens of rows round the view, by INDEX. It follows the view
//   only by where the old first row went, and only when the row count changes. So rows join or leave
//   above a few at a time, the first row never sinks far, and it never changes at an equal count.
import { useCallback, useEffect, useRef, useState } from 'react';

/** Net rows that may join or leave above the view in one step: well inside two screens of cards. */
export const MAX_ABOVE = 2;
/** Between two steps: time for the list to render around the view again. */
const STEP_MS = 150;

/** The next order to show, by ids, on the way from `shown` to `want`. The same ids back: nothing more can move for now. */
export function steadyStep(
  shown: readonly string[],
  want: readonly string[],
  onScreen: ReadonlySet<string>,
  atTop = false,
): readonly string[] {
  const place = new Map(want.map((id, i) => [id, i]));
  const top = shown.findIndex((id) => onScreen.has(id));
  if (top < 0) return want;
  const end = shown.findLastIndex((id) => onScreen.has(id));
  // One row more on each side: the list reports a row a moment after it comes on screen.
  const held = shown.slice(Math.max(0, top - 1), end + 2).filter((id) => place.has(id));
  if (held.length === 0) return want;
  const agreed = longestRun(held, place);
  const next = want.filter((id) => agreed.has(id) || !held.includes(id));
  held.forEach((id, i) => {
    if (agreed.has(id)) return;
    next.splice(i > 0 ? next.indexOf(held[i - 1]) + 1 : next.indexOf(held.find((h) => agreed.has(h))!), 0, id);
  });
  if (atTop) return recount(shown, next, onScreen);

  const topAt = held.findIndex((id) => onScreen.has(id));
  const anchor = held[topAt] ?? held[held.length - 1];
  const second = held[topAt + 1];
  if (topAt >= 0 && second && onScreen.has(second)) {
    const from = next.indexOf(anchor);
    const between = next.slice(from + 1, next.indexOf(second));
    next.splice(from, between.length + 1, ...between, anchor);
  }

  const was = shown.slice(0, shown.indexOf(anchor));
  let above = next.slice(0, next.indexOf(anchor));
  let rest = next.slice(above.length);
  let over = Math.abs(above.length - was.length) - MAX_ABOVE;
  if (over > 0 && above.length > was.length) {
    // The rows left out here come with the next steps.
    const had = new Set(was);
    above = above.filter((id) => had.has(id) || over-- <= 0);
  } else if (over > 0) {
    const stays = new Set(above);
    const later = new Set(was.filter((id) => !stays.has(id)).slice(0, over));
    above = [...above.slice(0, 1), ...later, ...above.slice(1)];
    rest = rest.filter((id) => !later.has(id));
  }
  const out = [...above, ...rest];
  const headAt = out.indexOf(shown[0]);
  if (headAt > MAX_ABOVE) out.unshift(...out.splice(headAt, 1));
  return recount(shown, out, onScreen);
}

/** A new first row at the same row count goes unnoticed by VirtualizedList: leave the last row out for one step. */
function recount(shown: readonly string[], next: readonly string[], onScreen: ReadonlySet<string>): readonly string[] {
  const unnoticed = next.length === shown.length && next[0] !== shown[0];
  return unnoticed && next.length > 1 && !onScreen.has(next[next.length - 1]) ? next.slice(0, -1) : next;
}

/** The longest run of `ids` already in the order of `place`. Quadratic: `ids` is about a screen of rows. */
function longestRun(ids: readonly string[], place: ReadonlyMap<string, number>): ReadonlySet<string> {
  const runs: string[][] = [];
  for (const id of ids) {
    const before = runs.filter((r) => place.get(r[r.length - 1])! < place.get(id)!);
    runs.push([...before.reduce<string[]>((a, b) => (b.length > a.length ? b : a), []), id]);
  }
  return new Set(runs.reduce((a, b) => (b.length > a.length ? b : a)));
}

interface SteadyOptions {
  /** Off: `target` comes back as it is. */
  readonly enabled: boolean;
  /** A new value is a new list, shown whole: the host scrolls it to the top. */
  readonly resetKey: string;
  /** Any of the list's header is on screen (`!pastHeader`). */
  readonly atTop: boolean;
  /** The rows on screen, by id, as the list last reported them. */
  readonly onScreenRef: { readonly current: ReadonlySet<string> };
}

/**
 * The rows to give the list for `target`, the list in its true order. Call `onScreenChanged` when the rows on
 * screen change: a row held in place may be free to go. It costs nothing while no row is held.
 */
export function useSteadyRows<T extends { readonly id: string }>(
  target: T[],
  { enabled, resetKey, atTop, onScreenRef }: SteadyOptions,
): { readonly rows: T[]; readonly onScreenChanged: () => void } {
  'use no memo'; // Works on a ref during render: the rows must be right in the commit that changes them.
  const [tick, setTick] = useState(0);
  const last = useRef({ target, rows: target, enabled, resetKey, atTop, tick, stuck: false });
  const l = last.current;
  if (l.target !== target || l.enabled !== enabled || l.resetKey !== resetKey || l.atTop !== atTop || l.tick !== tick) {
    const shown = l.rows.map((r) => r.id);
    const want = target.map((r) => r.id);
    const next =
      enabled && l.resetKey === resetKey
        ? steadyStep(shown, want, onScreenRef.current, atTop)
        : enabled || l.enabled
          ? recount(shown, want, onScreenRef.current)
          : want;
    const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((id, i) => id === b[i]);
    let rows = target;
    if (!same(next, want)) {
      const byId = new Map([...l.rows, ...target].map((r) => [r.id, r]));
      rows = next.map((id) => byId.get(id)!);
    }
    last.current = { target, rows, enabled, resetKey, atTop, tick, stuck: same(next, shown) };
  }
  const { rows, stuck } = last.current;

  const owed = rows !== target && !stuck;
  useEffect(() => {
    if (!owed) return;
    const timer = setTimeout(() => setTick((n) => n + 1), STEP_MS);
    return () => clearTimeout(timer);
  }, [owed, rows]);

  const onScreenChanged = useCallback(() => {
    const now = last.current;
    if (now.rows === now.target || !now.stuck) return;
    const shown = now.rows.map((r) => r.id);
    const next = steadyStep(shown, now.target.map((r) => r.id), onScreenRef.current, now.atTop);
    if (next.some((id, i) => id !== shown[i]) || next.length !== shown.length) setTick((n) => n + 1);
  }, [onScreenRef]);

  return { rows, onScreenChanged };
}
