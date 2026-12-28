// The Feed's order, from the chip at the end of its count row (owner): Picked by Mera until the reader
// changes it, By priority, Newest first. A sort, never a filter. In the last two, what arrives above a
// reader in the middle of the list never moves what they look at. The real chip and useFeedScreen over
// the real stores; the scroll and the rows on screen are reported as the list does.
import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { DashboardStatsCard } from '@/components/custom/for-you/DashboardStatsCard';
import { setFeedSort, useFeedStatusCard } from '@/components/custom/for-you/feed-status-card';
import { loadSuggestions } from '@/lib/database/services/article-suggestion-reads';
import { initI18nEn, setAppState } from '@/test/helpers';
import { openChoiceMenu } from '../nav/choice-menu-support';
import { HIGH, LOW, MEDIUM, act, hydrateSuggestions, renderFeed, resetFeedStores, scoreRow, seedArticles, seedComplete, waitFor } from './support';

jest.mock('react-native/Libraries/Modal/Modal', () => {
  const { View } = jest.requireActual('react-native');
  return { __esModule: true, default: ({ visible, children }: { visible: boolean; children: unknown }) => (visible ? <View>{children}</View> : null) };
});
jest.mock('@/components/custom/MeraLogo', () => () => null);
// The scroll handlers run and a shared value outlives its render, as in the app.
jest.mock('react-native-reanimated', () => {
  const mock = jest.requireActual('react-native-reanimated/mock');
  return {
    ...mock,
    useSharedValue: (init: unknown) => jest.requireActual('react').useState(() => mock.useSharedValue(init))[0],
    useAnimatedScrollHandler: (handlers: unknown) => handlers,
    useComposedEventHandler: (all: ({ onScroll?: (e: object) => void } | null)[]) => (e: object) => all.forEach((h) => h?.onScroll?.(e)),
  };
});

jest.setTimeout(20_000);
beforeAll(initI18nEn);
beforeEach(async () => {
  setAppState('active');
  setFeedSort('mera');
  await resetFeedStores();
});

type Feed = Awaited<ReturnType<typeof renderFeed>>;
const hoursAgo = (h: number) => ({ pubDate: new Date(Date.now() - h * 3600_000).toISOString() });

/** Picks an order on the bar's own chip. */
async function pick(option: string) {
  await render(<DashboardStatsCard testID="feed-status-card" sortable />);
  await openChoiceMenu('feed-sort', ['mera', 'priority', 'newest']);
  await act(async () => {
    await fireEvent.press(screen.getByTestId(`feed-sort-${option}`));
  });
}

async function scrollTo(feed: Feed, y: number, ids: readonly string[]) {
  await act(() => (feed.result.current.onScroll as unknown as (e: object) => void)({ contentOffset: { y } }));
  const changed = feed.ids().map((key) => ({ key, isViewable: ids.includes(key) }));
  for (const pair of feed.result.current.viewabilityConfigCallbackPairs) {
    await act(() => pair.onViewableItemsChanged({ changed } as never));
  }
}

it('the chip changes the order of the same stories, unread ones still last, and goes to the top', async () => {
  await seedComplete([
    ['highOld', HIGH, hoursAgo(30)],
    ['medNew', MEDIUM, hoursAgo(1)],
    ['lowNewest', LOW, hoursAgo(0.5)],
    ['highNew', 0.81, hoursAgo(5)],
  ]);
  await seedArticles([{ id: 'unread', title: 'Ferry strike disrupts the island crossings' }]);
  await hydrateSuggestions();
  const feed = await renderFeed();
  // Picked by Mera, untouched: importance fading with age, Low after the rest.
  const mera = ['medNew', 'highNew', 'highOld', 'lowNewest', 'unread'];
  await waitFor(() => expect(feed.ids()).toEqual(mera));
  expect(useFeedStatusCard.getState().sort).toBe('mera');
  const scrollToOffset = jest.fn();
  (feed.result.current.listRef as { current: unknown }).current = { scrollToOffset };

  await pick('priority');
  await waitFor(() => expect(feed.ids()).toEqual(['highNew', 'highOld', 'medNew', 'lowNewest', 'unread']));
  expect(feed.result.current.picksCount).toBe(4);
  await waitFor(() => expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 0, animated: false }));

  await pick('newest');
  await waitFor(() => expect(feed.ids()).toEqual(['lowNewest', 'medNew', 'highNew', 'highOld', 'unread']));

  await pick('mera');
  await waitFor(() => expect(feed.ids()).toEqual(mera));
});

it('no chip while the Feed has no stories', async () => {
  await render(<DashboardStatsCard testID="feed-status-card" />);
  expect(screen.queryByTestId('feed-sort-toggle')).toBeNull();
});

it('in the middle of the list, what arrives goes above or below the view, and a card that changes its band there waits', async () => {
  setFeedSort('priority');
  await seedComplete(Array.from({ length: 12 }, (_, i) => [`m${i}`, MEDIUM, hoursAgo(i + 1)] as const));
  await hydrateSuggestions();
  const feed = await renderFeed();
  await waitFor(() => expect(feed.ids()).toHaveLength(12));
  await act(async () => {});
  const view = ['m5', 'm6', 'm7'];
  await scrollTo(feed, 2000, view);
  const inView = () => feed.ids().slice(feed.ids().indexOf('m5'), feed.ids().indexOf('m5') + 3);

  await seedComplete([...Array.from({ length: 5 }, (_, i) => [`h${i}`, HIGH, hoursAgo(i + 1)] as const), ['low', LOW, hoursAgo(1)]]);
  await act(() => hydrateSuggestions());
  // A few at a time, the view whole at every step; then all of them, in order.
  await waitFor(() => {
    expect(inView()).toEqual(view);
    expect(feed.ids()).toHaveLength(18);
  });
  expect(feed.ids().slice(0, 6)).toEqual(['h0', 'h1', 'h2', 'h3', 'h4', 'm0']);
  expect(feed.ids().at(-1)).toBe('low');
  expect(feed.result.current.held).toBe(0);

  const m6 = (await loadSuggestions()).find((r) => r.articleId === 'm6')!;
  await scoreRow(m6._id, HIGH);
  await act(() => hydrateSuggestions());
  await act(() => new Promise((done) => setTimeout(done, 400)));
  expect(feed.result.current.liveById.get(m6._id)?.relevance).toBe(HIGH);
  expect(inView()).toEqual(view);
  await scrollTo(feed, 3000, ['m9', 'm10']);
  await waitFor(() => expect(feed.ids().slice(0, 7)).toEqual(['h0', 'h1', 'h2', 'h3', 'h4', 'm6', 'm0']));
});
