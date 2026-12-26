// A re-tap of the selected tab scrolls its page to the top, on the real expo-router navigators: native
// tabs, a Stack per tab, TabPages inside. Only the pager and header visuals are faked; a press is the native tab bar host's own event.
// The first tab mounts before any router action has run, so its navigator's state carries no `type` yet.
jest.unmock('expo-router');
// Untransformable RN codegen specs the router's test renderer reaches.
jest.mock('react-native/src/private/components/safeareaview/specs/RCTSafeAreaViewNativeComponent', () => ({ __esModule: true, default: 'SafeAreaView' }));
jest.mock('react-native/src/private/components/debuggingoverlay/specs/DebuggingOverlayNativeComponent', () => ({ __esModule: true, default: 'DebuggingOverlay', Commands: {} }));

jest.mock('@/lib/hooks/use-collapsible-header', () => ({
  useCollapsibleHeader: () => ({
    scrollHandler: () => {},
    headerStyle: {},
    onHeaderLayout: () => {},
    headerHeight: 0,
    reveal: () => {},
    resetScrollOrigin: () => {},
    hidden: { value: false },
  }),
}));
jest.mock('@/components/custom/nav/PageStrip', () => ({ __esModule: true, default: () => null, HEADER_BOTTOM_PAD: 0, HEADER_SIDE_PAD: 0, HEADER_TOP_PAD: 0 }));
jest.mock('@/components/custom/nav/PagePager', () => ({
  __esModule: true,
  default: ({ index, renderPanel }: { index: number; renderPanel: (i: number, a: boolean) => React.ReactNode }) => renderPanel(index, true),
}));
jest.mock('@/lib/motion-gate', () => ({ useMotionAllowed: () => false }));
jest.mock('@/lib/navigation/resume-spot', () => ({ noteActivePage: jest.fn() }));

import { act, fireEvent, screen as rendered } from '@testing-library/react-native';
import { Stack, useFocusEffect } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';
import { renderRouter } from 'expo-router/testing-library';
import React, { useCallback, useRef, useState } from 'react';
import { Text } from 'react-native';

import { usePageScrollTarget } from '@/components/custom/nav/page-scroll';
import TabPages from '@/components/custom/nav/TabPages';
import { setPendingPage } from '@/components/custom/nav/navigate-to-page';
import type { PageId, TabId } from '@/components/custom/nav/page-registry';

const scrolls: string[] = [];
function List({ tab }: { tab: string }) {
  const ref = useRef({ scrollToOffset: () => scrolls.push(tab) });
  usePageScrollTarget(ref);
  return null;
}

const screen = (tab: TabId, page: PageId) =>
  function Screen() {
    return <TabPages tab={tab} pages={[{ id: page, label: page }]} renderPage={() => <List tab={tab} />} />;
  };

async function mount(order: TabId[]) {
  await renderRouter(
    {
      _layout: () => <NativeTabs>{order.map((name) => <NativeTabs.Trigger key={name} name={name} />)}</NativeTabs>,
      'feed/_layout': () => <Stack />,
      'feed/index': screen('feed', 'feed'),
      'stories/_layout': () => <Stack />,
      'stories/index': screen('stories', 'stories'),
    },
    { initialUrl: `/${order[0]}` },
  );
}

// What the native bar sends for a tap, also on the tab already selected.
async function press(tab: TabId) {
  const isHost = (n: { type: string }) => n.type === 'RNSTabsHostIOS';
  const root = rendered.root!;
  const host = isHost(root as never) ? root : root.queryAll(isHost as never)[0];
  await fireEvent(host, 'tabSelected', { nativeEvent: { selectedScreenKey: tab, provenance: 0, actionOrigin: 'user' } });
}

beforeEach(() => {
  scrolls.length = 0;
});

it.each([
  ['paid order, For you first', ['feed', 'stories'] as TabId[]],
  ['Free order, Stories first', ['stories', 'feed'] as TabId[]],
])('%s: each tab scrolls once per re-tap, and a switch does not', async (_name, order) => {
  const [first, later] = order;
  await mount(order);

  await press(first);
  expect(scrolls).toEqual([first]);

  await press(later);
  expect(scrolls).toEqual([first]);
  await press(later);
  expect(scrolls).toEqual([first, later]);

  await press(first);
  await press(first);
  expect(scrolls).toEqual([first, later, first]);
});

// Explore is mounted by the native bar before it is ever seen, and only knows the reader's countries
// once it is focused: the page a shortcut asked for appears after the focus, not with it.
function Explore() {
  const [pages, setPages] = useState<PageId[]>(['world']);
  useFocusEffect(
    useCallback(() => {
      const timer = setTimeout(() => setPages(['world', 'country:NLD']), 0);
      return () => clearTimeout(timer);
    }, []),
  );
  return <TabPages tab="world" pages={pages.map((id) => ({ id, label: id }))} renderPage={({ pageId }) => <Text>shows {pageId}</Text>} />;
}

it.each([
  ['a page asked for on the first visit opens once it exists', 'country:NLD' as PageId, 'shows country:NLD'],
  ['a plain first visit opens World', null, 'shows world'],
])('%s', async (_name, page, shown) => {
  await renderRouter(
    {
      _layout: () => <NativeTabs>{['feed', 'world'].map((name) => <NativeTabs.Trigger key={name} name={name} />)}</NativeTabs>,
      'feed/_layout': () => <Stack />,
      'feed/index': screen('feed', 'feed'),
      'world/_layout': () => <Stack />,
      'world/index': Explore,
    },
    { initialUrl: '/feed' },
  );
  if (page) await act(async () => { setPendingPage(page); });
  await press('world');
  expect(await rendered.findByText(shown)).toBeTruthy();
});
