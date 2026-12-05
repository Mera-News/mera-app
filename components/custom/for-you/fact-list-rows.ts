// The fact screen's list: shown stories, a story that was shown and is now
// gone from every shown card (kept in place while it leaves), and the
// collapsed Discarded section. RN-free.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { FactRowGroup } from '@/lib/stores/fact-rows-selector';
import type { ForYouSuggestion } from '@/lib/stores/for-you-store';
import { isDiscardedVisible } from '@/lib/feed-ordering/pending-visibility';

/** How long a story Mera discarded stays in place, chip showing, before it leaves. */
export const LEAVE_HOLD_MS = 1000;
export const FLY_MS = 500;
export const FADE_MS = 150;
/** The list drops a leaving story by itself this long after it started leaving, whether or not its
 *  row ever mounted (a virtualised row off screen never runs LeavingCard's timers). */
export const leaveFallbackMs = (motion: boolean) => LEAVE_HOLD_MS + (motion ? FLY_MS : FADE_MS) + 200;

export type FactListItem =
  | { kind: 'group'; key: string; group: FactRowGroup; leaving: boolean }
  | { kind: 'discarded-header'; key: string; count: number }
  | { kind: 'discarded'; key: string; group: FactRowGroup };

interface Leaving {
  id: string;
  index: number;
  ids: string[];
  group: FactRowGroup;
}
interface Track {
  factId: string;
  /** What the lists held, by ids: a rebuilt list with the same ids changes nothing. */
  sig: string;
  /** The stories shown at the last change, in order. */
  shown: FactRowGroup[];
  leaving: Leaving[];
}

const idsOf = (g: FactRowGroup) => [g.data._id, ...g.members.map((m) => m._id)];
// A copy attached behind a card is discarded: it does not keep a story on screen.
const shownIdsOf = (g: FactRowGroup) => [g.data._id, ...g.members.filter((m) => !isDiscardedVisible(m, -Infinity)).map((m) => m._id)];
const sigOf = (factId: string, groups: FactRowGroup[], discarded: FactRowGroup[]) =>
  `${factId}|${groups.map((g) => idsOf(g).join()).join(';')}|${discarded.map((g) => idsOf(g).join()).join(';')}`;

/**
 * Stories shown before that no shown card holds now (discarded, attached
 * behind another card, or moved to another fact): they leave in place. Each
 * keeps the card that was on screen, with that article's fresh row (so its
 * chip says what changed); only if that article is gone does it take the
 * discarded story's front.
 */
export function nextLeaving(
  shown: FactRowGroup[],
  groups: FactRowGroup[],
  discarded: FactRowGroup[],
  already: Leaving[],
  rowOf: (id: string) => ForYouSuggestion | undefined,
): Leaving[] {
  const current = new Set(groups.flatMap(shownIdsOf));
  const out = already.filter((l) => !current.has(l.id));
  shown.forEach((g, index) => {
    const ids = idsOf(g);
    const id = g.data._id;
    if (shownIdsOf(g).some((i) => current.has(i)) || out.some((l) => l.id === id)) return;
    const fresh = rowOf(id);
    const group = fresh ? { ...g, data: fresh } : discarded.find((d) => idsOf(d).some((i) => ids.includes(i)));
    if (group) out.push({ id, index, ids, group });
  });
  return out;
}

/** Main rows with each leaving story put back at its old position. */
export function withLeaving(groups: FactRowGroup[], leaving: Leaving[]): FactListItem[] {
  const items: FactListItem[] = groups.map((group) => ({ kind: 'group', key: group.data._id, group, leaving: false }));
  [...leaving]
    .sort((a, b) => a.index - b.index)
    .forEach((l) => items.splice(Math.min(l.index, items.length), 0, { kind: 'group', key: l.id, group: l.group, leaving: true }));
  return items;
}

/**
 * One fallback timer per leaving id, started when it starts leaving: the list
 * drops it after `leaveFallbackMs` even if its LeavingCard never mounted.
 * Shared by the fact screen and the Feed.
 */
export function useLeaveFallback(leaving: readonly string[], motion: boolean, onGone: (id: string) => void): void {
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const leavingKey = leaving.join();
  useEffect(() => {
    const live = new Set(leavingKey ? leavingKey.split(',') : []);
    for (const [id, timer] of timers.current) {
      if (!live.has(id)) {
        clearTimeout(timer);
        timers.current.delete(id);
      }
    }
    for (const id of live) {
      if (!timers.current.has(id)) timers.current.set(id, setTimeout(() => onGone(id), leaveFallbackMs(motion)));
    }
  }, [leavingKey, motion, onGone]);
  useEffect(() => {
    const map = timers.current;
    return () => {
      map.forEach(clearTimeout);
      map.clear();
    };
  }, []);
}

/**
 * The list items for one fact screen. A story that leaves every shown card
 * stays as a leaving item until `onGone(id)` or the fallback timer; a
 * discarded story it covers is not in the Discarded section meanwhile.
 */
export function useFactListItems(
  factId: string,
  groups: FactRowGroup[],
  discarded: FactRowGroup[],
  expanded: boolean,
  requireMain: boolean,
  rowOf: (id: string) => ForYouSuggestion | undefined,
  motion: boolean,
): { items: FactListItem[]; onGone: (id: string) => void } {
  const sig = sigOf(factId, groups, discarded);
  const [track, setTrack] = useState<Track>(() => ({ factId, sig, shown: groups, leaving: [] }));
  let cur = track;
  if (track.factId !== factId) {
    cur = { factId, sig, shown: groups, leaving: [] };
    setTrack(cur);
  }
  if (cur.sig !== sig) {
    cur = { factId, sig, shown: groups, leaving: nextLeaving(cur.shown, groups, discarded, cur.leaving, rowOf) };
    setTrack(cur);
  }
  const onGone = useCallback((id: string) => setTrack((t) => ({ ...t, leaving: t.leaving.filter((l) => l.id !== id) })), []);

  useLeaveFallback(cur.leaving.map((l) => l.id), motion, onGone);

  const main = withLeaving(groups, cur.leaving);
  const leavingIds = new Set(cur.leaving.flatMap((l) => l.ids));
  const rest = discarded.filter((d) => !idsOf(d).some((i) => leavingIds.has(i)));
  const items: FactListItem[] = main;
  if (rest.length > 0 && (!requireMain || main.length > 0)) {
    items.push({ kind: 'discarded-header', key: 'discarded-header', count: rest.length });
    if (expanded) rest.forEach((group) => items.push({ kind: 'discarded', key: `d:${group.data._id}`, group }));
  }
  return { items, onGone };
}
