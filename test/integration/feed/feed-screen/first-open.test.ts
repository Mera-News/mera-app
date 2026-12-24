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
  finishRun,
  hydrateSuggestions,
  renderFeed,
  resetFeedStores,
  scoreRow,
  seedArticles,
  seedComplete,
  useStrictClock,
  waitFor,
} from './support';

// The scroll handlers run and a shared value outlives its render, as in the app: a scroll moves the
// offset the hook reads.
jest.mock('react-native-reanimated', () => ({
  ...jest.requireActual('react-native-reanimated/mock'),
  useSharedValue: (init: unknown) => jest.requireActual('react').useState(() => ({ value: init }))[0],
  useAnimatedScrollHandler: (handlers: unknown) => handlers,
  useComposedEventHandler: (all: ({ onScroll?: (e: object) => void } | null)[]) => (e: object) =>
    all.forEach((h) => h?.onScroll?.(e)),
}));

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

const SORTED = ['high', 'med', 'low1', 'low2', 'wait'];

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
  await waitFor(() => expect(feed.ids()).toEqual(SORTED));

  await feed.focus(true);
  await act(async () => {});
  expect(feed.ids()).toEqual(SORTED);
  expect(feed.result.current.held).toBe(0);
});

it('opened right after a batch, before the hidden list caught up: sorted at once', async () => {
  const feed = await renderFeed(false);
  await firstSyncRuns(feed);
  await feed.focus(true);

  expect(feed.ids()).toEqual(SORTED);
  expect(feed.result.current.held).toBe(0);
});

it('the rows on screen before a re-sort do not hold the new list as deep as they sank', async () => {
  const ids = Array.from({ length: 16 }, (_, i) => `n${i}`);
  await seedArticles(ids.map((id) => ({ id, title: ['a', 'b', 'c', 'd', 'e'].map((x) => `${id}${x}word`).join(' ') })));
  await hydrateSuggestions();
  const feed = await renderFeed(false);
  await waitFor(() => expect(feed.ids()).toHaveLength(ids.length));
  const top = feed.ids().slice(0, 2);
  await reports(feed, top);
  const rows = await loadSuggestions();
  for (const row of rows) await scoreRow(row._id, top.includes(row.articleId) ? LOW : MEDIUM);
  await act(() => hydrateSuggestions());
  await feed.focus(true);
  await act(async () => {});
  await reports(feed, feed.ids().slice(0, 2));
  await arrive([['late', HIGH]]);
  await waitFor(() => expect(feed.ids()).toContain('late'));

  expect(feed.ids().indexOf('late')).toBeLessThan(10);
});

