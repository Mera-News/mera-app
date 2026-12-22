// The page pager takes touches again however a swipe ended. Reanimated is a stand-in that holds each
// animation's end until the test settles it, so a page can change while a swipe is still landing.
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { Gesture, GestureHandlerRootView } from 'react-native-gesture-handler';

import PagePager from '@/components/custom/nav/PagePager';

type End = (finished: boolean) => void;
const mockEnds: End[] = [];
let mockReduceMotion = false;
jest.mock('react-native-reanimated', () => {
  const R = require('react');
  const animate = (to: unknown, _config: unknown, end?: End) => {
    if (end) mockEnds.push(end);
    return to;
  };
  return {
    __esModule: true,
    ...require('react-native-reanimated/mock'),
    useReducedMotion: () => mockReduceMotion,
    useSharedValue: (v: unknown) => R.useRef({ value: v }).current,
    useAnimatedStyle: () => ({}),
    useAnimatedReaction: () => {},
    runOnJS: (fn: unknown) => fn,
    withTiming: animate,
    withSpring: animate,
  };
});

type Handlers = { onStart(): void; onEnd(e: { translationX: number; velocityX: number }): void };
let pan: { handlers: Handlers };
const realPan = Gesture.Pan.bind(Gesture);

const pager = (index: number) => (
  <GestureHandlerRootView><PagePager
    testID="pager"
    index={index}
    count={3}
    keep={[]}
    enabled
    keyOf={(i) => `p${i}`}
    renderPanel={() => null}
    onIndexChange={() => {}}
    progress={{ value: index } as never}
  /></GestureHandlerRootView>
);
const touches = (page: number) => screen.getByTestId(`pager-panel-p${page}`, { includeHiddenElements: true }).props.pointerEvents;

beforeEach(async () => {
  mockEnds.length = 0;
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

it('with Reduce Motion, a page change during a drag leaves the new page taking touches', async () => {
  mockReduceMotion = true;
  await mount();
  await act(async () => pan.handlers.onStart());
  await screen.rerender(pager(1));
  expect(touches(1)).toBe('auto');
});

it('a tap slide takes no touches until it lands', async () => {
  await mount();
  await screen.rerender(pager(1));
  expect(touches(1)).toBe('none');
  await act(async () => mockEnds.splice(0).forEach((end) => end(true)));
  expect(touches(1)).toBe('auto');
});
