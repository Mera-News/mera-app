// At launch the Mera button waits for the tab bar's real top, so it appears in its final place: a tab
// first reports the bare home-indicator inset, and the button drawn from that sat over the Settings tab
// and then jumped up. The real host; expo-router's segments are a native edge.
import React from 'react';
import { StyleSheet } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { hydrateMeraButtonCorner, resetMeraButtonCorner } from '@/components/custom/mera-button/corner';
import MeraButtonHost, { BAR_WAIT_MS } from '@/components/custom/mera-button/MeraButtonHost';
import { reportTabBarTop } from '@/lib/navigation/tab-bar';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { resetMeraAi } from '@/lib/subscription/use-mera-ai';

jest.mock('expo-router', () => ({ useSegments: () => ['logged-in', 'app_container', 'feed'] }));
jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-keyboard-controller', () => require('react-native-keyboard-controller/jest'));
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }),
}));

const button = () => screen.queryByTestId('mera-button', { includeHiddenElements: true });

async function mountHost(height: number) {
  await render(<MeraButtonHost />, { wrapper: GestureHandlerRootView });
  let overlay = screen.root!;
  while (!overlay.props.onLayout) overlay = overlay.children[0] as typeof overlay;
  await fireEvent(overlay, 'layout', { nativeEvent: { layout: { width: 402, height, x: 0, y: 0 } } });
}

/** The button's place: the translateY of the box around it. */
function buttonTop(): number | undefined {
  for (let n = button()?.parent; n; n = n.parent) {
    const t = StyleSheet.flatten(n.props.style)?.transform as { translateY?: number }[] | undefined;
    const y = t?.find((x) => x.translateY !== undefined)?.translateY;
    if (y !== undefined) return y;
  }
  return undefined;
}

beforeEach(async () => {
  resetMeraButtonCorner();
  useSubscriptionStore.getState().reset();
  resetMeraAi();
  useSubscriptionStore.setState({ serverTier: 'individual' });
  await hydrateMeraButtonCorner();
});
afterEach(() => jest.useRealTimers());

it('waits for the bar, not the bare inset a tab reports first, and appears above it', async () => {
  await mountHost(874);
  expect(button()).toBeNull();
  await act(() => reportTabBarTop(34, 874));
  expect(button()).toBeNull();
  await act(() => reportTabBarTop(83, 874));
  expect(button()).toBeOnTheScreen();
  expect(buttonTop()).toBe(874 - 83 - 13 - 62);
});

it('a bar that never reports does not keep the button away', async () => {
  jest.useFakeTimers();
  await act(() => reportTabBarTop(34, 667));
  await mountHost(667);
  expect(button()).toBeNull();
  await act(() => jest.advanceTimersByTime(BAR_WAIT_MS));
  expect(button()).toBeOnTheScreen();
});