describe('a new reader who looks at the Feed while the first sync runs, then leaves', () => {
  const leaves = [
    ['for another page', (feed: Feed) => feed.focus(false), (feed: Feed) => feed.focus(true)],
    ['for another app', () => act(() => setAppState('background')), () => act(() => setAppState('active'))],
  ] as const;

  /** Two unread rows on screen, then Mera reads them while the reader is away. */
  async function glanceThenLeave(leave: (feed: Feed) => Promise<unknown>, whileLooking: (feed: Feed) => Promise<unknown> | unknown) {
    const feed = await renderFeed();
    await firstSyncDownloads();
    // eslint-disable-next-line react-hooks/rules-of-hooks -- a clock helper, not a hook
    useStrictClock();
    for (const id of ['high', 'low1']) {
      feed.result.current.registerRow(id)({ measureInWindow: (cb: (...a: number[]) => void) => cb(0, 200, 300, 100) } as never);
    }
    await reports(feed, ['high', 'low1']);
    await whileLooking(feed);
    jest.setSystemTime(Date.now() + 10_000);
    const before = feed.ids();
    await leave(feed);
    await meraReads('high', LOW);
    await meraReads('med', MEDIUM);
    await meraReads('wait', HIGH);
    return { feed, before };
  }

  // Ten seconds on unread rows, and still nothing was read or opened.
  it.each(leaves)('%s: comes back to a sorted list, no pill', async (_label, leave, comeBack) => {
    const { feed } = await glanceThenLeave(leave, () => {});
    await comeBack(feed);
    await act(async () => {});

    expect(feed.ids()).toEqual(['wait', 'med', 'high', 'low1', 'low2']);
    expect(feed.result.current.held).toBe(0);
  });

  it('stories read in place while they looked are in order when they come back, with nothing new since', async () => {
    const feed = await renderFeed();
    await firstSyncDownloads();
    await reports(feed, ['high', 'low1']);
    await meraReads('low1', LOW);
    await meraReads('wait', HIGH);
    await feed.focus(false);
    await feed.focus(true);

    expect(feed.ids().slice(0, 2)).toEqual(['wait', 'low1']);
    expect(feed.result.current.held).toBe(0);
  });

  it.each(leaves)('%s, after two seconds on two Low cards: High and Medium lead, no pill, the Lows stay read', async (_label, leave, comeBack) => {
    await seedComplete([['l0', LOW], ['l1', LOW]]);
    await hydrateSuggestions();
    const feed = await renderFeed();
    await waitFor(() => expect(feed.ids()).toEqual(['l0', 'l1']));
    // eslint-disable-next-line react-hooks/rules-of-hooks -- a clock helper, not a hook
    useStrictClock();
    for (const id of ['l0', 'l1']) {
      feed.result.current.registerRow(id)({ measureInWindow: (cb: (...a: number[]) => void) => cb(0, 200, 300, 100) } as never);
    }
    await reports(feed, ['l0', 'l1']);
    jest.setSystemTime(Date.now() + 2_000);
    await leave(feed);
    await arrive([['m', MEDIUM], ['h', HIGH], ['l2', LOW]]);
    await comeBack(feed);
    await act(async () => {});

    expect(feed.ids().slice(0, 2)).toEqual(['h', 'm']);
    expect(feed.ids()).toHaveLength(5);
    expect(feed.result.current.held).toBe(0);
    expect(useFeedOrderStore.getState().cardStates).toMatchObject({ l0: { state: 'skipped' }, l1: { state: 'skipped' } });
  });

  it('an app sent home after two seconds on the top card re-sorts while it is away, not after the return', async () => {
    await seedComplete([['l0', LOW], ['l1', LOW], ['l2', LOW]]);
    await hydrateSuggestions();
    const feed = await renderFeed();
    await waitFor(() => expect(feed.ids()).toEqual(['l0', 'l1', 'l2']));
    // The clock stands still, as the app's timers do once it is suspended.
    useStrictClock();
    feed.result.current.registerRow('l0')({ measureInWindow: (cb: (...a: number[]) => void) => cb(0, 200, 300, 100) } as never);
    await reports(feed, ['l0', 'l1']);
    jest.setSystemTime(Date.now() + 2_000);

    await act(() => setAppState('background'));
    expect(feed.ids()).toEqual(['l1', 'l2', 'l0']);
    await arrive([['h', HIGH]]);
    expect(feed.ids()).toEqual(['h', 'l1', 'l2', 'l0']);

    await act(() => setAppState('active'));
    await act(async () => {});
    expect(feed.ids()).toEqual(['h', 'l1', 'l2', 'l0']);
  });

  it.each(
    leaves.flatMap(([label, leave, comeBack]) => [
      [
        `${label} having opened a card`,
        leave,
        comeBack,
        (feed: Feed) => act(() => feed.result.current.markOpenedByLink(feed.result.current.listData[0].suggestion)),
      ] as const,
      [
        `${label} having answered the feedback sheet`,
        leave,
        comeBack,
        (feed: Feed) => act(() => feed.result.current.feedbackHandlers.onVerdictRecorded(feed.result.current.listData[0].suggestion)),
      ] as const,
      [
        `${label} having told Mera`,
        leave,
        comeBack,
        (feed: Feed) => act(() => feed.result.current.feedbackHandlers.onInvokeMera(feed.result.current.listData[0].suggestion, [], { answers: [], screen: 'root' })),
      ] as const,
      [
        `${label} having used a card's menu, publisher or share`,
        leave,
        comeBack,
        (feed: Feed) => act(() => feed.result.current.feedbackHandlers.onActed(feed.result.current.listData[0].suggestion)),
      ] as const,
      [
        `${label} scrolled down`,
        leave,
        comeBack,
        (feed: Feed) => act(() => (feed.result.current.onScroll as unknown as (e: object) => void)({ contentOffset: { y: 400 } })),
      ] as const,
      [`${label} after the first run`, leave, comeBack, () => finishRun()] as const,
    ]),
  )('%s: every row is where they left it', async (_label, leave, comeBack, whileLooking) => {
    const { feed, before } = await glanceThenLeave(leave, whileLooking);
    await comeBack(feed);
    await act(async () => {});

    expect(feed.ids()).toEqual(before);
    expect(feed.result.current.held).toBeGreaterThan(0);
  });
});

it('the first sync ran with the app in the background: it opens sorted, no pill', async () => {
  const feed = await renderFeed();
  await act(() => setAppState('background'));
  await firstSyncRuns(feed);
  await act(() => setAppState('active'));

  // Sorted batch by batch, so of the two equal Lows the later one leads.
  expect(feed.ids()).toEqual(['high', 'med', 'low2', 'low1', 'wait']);
  expect(feed.result.current.held).toBe(0);
});

it('once the reader has seen the opened list, a new High no longer moves it', async () => {
  const feed = await renderFeed(false);
  await firstSyncRuns(feed);
  await finishRun();
  await feed.focus(true);
  await reports(feed, feed.ids().slice(0, 2));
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
  await finishRun();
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
  await finishRun();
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
