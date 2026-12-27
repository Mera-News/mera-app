// Hold a tab in Explore's row and drag it (owner). One pan over the whole row, never one per chip: React
// moves the chips' views as they make room, and a gesture on a moved view is cut short. The held tab is a
// copy that follows the finger (PageStrip draws it); its real chip stays in the row, invisible, as the gap.
// The drag runs on the UI thread and tells JS only when the gap moves. The order is saved once, on the drop.

import { useCallback, useMemo, useRef, useState } from 'react';
import { I18nManager } from 'react-native';
import { Gesture } from 'react-native-gesture-handler';
import {
  runOnJS,
  scrollTo,
  useAnimatedStyle,
  useFrameCallback,
  useSharedValue,
  withTiming,
  type AnimatedRef,
  type FrameInfo,
  type SharedValue,
} from 'react-native-reanimated';
import type Animated from 'react-native-reanimated';

import { hapticLight } from '@/lib/haptics';
import { useMotionAllowed } from '@/lib/motion-gate';
import { applyPageOrder, moveItem } from '@/lib/navigation/page-order';

import { chipAt, dropIndex, edgeDirection, landingX, LONG_PRESS_MS, type ChipFrame } from './chip-row';
import type { PageId } from './page-registry';

export const DRAG_MS = 120;
const LIFT_SCALE = 1.06;
/** The row's speed at an edge, in points per ms. */
const EDGE_SPEED = 0.4;

/** The drag in flight: the places at the lift, and the finger and scroll it started from. */
interface Held {
  readonly frames: readonly ChipFrame[];
  readonly from: number;
  readonly to: number;
  readonly scroll: number;
  readonly finger: number;
}

interface ChipDragOptions {
  readonly ids: readonly PageId[];
  /** How many tabs at the start stay there: not lifted, and nothing lands before them. */
  readonly fixed: number;
  readonly onLift?: (id: PageId) => void;
  /** Absent: nothing can be dragged. */
  readonly onReorder?: (ids: PageId[]) => void;
  /** The dropped tab's place in the row's content. */
  readonly onDrop?: (frame: ChipFrame) => void;
  readonly scrollRef: AnimatedRef<Animated.ScrollView>;
  readonly scrollX: SharedValue<number>;
  readonly viewport: SharedValue<number>;
  /** Width of the row's content. */
  readonly content: SharedValue<number>;
}

export function useChipDrag({ ids, fixed, onLift, onReorder, onDrop, scrollRef, scrollX, viewport, content }: ChipDragOptions) {
  const motion = useMotionAllowed();
  const rtl = I18nManager.isRTL;
  const enabled = !!onReorder && ids.length > fixed + 1;
  const [drag, setDrag] = useState<{ id: PageId; order: readonly PageId[] } | null>(null);
  const frames = useSharedValue<readonly ChipFrame[]>([]);
  const held = useSharedValue<Held | null>(null);
  const moved = useSharedValue(0);
  const left = useSharedValue(0);
  const width = useSharedValue(0);
  const scale = useSharedValue(1);

  // The gesture is built once and calls the latest of these.
  const latest = useRef<{
    lift: (from: number) => void;
    shift: (from: number, to: number) => void;
    drop: (from: number, to: number, landed: ChipFrame) => void;
  } | null>(null);
  const lift = useCallback((from: number) => latest.current?.lift(from), []);
  const shift = useCallback((from: number, to: number) => latest.current?.shift(from, to), []);
  const drop = useCallback((from: number, to: number, landed: ChipFrame) => latest.current?.drop(from, to, landed), []);
  // The tabs at the lift: `from` and `to` are places among these, whatever is added meanwhile.
  const start = useRef(ids);

  /** The held copy under the finger, and the gap where it would land. */
  const follow = useCallback(() => {
    'worklet';
    const h = held.get();
    if (!h) return;
    const dx = moved.get() + scrollX.get() - h.scroll;
    left.set(h.frames[h.from].x + dx);
    const to = Math.max(fixed, dropIndex(h.frames, h.from, dx, rtl));
    if (to === h.to) return;
    held.set({ ...h, to });
    runOnJS(shift)(h.from, to);
  }, [held, moved, scrollX, left, rtl, shift, fixed]);

  const scrollAtEdge = useFrameCallback(
    useCallback(
      (frame: FrameInfo) => {
        'worklet';
        const h = held.get();
        if (!h) return;
        const way = edgeDirection(h.finger + moved.get(), moved.get(), viewport.get());
        const most = Math.max(0, content.get() - viewport.get());
        const next = Math.min(most, Math.max(0, scrollX.get() + way * EDGE_SPEED * (frame.timeSincePreviousFrame ?? 16)));
        if (way === 0 || next === scrollX.get()) return;
        scrollX.set(next);
        scrollTo(scrollRef, next, 0, false);
        follow();
      },
      [held, moved, viewport, content, scrollX, scrollRef, follow],
    ),
    false,
  );

  latest.current = {
    lift: (from) => {
      void hapticLight();
      start.current = ids;
      setDrag({ id: ids[from], order: ids });
      scrollAtEdge.setActive(true);
      onLift?.(ids[from]);
    },
    shift: (from, to) => setDrag((d) => (d ? { id: d.id, order: moveItem(start.current, from, to) } : d)),
    drop: (from, to, landed) => {
      scrollAtEdge.setActive(false);
      onDrop?.(landed);
      if (to !== from) onReorder?.(applyPageOrder(moveItem(start.current, from, to), ids));
      setDrag(null);
    },
  };

  const gesture = useMemo(
    () =>
      Gesture.Pan()
        .withTestId('explore-tab-drag')
        .enabled(enabled)
        .activateAfterLongPress(LONG_PRESS_MS)
        // A fixed chip and the gaps keep their own touches.
        .onTouchesDown((e, manager) => {
          if (chipAt(frames.get(), e.allTouches[0].x) < fixed) manager.fail();
        })
        .onStart((e) => {
          const from = chipAt(frames.get(), e.x);
          if (from < fixed) return;
          held.set({ frames: frames.get(), from, to: from, scroll: scrollX.get(), finger: e.x - scrollX.get() });
          moved.set(0);
          left.set(frames.get()[from].x);
          width.set(frames.get()[from].width);
          if (motion) scale.set(withTiming(LIFT_SCALE, { duration: DRAG_MS }));
          runOnJS(lift)(from);
        })
        .onUpdate((e) => {
          moved.set(e.translationX);
          follow();
        })
        .onEnd((_e, success) => {
          const h = held.get();
          if (!h) return;
          held.set(null);
          // Cut short by the system: back to its place, nothing saved.
          const to = success ? h.to : h.from;
          if (!success) runOnJS(shift)(h.from, h.from);
          scale.set(withTiming(1, { duration: DRAG_MS }));
          const x = landingX(h.frames, h.from, to, rtl);
          left.set(
            withTiming(x, { duration: DRAG_MS }, () => {
              runOnJS(drop)(h.from, to, { x, width: h.frames[h.from].width });
            }),
          );
        }),
    [enabled, fixed, motion, rtl, frames, held, moved, left, width, scale, scrollX, follow, lift, shift, drop],
  );

  // The copy sits at the row's reading start: its left edge there is 0, or the far side right to left.
  const heldStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: left.get() - (rtl ? content.get() - width.get() : 0) }, { scale: scale.get() }],
  }));

  return {
    enabled,
    gesture,
    frames,
    heldStyle,
    /** The tab off the row, or null. */
    heldId: drag?.id ?? null,
    /** The order to draw. */
    order: drag ? applyPageOrder(drag.order, ids) : ids,
  };
}
