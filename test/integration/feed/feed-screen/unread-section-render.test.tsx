// FeedScreen's side of the Unread section (the list itself is useFeedScreen's, see
// unread-section.test.ts, so the hook is faked here with the shape it returns): the header over the
// first not-read card names how many articles Mera has not read, a leaving card holds a second and
// then goes, the Discarded section is collapsed at the end, the end card offers Add a fact over
// Refresh with the shortcuts under it, and the held state keeps its upgrade.
import React from 'react';
import { View } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import FeedScreen from '@/components/custom/feed/FeedScreen';
import { setFeedShow, useFeedViewPrefs } from '@/components/custom/feed/feed-view-prefs';
import { newFeedRowSession } from '@/components/custom/feed/feed-row-display';
import { setNotReadWaiting } from '@/components/custom/for-you/feed-status-card';
import type { FeedListItem } from '@/lib/stores/feed-list-selector';
import type { ForYouSuggestion } from '@/lib/stores/for-you-store';
import { initI18nEn } from '@/test/helpers';

let mockMotion = true;
jest.mock('@/lib/motion-gate', () => ({ ...jest.requireActual('@/lib/motion-gate'), useMotionAllowed: () => mockMotion }));
let mockUpgradeFrom: 'starter' | 'individual' | null = null;
jest.mock('@/components/custom/for-you/ReadHoldUpgradeButton', () => {
  const R = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: (p: { testID?: string }) => R.createElement(View, { testID: p.testID }),
    useUpgradeFrom: () => mockUpgradeFrom,
  };
});
let mockCard: React.ReactElement | null = null;
jest.mock('@/components/custom/for-you/DashboardStatsCard', () => ({ useStatsCardItem: () => mockCard }));
jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
const mockOpenAddFactSheet = jest.fn();
jest.mock('@/components/custom/sheets/sheet-store', () => ({ openAddFactSheet: () => mockOpenAddFactSheet() }));
let mockShortcutsReading: boolean[] = [];
jest.mock('@/components/custom/feed/FeedShortcuts', () => {
  const R = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: (p: { reading: boolean }) => {
      mockShortcutsReading.push(p.reading);
      return R.createElement(View, { testID: 'feed-shortcuts' });
    },
  };
});
jest.mock('expo-router', () => {
  const Link = ({ children }: { children: React.ReactElement }) => children;
  Link.AppleZoom = ({ children }: { children: React.ReactElement }) => children;
  const nav = jest.requireActual('expo-router/react-navigation');
  return {
    __esModule: true,
    Link,
    router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => false },
    useRouter: () => ({ push: jest.fn() }),
    usePathname: () => '/',
    useLocalSearchParams: () => ({}),
    useSegments: () => [],
    useFocusEffect: () => {},
    useIsFocused: () => true,
    useNavigation: nav.useNavigation,
    useRoute: nav.useRoute,
  };
});

const TITLES: Record<string, string> = {
  pick: 'Parliament approves coastal flood barrier funding',
  u1: 'Ferry strike disrupts the island crossings',
  u2: 'Glacier retreat measured at record pace',
  d1: 'Chess federation reverses its ruling on rapid titles',
};
const row = (id: string, extra: Partial<ForYouSuggestion> = {}) =>
  ({
    _id: id,
    articleId: id,
    status: 'complete',
    relevance: 0.9,
    reason: 'You cross on this ferry.',
    title_en: TITLES[id],
    title_original: null,
    language_code: 'en',
    country_code: 'NL',
    publication_name: `Paper ${id}`,
    image_url: null,
    clusters: [],
    userTopicIds: [],
    matchedTopics: [],
    firstPubDate: new Date().toISOString(),
    createdAt: new Date().toISOString(),
    ...extra,
  }) as unknown as ForYouSuggestion;
const item = (s: ForYouSuggestion): FeedListItem =>
  ({ id: s._id, suggestion: s, memberCount: 1, attachedCount: 0, memberIds: [s._id], breaking: false, score: 1 }) as FeedListItem;

const pick = item(row('pick'));
const u1 = item(row('u1', { status: 'unscored', relevance: 0, reason: '' }));
const u2 = item(row('u2', { status: 'unscored', relevance: 0, reason: '' }));
const d1 = item(row('d1', { relevance: 0.1, reason: '' }));

