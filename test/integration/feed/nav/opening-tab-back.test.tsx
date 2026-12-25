// Android Back on the tabs (nav/use-opening-tab-back.ts).
import { renderHook } from '@testing-library/react-native';
import { router, useSegments } from 'expo-router';
import { BackHandler } from 'react-native';

import { useOpeningTabBack } from '@/components/custom/nav/use-opening-tab-back';
import { useFloatingChatStore } from '@/lib/stores/floating-chat-store';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';

let press: () => boolean;
const at = (...rest: string[]) => jest.mocked(useSegments).mockReturnValue(['logged-in', ...rest] as never);
const tab = (name: string) => at('app_container', name);

async function open(name: string) {
  tab(name);
  const view = await renderHook(() => useOpeningTabBack());
  return async (...rest: string[]) => {
    at(...rest);
    await view.rerender(undefined);
  };
}

beforeEach(() => {
  useSubscriptionStore.getState().reset();
  useFloatingChatStore.setState({ isExpanded: false });
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
    press = handler as () => boolean;
    return { remove: jest.fn() };
  });
});
afterEach(() => jest.restoreAllMocks());

it('goes from another tab to the opening tab, and leaves the app from there', async () => {
  const go = await open('world');
  expect(press()).toBe(false);
  await go('app_container', 'feed');
  expect(press()).toBe(true);
  expect(router.navigate).toHaveBeenCalledWith('/logged-in/app_container/world');
});

it('leaves a pushed screen, in a tab or over them, to the navigator', async () => {
  const go = await open('world');
  await go('app_container', 'feed', 'fact');
  expect(press()).toBe(false);
  await go('article-detail');
  expect(press()).toBe(false);
  expect(router.navigate).not.toHaveBeenCalled();
});

it('closes the open chat first', async () => {
  const go = await open('world');
  await go('app_container', 'library');
  useFloatingChatStore.setState({ isExpanded: true });
  expect(press()).toBe(true);
  expect(useFloatingChatStore.getState().isExpanded).toBe(false);
  expect(router.navigate).not.toHaveBeenCalled();
});

it('never goes back to a For you that has since locked', async () => {
  const go = await open('feed');
  useSubscriptionStore.setState({ serverTier: 'none' });
  await go('app_container', 'library');
  expect(press()).toBe(true);
  expect(router.navigate).toHaveBeenCalledWith('/logged-in/app_container/world');
});
