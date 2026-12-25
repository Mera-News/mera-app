// iOS drops a thumb colour set before the switch is first drawn, so the shared switch sends it in a second
// commit, unseen until then; Android takes it at once. Mocked: the worklets runtime, a native edge whose
// main-thread frames the test runs by hand.
import React from 'react';
import { Platform, StyleSheet } from 'react-native';
import { act, render, screen } from '@testing-library/react-native';
import { Switch } from '@/components/ui/switch';
import { COLORS } from '@/lib/theme/tokens';

let mockOnMain: (() => void)[] = [];
jest.mock('react-native-worklets', () => ({
  scheduleOnUI: (fn: () => void) => mockOnMain.push(fn),
  scheduleOnRN: (fn: (v: unknown) => void, v: unknown) => fn(v),
}));

const look = () => {
  const p = screen.getByTestId('s', { includeHiddenElements: true }).props;
  return { thumb: p.thumbTintColor, seen: StyleSheet.flatten(p.style)?.opacity !== 0 };
};

beforeEach(() => {
  mockOnMain = [];
});
afterEach(() => jest.restoreAllMocks());

it.each([
  [true, COLORS.dark.onAccent],
  [false, COLORS.dark.ink3],
])('iOS sends the thumb colour after the first draw (on: %s), and once', async (value, colour) => {
  jest.replaceProperty(Platform, 'OS', 'ios');
  jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => (cb(0), 0));
  await render(<Switch testID="s" value={value} />);
  expect(look()).toEqual({ thumb: undefined, seen: false });
  expect(mockOnMain).toHaveLength(1);
  await act(() => mockOnMain[0]());
  expect(look()).toEqual({ thumb: colour, seen: true });
  expect(mockOnMain).toHaveLength(1);
});

it('Android has its colour from the first commit', async () => {
  jest.replaceProperty(Platform, 'OS', 'android');
  await render(<Switch testID="s" value />);
  expect(look()).toEqual({ thumb: COLORS.dark.onAccent, seen: true });
  expect(mockOnMain).toHaveLength(0);
});