let mockFeed: Record<string, unknown>;
jest.mock('@/components/custom/feed/useFeedScreen', () => ({ useFeedScreen: () => mockFeed }));
const onLeaveGone = jest.fn();
const toggleDiscarded = jest.fn();
function feed(over: Record<string, unknown> = {}) {
  const listData = [pick, u1, u2];
  mockFeed = {
    listRef: { current: null },
    listData,
    picksCount: 1,
    show: 'all',
    noteHeldLine: undefined,
    notReadLine: undefined,
    notReadDividerOn: true,
    leavingIds: new Set<string>(),
    onLeaveGone,
    discardedSection: { rows: [], count: 0 },
    discardedOpen: false,
    toggleDiscarded,
    scoredCount: 1,
    allRowsCount: 3,
    held: 0,
    liveById: new Map([pick, u1, u2, d1].map((it) => [it.id, it.suggestion])),
    rowSessionRef: { current: newFeedRowSession() },
    arrivingIdsRef: { current: new Set() },
    arrivalMotion: false,
    newSince: null,
    registerRow: () => () => {},
    viewabilityConfigCallbackPairs: undefined,
    onScrollToIndexFailed: () => {},
    onScroll: undefined,
    pastHeader: false,
    onListHeaderLayout: () => {},
    flushSkips: () => {},
    refreshing: false,
    onRefresh: () => {},
    openSuggestion: () => {},
    markOpenedByLink: () => {},
    onVerdict: () => {},
    onAskMera: () => {},
    onSaveToggled: () => {},
    feedbackHandlers: {},
    warmup: 'ready',
    isLoading: false,
    errorMessage: null,
    noFacts: false,
    isFeedProcessing: false,
    lastProcessingRunFinishedAt: 1,
    emptyHere: false,
    hasRows: true,
    issue: null,
    minimapOn: false,
    minimapRows: [],
    minimapFirst: 0,
    minimapLast: 0,
    jumpToRow: () => {},
    headerHeight: 0,
    windowHeight: 800,
    ...over,
  };
}
const header = { scrollHandler: () => {}, headerHeight: 0, hidden: { value: 0 }, reveal: jest.fn() } as never;
const show = () => render(<FeedScreen active header={header} />);
const advance = (ms: number) => act(async () => void jest.advanceTimersByTime(ms));
const HIDDEN = { includeHiddenElements: true };

beforeAll(initI18nEn);
beforeEach(() => {
  mockMotion = true;
  mockUpgradeFrom = null;
  mockCard = null;
  onLeaveGone.mockClear();
  toggleDiscarded.mockClear();
  mockOpenAddFactSheet.mockClear();
  mockShortcutsReading = [];
  setNotReadWaiting(2);
  jest.useFakeTimers();
});
afterEach(() => {
  setNotReadWaiting(null);
  jest.useRealTimers();
});

