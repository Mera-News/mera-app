// The indeterminate bar goes back and forth on Lite phones too (owner: a still bar reads as stuck);
// only the OS Reduce Motion setting holds it still.
import React from 'react';
import { render } from '@testing-library/react-native';

const mockRepeat = jest.fn();
jest.mock('react-native-reanimated', () => {
  const { View } = require('react-native');
  const { useRef } = require('react');
  return {
    __esModule: true,
    default: { View },
    Easing: { inOut: (e: unknown) => e, quad: 'quad' },
    ReduceMotion: { System: 'system', Never: 'never' },
    useSharedValue: (v: unknown) => useRef({ value: v }).current,
    useAnimatedStyle: (fn: () => unknown) => fn(),
    cancelAnimation: () => {},
    withTiming: (v: unknown) => v,
    withRepeat: (...args: unknown[]) => mockRepeat(...args),
  };
});

import IndeterminateBar from '@/components/custom/toast/IndeterminateBar';
import { useDisplayPrefsStore } from '@/lib/stores/display-prefs-store';

const g = globalThis as { _REANIMATED_IS_REDUCED_MOTION?: boolean };

beforeEach(() => {
  mockRepeat.mockClear();
  g._REANIMATED_IS_REDUCED_MOTION = false;
});
afterAll(() => {
  g._REANIMATED_IS_REDUCED_MOTION = false;
  useDisplayPrefsStore.setState({ liteMode: false });
});

it('loops forward and back on a Lite phone, past the Lite reduce-motion config', async () => {
  useDisplayPrefsStore.setState({ liteMode: true });
  await render(<IndeterminateBar width={200} />);
  expect(mockRepeat).toHaveBeenCalledTimes(1);
  const [, reps, reverse, , reduce] = mockRepeat.mock.calls[0];
  expect(reps).toBe(-1);
  expect(reverse).toBe(true);
  expect(reduce).toBe('never');
});

it('holds still under the OS Reduce Motion setting', async () => {
  g._REANIMATED_IS_REDUCED_MOTION = true;
  await render(<IndeterminateBar width={200} />);
  expect(mockRepeat).not.toHaveBeenCalled();
});
