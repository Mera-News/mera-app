// Stories that land while nobody is looking at the Feed: a list no one has seen opens already
// sorted, and one the reader has seen is where they left it. Driven through useFeedScreen with the
// real stores and the list's own viewability pairs, which keep reporting behind another page.
import { loadSuggestions } from '@/lib/database/services/article-suggestion-reads';
import { useFeedOrderStore } from '@/lib/stores/feed-order-store';
import { setAppState } from '@/test/helpers';
import {
  HIGH,
  LOW,
  MEDIUM,
  act,
  arrive,
  hydrateSuggestions,
  renderFeed,
  resetFeedStores,
  scoreRow,
  seedArticles,
  seedComplete,
  useStrictClock,
  waitFor,
} from './support';

jest.setTimeout(20_000);

beforeEach(async () => {
  setAppState('active');
  await resetFeedStores();
});

type Feed = Awaited<ReturnType<typeof renderFeed>>;

const FETCHED = {
  low1: 'Ferry strike disrupts the island crossings',
  low2: 'Library opens its archive of wartime letters',
  med: 'Tidal power trial doubles its output target',
  high: 'Bakers protest a sudden flour price jump',
  wait: 'Cyclists win a protected lane downtown',
};

/** The first sync's download: every article is listed unread, then Mera reads them in place. */
async function firstSyncDownloads() {
  await seedArticles(Object.entries(FETCHED).map(([id, title]) => ({ id, title })));
  await act(() => hydrateSuggestions());
}

async function meraReads(id: string, relevance: number) {
  const row = (await loadSuggestions()).find((s) => s.articleId === id)!;
  await act(async () => {
    await scoreRow(row._id, relevance);
    await hydrateSuggestions();
  });
  await act(async () => {});
}

/** The list reports exactly these rows on screen, as it does behind another page too. */
async function reports(feed: Feed, ids: readonly string[]) {
  const changed = feed.ids().map((key) => ({ key, isViewable: ids.includes(key) }));
  for (const pair of feed.result.current.viewabilityConfigCallbackPairs) {
    await act(() => pair.onViewableItemsChanged({ changed } as never));
  }
}

const SORTED = ['high', 'med', 'low2', 'low1', 'wait'];

async function firstSyncRuns(feed: Feed) {
  await firstSyncDownloads();
  await reports(feed, feed.ids().slice(0, 2));
  await meraReads('low1', LOW);
  await meraReads('low2', LOW);
  await reports(feed, feed.ids().slice(0, 2));
  await meraReads('med', MEDIUM);
  await meraReads('high', HIGH);
  await reports(feed, feed.ids().slice(0, 2));
}

it.each([
  ['never opened', false],
  ['opened while it was still empty', true],
])('the first sync ran while the reader was elsewhere, the Feed %s: it opens sorted, no pill', async (_label, openedEmpty) => {
  const feed = await renderFeed(openedEmpty);
  await feed.focus(false);
  const scrollToOffset = jest.fn();
  (feed.result.current.listRef as { current: unknown }).current = { scrollToOffset };
  await firstSyncRuns(feed);
  // The list keeps its visible rows in place when others land above them: back to the top.
  await waitFor(() => expect(scrollToOffset).toHaveBeenLastCalledWith({ offset: 0, animated: false }));
  // Already in order behind the other page, so nothing re-sorts in view.
  expect(feed.ids()).toEqual(SORTED);

  await feed.focus(true);
  await act(async () => {});
  expect(feed.ids()).toEqual(SORTED);
  expect(feed.result.current.held).toBe(0);
});

it('the first sync ran with the app in the background: it opens sorted, no pill', async () => {
  const feed = await renderFeed();
  await act(() => setAppState('background'));
  await firstSyncRuns(feed);
  await act(() => setAppState('active'));
  await act(async () => {});

  expect(feed.ids()).toEqual(SORTED);
  expect(feed.result.current.held).toBe(0);
});

it('once the reader has seen the opened list, a new High no longer moves it', async () => {
  const feed = await renderFeed(false);
  await firstSyncRuns(feed);
  await feed.focus(true);
  await feed.focus(false);
  await arrive([['late', HIGH]]);
  await feed.focus(true);
  await waitFor(() => expect(feed.ids()).toContain('late'));

  expect(feed.ids().slice(0, 4)).toEqual(SORTED.slice(0, 4));
  expect(feed.result.current.held).toBe(1);
});

const SEEN = [...Array.from({ length: 8 }, (_, i) => [`m${i}`, MEDIUM] as const), ['l0', LOW], ['l1', LOW], ['l2', LOW], ['l3', LOW]] as const;

it.each([
  ['at the top', 0],
  ['scrolled down', 5],
])('a reader %s who visits another tab or an article comes back to unmoved rows', async (_label, from) => {
  await seedComplete(SEEN);
  await hydrateSuggestions();
  const feed = await renderFeed();
  await waitFor(() => expect(feed.ids()).toHaveLength(SEEN.length));
  const before = feed.ids();
  await reports(feed, before.slice(from, from + 3));
  const scrollToOffset = jest.fn();
  (feed.result.current.listRef as { current: unknown }).current = { scrollToOffset };

  await feed.focus(false);
  await arrive([['late', HIGH]]);
  await act(async () => {});
  expect(feed.ids()).toEqual(before);
  await feed.focus(true);
  await waitFor(() => expect(feed.ids()).toContain('late'));
  await act(() => new Promise((r) => requestAnimationFrame(() => r(null))));

  // The rows on screen and one screen below them.
  expect(feed.ids().slice(0, from + 6)).toEqual(before.slice(0, from + 6));
  expect(scrollToOffset).not.toHaveBeenCalled();
});

it('rows the list reports behind another page are neither shown nor read', async () => {
  await seedComplete([['h', HIGH], ['l0', LOW], ['l1', LOW], ['l2', LOW]]);
  await hydrateSuggestions();
  const feed = await renderFeed();
  await waitFor(() => expect(feed.ids()).toHaveLength(4));
  await reports(feed, ['h', 'l0']);
  await arrive([['late', HIGH]]);
  await waitFor(() => expect(feed.result.current.held).toBe(1));

  await feed.focus(false);
  feed.result.current.registerRow('late')({ measureInWindow: (cb: (...a: number[]) => void) => cb(0, 200, 300, 100) } as never);
  useStrictClock();
  await reports(feed, ['late']);
  jest.setSystemTime(Date.now() + 60_000);
  await reports(feed, ['h', 'l0']);
  await feed.focus(true);
  await feed.focus(false);

  expect(feed.result.current.held).toBe(1);
  expect(useFeedOrderStore.getState().cardStates).toEqual({});
});
