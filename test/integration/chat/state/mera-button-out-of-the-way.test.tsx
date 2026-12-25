// The Mera button steps aside while the reader scrolls down, returns with a short scroll up or another
// screen, stays for screen readers, and never slides because a bar was measured late. The real host and
// scroll hook; reanimated's scroll handler is handed back as plain functions, and expo-router's segments
// and the screen reader flag are native edges driven here.
import React from 'react';
import { AccessibilityInfo, Dimensions } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { withSpring } from 'react-native-reanimated';
import { hydrateMeraButtonCorner, resetMeraButtonCorner, setMeraCorner } from '@/components/custom/mera-button/corner';
import MeraButtonHost from '@/components/custom/mera-button/MeraButtonHost';
import { clearSurface, reportHeaderBottom, reportSurface, resetCurrentSurface } from '@/components/custom/nav/current-surface';
import { useCollapsibleHeader } from '@/lib/hooks/use-collapsible-header';
import { setMeraButtonAway } from '@/lib/navigation/mera-button-away';
import { reportTabBarTop } from '@/lib/navigation/tab-bar';
import { useFloatingChatStore } from '@/lib/stores/floating-chat-store';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { resetMeraAi } from '@/lib/subscription/use-mera-ai';

let mockTab = 'feed';
jest.mock('expo-router', () => ({ useSegments: () => ['logged-in', 'app_container', mockTab] }));
jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-keyboard-controller', () => require('react-native-keyboard-controller/jest'));
jest.mock('react-native-reanimated', () => ({
  ...jest.requireActual('react-native-reanimated/mock'),
  __esModule: true,
  useAnimatedScrollHandler: (h: unknown) => h,
  withSpring: jest.fn((v: number) => v),
}));

const button = () => screen.queryByTestId('mera-button', { includeHiddenElements: true });
const tip = () => screen.queryByTestId('mera-button-tooltip', { includeHiddenElements: true });

type Handler = { onBeginDrag: (e: object) => void; onScroll: (e: object) => void };
let list: Handler;
let header: { value: number };
function List({ onHook }: { onHook: (h: ReturnType<typeof useCollapsibleHeader>) => void }) {
  onHook(useCollapsibleHeader());
  return null;
}

async function mountHost(withList = false) {
  const view = await render(<>{withList ? <List onHook={(h) => { list = h.scrollHandler as unknown as Handler; header = h.hidden; }} /> : null}<MeraButtonHost /></>, { wrapper: GestureHandlerRootView });
  let overlay = screen.root!;
  while (!overlay.props.onLayout) overlay = overlay.children[0] as typeof overlay;
  await fireEvent(overlay, 'layout', { nativeEvent: { layout: { width: 402, height: 874, x: 0, y: 0 } } });
  return view;
}

beforeEach(async () => {
  mockTab = 'feed';
  resetCurrentSurface();
  setMeraButtonAway(false);
  resetMeraButtonCorner();
  useFloatingChatStore.getState().reset();
  useSubscriptionStore.getState().reset();
  resetMeraAi();
  useSubscriptionStore.setState({ serverTier: 'individual' });
  await hydrateMeraButtonCorner();
  reportTabBarTop(83, 874);
});
afterEach(() => jest.restoreAllMocks());

const at = (y: number) => ({ contentOffset: { y }, contentSize: { height: 5000 }, layoutMeasurement: { height: 800 } });

it('leaves while a list scrolls down and returns after a short scroll up, far from the top', async () => {
  const view = await mountHost(true);
  const scrollTo = (...ys: number[]) => act(() => ys.forEach((y) => list.onScroll(at(y))));

  await act(() => list.onBeginDrag({}));
  await scrollTo(10, 20);
  expect(button()).toBeOnTheScreen();
  await scrollTo(400, 900);
  expect(button()).toBeNull();
  await scrollTo(895, 880);
  expect(button()).toBeOnTheScreen();

  // Another screen brought it back; the next drag down on the same list hides it again.
  await scrollTo(1500);
  await act(() => setMeraButtonAway(false));
  await act(() => list.onBeginDrag({}));
  await scrollTo(1600);
  expect(button()).toBeNull();

  // The list went away while scrolled down.
  await view.rerender(<>{null}<MeraButtonHost /></>);
  expect(button()).toBeOnTheScreen();
});

it.each([
  ['shorter than the screen', { contentSize: { height: 500 }, layoutMeasurement: { height: 800 } }],
  ['not measured yet', { contentSize: { height: 0 }, layoutMeasurement: { height: 0 } }],
])('a bounce on a list %s moves neither the button nor the header', async (_name, size) => {
  await mountHost(true);
  for (const y of [10, 40, 90, 60, 20, 0]) {
    await act(() => list.onScroll({ contentOffset: { y }, ...size }));
    expect(header.value).toBe(0);
    expect(button()).toBeOnTheScreen();
  }
});

it('returns on another tab or page', async () => {
  const view = await mountHost();
  await act(() => setMeraButtonAway(true));
  expect(button()).toBeNull();
  mockTab = 'world';
  await view.rerender(<>{null}<MeraButtonHost /></>);
  expect(button()).toBeOnTheScreen();

  await act(() => setMeraButtonAway(true));
  expect(button()).toBeNull();
  await act(() => reportSurface('world'));
  expect(button()).toBeOnTheScreen();
});

it('never leaves for a screen reader', async () => {
  jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockResolvedValue(true);
  await mountHost();
  await act(() => setMeraButtonAway(true));
  expect(button()).toBeOnTheScreen();
});

it('a header measured late places it without a slide; a new corner springs', async () => {
  await mountHost();
  jest.mocked(withSpring).mockClear();
  await act(() => reportHeaderBottom('tab:feed', 180));
  expect(withSpring).not.toHaveBeenCalled();
  await act(() => setMeraCorner('tl'));
  expect(withSpring).toHaveBeenCalled();
});

it('the follow tip goes with the Stories tab, before the next tab has reported a page', async () => {
  mockTab = 'stories';
  const view = await mountHost();
  await act(() => reportSurface('stories'));
  await act(() => new Promise((r) => setTimeout(r, 50)));
  expect(tip()).toHaveTextContent('meraButton.tooltipStories');

  mockTab = 'world';
  await act(() => clearSurface('stories'));
  await view.rerender(<>{null}<MeraButtonHost /></>);
  expect(screen.queryByText('meraButton.tooltipStories', { includeHiddenElements: true })).toBeNull();
});

// On a short phone the bubble lies over About you's example lines.
it('leaves the hint off About you on a short phone only', async () => {
  const window = Dimensions.get('window');
  reportSurface('profile');
  await mountHost();
  await waitFor(() => expect(tip()).toBeTruthy());
  await act(async () => Dimensions.set({ window: { ...window, width: 375, height: 667 } }));
  expect(tip()).toBeNull();
  expect(button()).toBeTruthy();
  await act(async () => reportSurface('feed'));
  expect(tip()).toBeTruthy();
  await act(async () => Dimensions.set({ window }));
});
