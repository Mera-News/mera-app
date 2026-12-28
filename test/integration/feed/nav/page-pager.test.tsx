// The page pager takes touches again however a swipe ended. Reanimated is a stand-in that holds each
// animation's end until the test settles it, so a page can change while a swipe is still landing.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';
import { Gesture, GestureHandlerRootView } from 'react-native-gesture-handler';

import PagePager from '@/components/custom/nav/PagePager';

type End = (finished: boolean) => void;
const mockEnds: End[] = [];
const mockDurations: unknown[] = [];
let mockReduceMotion = false;
jest.mock('react-native-reanimated', () => {
  const R = require('react');
  const animate = (to: unknown, config: { duration?: number } | undefined, end?: End) => {
    mockDurations.push(config?.duration);
    if (end) mockEnds.push(end);
    return to;
  };
  return {
    __esModule: true,
    ...require('react-native-reanimated/mock'),
    useReducedMotion: () => mockReduceMotion,
    useSharedValue: (v: unknown) => R.useRef({ value: v }).current,
    useAnimatedStyle: (style: () => unknown) => style(),
    useAnimatedReaction: () => {},
    runOnJS: (fn: unknown) => fn,
    withTiming: animate,
    withSpring: animate,
  };
});

type Handlers = { onStart(): void; onEnd(e: { translationX: number; velocityX: number }): void };
let pan: { handlers: Handlers };
const realPan = Gesture.Pan.bind(Gesture);

const changes = jest.fn();
const pager = (index: number, count = 3, keep: number[] = []) => (
  <GestureHandlerRootView><PagePager
    testID="pager"
    index={index}
    count={count}
    keep={keep}
    enabled
    keyOf={(i) => `p${i}`}
    renderPanel={() => null}
    onIndexChange={changes}
    progress={{ value: index } as never}
  /></GestureHandlerRootView>
);
const touches = (page: number) => screen.getByTestId(`pager-panel-p${page}`, { includeHiddenElements: true }).props.pointerEvents;

beforeEach(async () => {
  mockEnds.length = 0;
  changes.mockClear();
  mockReduceMotion = false;
  jest.spyOn(Gesture, 'Pan').mockImplementation(() => (pan = realPan() as never) as never);
});

async function mount(): Promise<void> {
  await render(pager(0));
  await fireEvent(screen.getByTestId('pager'), 'layout', { nativeEvent: { layout: { width: 400 } } });
  expect(touches(0)).toBe('auto');
}

it('a page change while a swipe is still landing leaves the new page taking touches', async () => {
  await mount();
  await act(async () => pan.handlers.onStart());
  expect(touches(0)).toBe('none');
  await act(async () => pan.handlers.onEnd({ translationX: -300, velocityX: -800 }));

  // The change drops the landing, so its end arrives cut short.
  await screen.rerender(pager(2));
  await act(async () => mockEnds.splice(0).forEach((end) => end(false)));

  expect(touches(2)).toBe('auto');
});

const layout = (width: number) => fireEvent(screen.getByTestId('pager'), 'layout', { nativeEvent: { layout: { width } } });
// What a write over a running animation does to it.
const cutEnds = () => act(async () => mockEnds.splice(0).forEach((end) => end(false)));
const swipe = (translationX: number) =>
  act(async () => {
    pan.handlers.onStart();
    pan.handlers.onEnd({ translationX, velocityX: 0 });
  });

it.each([
  ['the page count', () => screen.rerender(pager(0, 2))],
  ['the width', () => layout(500)],
])('a change of %s while a spring-back lands leaves the page taking touches', async (_, change) => {
  await mount();
  await swipe(-10);
  await change();
  await cutEnds();
  expect(touches(0)).toBe('auto');
  expect(changes).not.toHaveBeenCalled();
});

it.each([
  ['the page count', (): Promise<unknown> => screen.rerender(pager(0, 2))],
  ['the width', (): Promise<unknown> => layout(500)],
])('a change of %s while a swipe lands on a new page still reports that page', async (_, change) => {
  await mount();
  await swipe(-300);
  await change();
  await cutEnds();
  expect(changes.mock.calls).toEqual([[1]]);

  await screen.rerender(pager(1, 2));
  expect(touches(1)).toBe('auto');
});

it('with Reduce Motion, a page change during a drag leaves the new page taking touches', async () => {
  mockReduceMotion = true;
  await mount();
  await act(async () => pan.handlers.onStart());
  await screen.rerender(pager(1));
  expect(touches(1)).toBe('auto');
});

it('opening on a later page never draws the kept first page over it before the width is known', async () => {
  const opacity = (page: number) =>
    StyleSheet.flatten(screen.getByTestId(`pager-panel-p${page}`, { includeHiddenElements: true }).props.style).opacity;
  await render(pager(1, 2, [0]));
  expect([opacity(0), opacity(1)]).toEqual([0, 1]);
  await layout(400);
  expect([opacity(0), opacity(1)]).toEqual([1, 1]);
});

it('a tap slide takes no touches until it lands', async () => {
  await mount();
  await screen.rerender(pager(1));
  expect(touches(1)).toBe('none');
  await act(async () => mockEnds.splice(0).forEach((end) => end(true)));
  expect(touches(1)).toBe('auto');
});

it('a page whose place changes stays put, with no slide, and takes touches', async () => {
  const order = (ids: string[], open: string) => (
    <GestureHandlerRootView><PagePager
      testID="pager"
      index={ids.indexOf(open)}
      count={ids.length}
      keep={[]}
      enabled
      keyOf={(i) => ids[i]}
      renderPanel={() => null}
      onIndexChange={changes}
      progress={{ value: 0 } as never}
    /></GestureHandlerRootView>
  );
  await render(order(['p0', 'p1', 'p2'], 'p0'));
  await layout(400);
  mockDurations.length = 0;
  await screen.rerender(order(['p2', 'p0', 'p1'], 'p0'));
  expect(mockDurations).toEqual([]);
  expect(touches(0)).toBe('auto');
  expect(changes).not.toHaveBeenCalled();
});

it('a tap and a finished swipe change the page at the same speed', async () => {
  await mount();
  mockDurations.length = 0;
  await swipe(-300);
  await screen.rerender(pager(1));
  await screen.rerender(pager(2));
  expect(mockDurations).toEqual([200, 200]);
});

it('closing the open last page leaves no panel for a page that is gone', async () => {
  const row = (ids: string[], index: number) => (
    <GestureHandlerRootView><PagePager
      testID="pager"
      index={index}
      count={ids.length}
      keep={[]}
      enabled
      keyOf={(i) => ids[i]}
      renderPanel={() => null}
      onIndexChange={changes}
      progress={{ value: index } as never}
    /></GestureHandlerRootView>
  );
  await render(row(['a', 'b', 'c'], 2));
  await layout(400);
  await screen.rerender(row(['a', 'b'], 1));
  expect(screen.queryByTestId('pager-panel-undefined', { includeHiddenElements: true })).toBeNull();
});
