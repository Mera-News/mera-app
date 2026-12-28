// Stories and Settings are one page each: TabPages draws the tab's heading (PageStrip's `title`
// variant), never a segmented track. TabPages and PageStrip are real; the pager, the collapsing
// header and the pages' own screens are faked.
import { fireEvent, render } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import StoriesPages from '@/components/custom/tracked-stories/StoriesPages';
import { YouPages } from '@/components/custom/you/YouPages';
import { resetPendingPage } from '@/components/custom/nav/navigate-to-page';
import { beginSetup, endSetup, setSetupStep } from '@/lib/setup/setup-store';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  router: { push: (href: string) => mockPush(href) },
  useIsFocused: () => true,
  useFocusEffect: () => undefined,
  useNavigation: () => ({ isFocused: () => true }),
  useRoute: () => ({ key: 'stories-1' }),
}));
jest.mock('@/lib/navigation/resume-spot', () => ({ noteActivePage: () => undefined }));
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
// A tab not visited yet reports insets of 0 on iOS once a keyboard has opened; the window's own are right.
jest.mock('react-native-safe-area-context', () => ({
  initialWindowMetrics: { insets: { top: 62, bottom: 34, left: 0, right: 0 }, frame: { x: 0, y: 0, width: 402, height: 874 } },
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock('@/lib/haptics', () => ({ hapticSelection: jest.fn() }));
jest.mock('@/lib/motion-gate', () => ({ useMotionAllowed: () => false }));
jest.mock('@/components/custom/nav/PagePager', () => ({
  __esModule: true,
  default: ({ count, index, renderPanel }: { count: number; index: number; renderPanel: (i: number, a: boolean) => React.ReactNode }) => {
    const { View } = require('react-native');
    return <View>{Array.from({ length: count }, (_, i) => <View key={i}>{renderPanel(i, i === index)}</View>)}</View>;
  },
}));
jest.mock('@/components/custom/tracked-stories/TrackedStoriesScreen', () => () => null);
jest.mock('@/components/custom/config-mera/AppPreferencesTab', () => () => null);
jest.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string) => ({ 'nav.page.stories': 'Stories', 'tabs.settings': 'Settings' })[k] ?? k }),
}));

beforeEach(() => resetPendingPage());

it.each([
  ['Stories', () => <StoriesPages />],
  ['Settings', () => <YouPages />],
])('%s shows its heading and no segmented track', async (heading, ui) => {
  const screen = await render(ui());
  expect(screen.getByTestId('page-strip-title')).toHaveTextContent(heading);
  expect(screen.queryByTestId('page-strip-track')).toBeNull();
  expect(screen.queryByTestId('page-strip-pills')).toBeNull();
});

it('keeps the heading below the clock when the tab first reports no insets', async () => {
  const { getByTestId } = await render(<StoriesPages />);
  let node = getByTestId('page-strip-title').parent;
  while (node && StyleSheet.flatten(node.props.style)?.paddingTop === undefined) node = node.parent;
  expect(StyleSheet.flatten(node!.props.style).paddingTop).toBeGreaterThanOrEqual(62);
});

it('Stories carries the news search in its corner, Settings does not', async () => {
  const settings = await render(<YouPages />);
  expect(settings.queryByTestId('page-strip-search')).toBeNull();
  await settings.unmount();
  const { getByTestId } = await render(<StoriesPages />);
  await fireEvent.press(getByTestId('page-strip-search'));
  expect(mockPush).toHaveBeenCalledWith('/logged-in/search');
});

it('in setup the search is drawn only: it would lead out of the question', async () => {
  beginSetup('u1');
  setSetupStep('follow');
  const { getByTestId, queryByTestId } = await render(<StoriesPages />);
  expect(queryByTestId('page-strip-search')).toBeNull();
  await fireEvent.press(getByTestId('page-strip-search', { includeHiddenElements: true }));
  expect(mockPush).not.toHaveBeenCalled();
  endSetup();
});
