// The Mera button's tap opens the chat, which hides the button. On iOS, unmounting its gesture detector
// while that tap is still ending makes every field lose its first tap after typing (react-native-gesture-handler
// 3.3), so the host hides the button at once and unmounts it a moment later.
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { hydrateMeraButtonCorner, resetMeraButtonCorner } from '@/components/custom/mera-button/corner';
import MeraButtonHost from '@/components/custom/mera-button/MeraButtonHost';
import { reportTabBarTop } from '@/lib/navigation/tab-bar';
import { useFloatingChatStore } from '@/lib/stores/floating-chat-store';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { resetMeraAi } from '@/lib/subscription/use-mera-ai';

jest.mock('expo-router', () => ({ useSegments: () => ['logged-in', 'app_container', 'feed'] }));
jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-keyboard-controller', () => require('react-native-keyboard-controller/jest'));

const button = () => screen.queryByTestId('mera-button', { includeHiddenElements: true });

afterEach(() => jest.useRealTimers());

it('hides under the chat at once, and unmounts only when the tap is over', async () => {
  resetMeraButtonCorner();
  useFloatingChatStore.getState().reset();
  useSubscriptionStore.getState().reset();
  resetMeraAi();
  useSubscriptionStore.setState({ serverTier: 'individual' });
  await hydrateMeraButtonCorner();
  reportTabBarTop(83, 874);
  await render(<MeraButtonHost />, { wrapper: GestureHandlerRootView });
  let overlay = screen.root!;
  while (!overlay.props.onLayout) overlay = overlay.children[0] as typeof overlay;
  await fireEvent(overlay, 'layout', { nativeEvent: { layout: { width: 402, height: 874, x: 0, y: 0 } } });
  expect(button()).toBeVisible();

  jest.useFakeTimers();
  await act(() => useFloatingChatStore.getState().expand());
  expect(button()).toBeOnTheScreen();
  expect(button()).not.toBeVisible();

  await act(() => jest.advanceTimersByTime(300));
  expect(button()).toBeNull();

  await act(() => useFloatingChatStore.getState().collapse());
  expect(button()).toBeVisible();
});