it('the Unread header over the first not-read card names how many articles Mera has not read', async () => {
  feed();
  await show();
  expect(screen.getByTestId('feed-not-read-divider')).toHaveTextContent(/2 articles Mera hasn't read/);
  expect(screen.queryByTestId('feed-tail-upgrade')).toBeNull();
});

it('while reading is held, the header keeps the count and the upgrade button', async () => {
  mockUpgradeFrom = 'starter';
  setNotReadWaiting(3);
  feed();
  await show();
  expect(screen.getByTestId('feed-not-read-divider')).toHaveTextContent(/3 articles Mera hasn't read/);
  expect(screen.getByTestId('feed-tail-upgrade')).toBeTruthy();
});

it('with no picks there is no Unread header', async () => {
  feed({ listData: [u1, u2], picksCount: 0, scoredCount: 0 });
  await show();
  expect(screen.queryByTestId('feed-not-read-divider')).toBeNull();
});

it('a leaving card stays a second, hidden from screen readers, then flies off and is gone', async () => {
  feed({ leavingIds: new Set(['u1']) });
  await show();
  const wrapper = screen.getByTestId('feed-leaving', HIDDEN);
  expect(wrapper.props.accessibilityElementsHidden).toBe(true);
  expect(screen.getByTestId('card-u1', HIDDEN)).toBeTruthy();
  await advance(1400);
  expect(onLeaveGone).not.toHaveBeenCalled();
  await advance(100);
  expect(onLeaveGone).toHaveBeenCalledWith('u1');
  // The header stays where it was: it is never part of the leaving card.
  expect(screen.getByTestId('feed-not-read-divider')).toBeTruthy();
});

it('with motion off, a leaving card fades out quicker', async () => {
  mockMotion = false;
  feed({ leavingIds: new Set(['u1']) });
  await show();
  await advance(1150);
  expect(onLeaveGone).toHaveBeenCalledWith('u1');
});

it('the Discarded section is collapsed at the end, a tap asks the session to open it, and open it lists faded cards', async () => {
  // Two stories, so the opened section is inside the list's first render window (4 rows).
  feed({ listData: [pick, u1], discardedSection: { rows: [d1], count: 1 } });
  const view = await show();
  const toggle = screen.getByTestId('feed-discarded-toggle');
  expect(toggle).toHaveTextContent(/Discarded by Mera · 1/);
  expect(toggle.props.accessibilityState).toMatchObject({ expanded: false });
  expect(screen.queryByTestId('card-d1')).toBeNull();
  await fireEvent.press(toggle);
  expect(toggleDiscarded).toHaveBeenCalledTimes(1);
  feed({ listData: [pick, u1], discardedSection: { rows: [d1], count: 1 }, discardedOpen: true });
  await view.rerender(<FeedScreen active header={header} />);
  expect(screen.getByTestId('feed-discarded-toggle').props.accessibilityState).toMatchObject({ expanded: true });
  expect(screen.getByTestId('card-d1')).toBeTruthy();
  expect(screen.getByTestId('feed-discarded-row').props.style).toMatchObject({ opacity: 0.6 });
});

it('an empty list keeps its empty state: no Discarded section is added to it', async () => {
  feed({ listData: [], picksCount: 0, scoredCount: 0, allRowsCount: 0, hasRows: false, isLoading: true, discardedSection: { rows: [d1], count: 1 } });
  await show();
  expect(screen.getByTestId('feed-loading')).toBeTruthy();
  expect(screen.queryByTestId('feed-discarded-toggle')).toBeNull();
});

it('at 0 the Unread header says one true line, and the hidden body only holds its height', async () => {
  setNotReadWaiting(0);
  feed();
  await show();
  expect(screen.getByTestId('feed-not-read-divider')).toHaveTextContent(/Mera has read everything here\./);
  expect(screen.queryByText(/0 articles/, HIDDEN)).toBeNull();
  // Not seen and not spoken.
  expect(screen.queryByText(/hasn't read yet/)).toBeNull();
  expect(screen.getByText(/hasn't read yet/, HIDDEN)).toHaveStyle({ opacity: 0 });
});

it('only a leaving card carries a zIndex, so iOS keeps the list anchored on the row on screen', async () => {
  // A zIndex on every cell reorders Fabric's native children, and MVCP then anchors on the end
  // card: a row shrinking above it pulled the list back mid-drag and slid the header in.
  feed({ leavingIds: new Set(['u1']) });
  await show();
  const cellStyle = screen.getByTestId('feed-list').props.CellRendererComponentStyle as (a: { item: { id: string }; index: number }) => { zIndex: number } | undefined;
  expect(cellStyle({ item: pick, index: 0 })).toBeUndefined();
  expect(cellStyle({ item: u1, index: 1 })?.zIndex).toBeGreaterThan(0);
});

it('Show all articles on the empty picks list puts Show on All', async () => {
  setFeedShow('picks');
  feed({ listData: [], picksCount: 0, show: 'picks' });
  await show();
  await fireEvent.press(screen.getByTestId('feed-show-empty-show-all'));
  expect(useFeedViewPrefs.getState().show).toBe('all');
});

it('no Discarded section when nothing is discarded', async () => {
  feed();
  await show();
  expect(screen.queryByTestId('feed-discarded-toggle')).toBeNull();
});

it('the Feed ends with the Discarded section, then the end card (Add a fact, then Refresh), then the shortcuts with no header', async () => {
  feed({ listData: [pick], discardedSection: { rows: [d1], count: 1 } });
  const view = await show();
  // Every testID in render (document) order.
  const ids: string[] = [];
  const walk = (n: unknown): void => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach(walk);
    const node = n as { props?: { testID?: string }; children?: unknown };
    if (node.props?.testID) ids.push(node.props.testID);
    walk(node.children);
  };
  walk(view.toJSON());
  const at = (id: string) => ids.indexOf(id);
  for (const id of ['feed-discarded-toggle', 'feed-end-card', 'feed-end-add-facts', 'all-caught-up-refresh', 'feed-shortcuts']) {
    expect(at(id)).toBeGreaterThan(-1);
  }
  expect(at('feed-discarded-toggle')).toBeLessThan(at('feed-end-card'));
  expect(at('feed-end-add-facts')).toBeLessThan(at('all-caught-up-refresh'));
  expect(at('all-caught-up-refresh')).toBeLessThan(at('feed-shortcuts'));
  // Never the "While Mera reads" header at the end of a full Feed.
  expect(mockShortcutsReading.length).toBeGreaterThan(0);
  expect(mockShortcutsReading.every((r) => r === false)).toBe(true);
  expect(screen.getByTestId('feed-end-add-facts')).toHaveTextContent('What should Mera know?');
  await fireEvent.press(screen.getByTestId('feed-end-add-facts'));
  expect(mockOpenAddFactSheet).toHaveBeenCalledTimes(1);
});

it('the new-stories pill sits below the Feed bar while it shows, and under the header once it has scrolled away', async () => {
  mockCard = <View testID="feed-bar" />;
  const onListHeaderLayout = jest.fn();
  const over = { held: 3, headerHeight: 100, onListHeaderLayout };
  const topOf = () => {
    let node = screen.getByTestId('feed-new-stories-pill').parent!;
    while (node.props.style?.top === undefined) node = node.parent!;
    return node.props.style.top;
  };
  feed(over);
  const view = await show();
  await fireEvent(screen.getByTestId('feed-bar').parent!, 'layout', { nativeEvent: { layout: { height: 45 } } });
  expect(onListHeaderLayout).toHaveBeenCalledTimes(1);
  expect(topOf()).toBe(153);
  feed({ ...over, pastHeader: true });
  await view.rerender(<FeedScreen active header={header} />);
  expect(topOf()).toBe(108);
});
