// The Continuous Feed: High and Medium by priority x freshness, then Low, seen after unseen,
// new picks inserted live below the screen by default; with automatic insert off they wait behind
// the pill. Nothing on screen moves when picks arrive. Driven through useFeedScreen with the real
// stores, the in-memory DB and the list's own viewability pairs.
import {
  resetFeedViewPrefs,
  setFeedAlgo,
  setFeedMinimap,
  setFeedShow,
  useFeedShowCountsStore,
} from '@/components/custom/feed/feed-view-prefs';
import { loadSuggestions } from '@/lib/database/services/article-suggestion-reads';
import { batchMarkScoreFailed } from '@/lib/database/services/article-suggestion-scoring-writes';
import { upsertLocation } from '@/lib/database/services/location-service';
import { followOnboardingStory } from '@/lib/onboarding-data/answers';
import { useSchedulerStore } from '@/lib/scheduler/scheduler-store';
import { buildReadSnapshot } from '@/lib/feed-ordering/read-snapshot';
import { buildFeedList } from '@/lib/stores/feed-list-selector';
import { useFeedOrderStore } from '@/lib/stores/feed-order-store';
import { useForYouStore, type ForYouSuggestion } from '@/lib/stores/for-you-store';
import { useNetworkStore } from '@/lib/stores/network-store';
import { useOpenedStoriesStore } from '@/lib/stores/opened-stories-store';
import { setAppState, signInFixtureAccount } from '@/test/helpers';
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
  seedReasonPending,
  waitFor,
} from './support';

jest.setTimeout(20_000);

beforeEach(async () => {
  setAppState('active');
  resetFeedViewPrefs();
  useFeedShowCountsStore.setState({ counts: null });
  useSchedulerStore.setState({ taskCurrentStatus: {}, taskLastRun: {} });
  useNetworkStore.setState({ isConnected: true });
  await resetFeedStores();
  useForYouStore.setState({ asyncJobProcessedCount: 0, asyncJobTotalCount: 0, batchProgress: null });
});

type Feed = Awaited<ReturnType<typeof renderFeed>>;

async function mountWith(rows: readonly (readonly [string, number])[], extra: () => Promise<void> = async () => {}) {
  await seedComplete(rows);
  await extra();
  await hydrateSuggestions();
  const feed = await renderFeed();
  await waitFor(() => expect(useFeedOrderStore.getState().order).toEqual(expect.arrayContaining(rows.map(([id]) => id))));
  await act(async () => {});
  return feed;
}

/** Rows Mera tried and left unscored: the not-read tail. */
async function seedTried(ids: readonly string[]) {
  await seedArticles(ids.map((id) => ({ id, title: `Ferry timetable changes on route ${id}` })));
  const rows = await loadSuggestions();
  await batchMarkScoreFailed(rows.filter((r) => ids.includes(r.articleId)).map((r) => r._id));
}

/** The list reports these rows on screen (the 1% pair) and all but the last ≥75% visible. */
async function onScreen(feed: Feed, ids: readonly string[]) {
  const [anchor, visible] = feed.result.current.viewabilityConfigCallbackPairs;
  await act(() => visible.onViewableItemsChanged({ changed: ids.map((key) => ({ key, isViewable: true })) } as never));
  await act(() =>
    anchor.onViewableItemsChanged({ changed: ids.slice(0, -1).map((key) => ({ key, isViewable: true })) } as never),
  );
}

async function pickArrives(id: string, relevance = HIGH) {
  await arrive([[id, relevance]]);
  await waitFor(() => expect(useFeedOrderStore.getState().order).toContain(id));
  await act(async () => {});
}

const held = (feed: Feed) => feed.result.current.held;

/** Rewrite rows in the For You store, as a sync's re-read would. */
async function patchRows(patch: Record<string, Partial<ForYouSuggestion>>) {
  await act(() =>
    useForYouStore.setState((s) => ({
      suggestions: s.suggestions.map((x) => (patch[x.articleId] ? { ...x, ...patch[x.articleId] } : x)),
    })),
  );
}

describe('the Feed order', () => {
  it('Low renders inline from the start, then the not-read tail', async () => {
    const feed = await mountWith([['h', HIGH], ['m', MEDIUM], ['l1', LOW], ['l2', LOW]], () => seedTried(['t1']));
    expect(feed.ids()).toEqual(['h', 'm', 'l1', 'l2', 't1']);
    // The not-read divider follows every scored row.
    expect(feed.result.current.picksCount).toBe(4);
  });

  it('a High published 28h ago sorts below a fresh Medium and above a fresh Low', async () => {
    const realNow = Date.now();
    const old = jest.spyOn(Date, 'now').mockReturnValue(realNow - 28 * 3600_000);
    try {
      await seedComplete([['oldH', HIGH]]);
    } finally {
      old.mockRestore();
    }
    const feed = await mountWith([['m', MEDIUM], ['l', LOW]]);
    expect(feed.ids()).toEqual(['m', 'oldH', 'l']);
  });

  it('a pending note sinks below noted High and Medium, above unseen Low', async () => {
    await seedReasonPending('pm', MEDIUM);
    await seedReasonPending('pl', LOW);
    const feed = await mountWith([['h', HIGH], ['m', MEDIUM], ['l', LOW]]);
    await waitFor(() => expect(feed.ids()).toEqual(['h', 'm', 'pm', 'l', 'pl']));
  });

  it('a seen card stays in the list and sinks below the unseen ones after a refresh', async () => {
    await signInFixtureAccount();
    const feed = await mountWith([['h1', HIGH], ['h2', HIGH], ['l', LOW]]);
    await act(() => useFeedOrderStore.getState().markSkipped(['h2']));
    await act(() => feed.result.current.onRefresh());
    await waitFor(() => expect(feed.ids()).toEqual(['h1', 'l', 'h2']));
  });
});

describe('automatic insert (the default)', () => {
  /** Seven Medium picks and a Low, stored from a past session, the reader at the top. */
  async function storedFeed() {
    await signInFixtureAccount();
    const rows = Array.from({ length: 7 }, (_, i) => [`r${i}`, MEDIUM] as const);
    const feed = await mountWith([...rows, ['l1', LOW]]);
    await finishRun();
    await act(async () => {});
    return feed;
  }

  it('cold launch on a stored feed: a pick after the first run renders below the screen, no pill', async () => {
    const feed = await storedFeed();
    const before = feed.ids();
    await onScreen(feed, before.slice(0, 2));

    await pickArrives('hot');

    // The rows on screen and the screen below them stay; the pick lands right after.
    expect(feed.ids().slice(0, 4)).toEqual(before.slice(0, 4));
    expect(feed.ids().indexOf('hot')).toBeGreaterThanOrEqual(4);
    // Past the pinned rows it sorts by priority x freshness: above the older picks.
    expect(feed.ids().indexOf('hot')).toBeLessThan(feed.ids().indexOf('l1'));
    expect(held(feed)).toBe(0);
  });

  it('a refreshed session on a screenful of picks inserts during its first run too', async () => {
    const feed = await storedFeed();
    await act(() => feed.result.current.onRefresh());
    const before = feed.ids();
    await onScreen(feed, before.slice(0, 2));

    await pickArrives('hot');

    expect(feed.ids()).toContain('hot');
    expect(feed.ids().slice(0, 4)).toEqual(before.slice(0, 4));
    expect(held(feed)).toBe(0);
  });

  it('every pick on screen: arrivals append at the end', async () => {
    const feed = await mountWith([['h1', HIGH], ['h2', HIGH], ['l1', LOW], ['l2', LOW]]);
    await finishRun();
    await onScreen(feed, ['h1', 'h2', 'l1', 'l2']);

    await pickArrives('hot');

    expect(feed.ids()).toEqual(['h1', 'h2', 'l1', 'l2', 'hot']);
    // It landed below Low stories, so the pill offers it.
    expect(held(feed)).toBe(1);
  });

  it('a note landing moves nothing above the reader', async () => {
    const rows = Array.from({ length: 8 }, (_, i) => [`r${i}`, MEDIUM] as const);
    await seedReasonPending('pend', HIGH);
    const feed = await mountWith(rows);
    await waitFor(() => expect(feed.ids()).toHaveLength(9));
    const before = feed.ids();
    expect(before[8]).toBe('pend');
    await onScreen(feed, before.slice(0, 3));

    const pendRow = (await loadSuggestions()).find((s) => s.articleId === 'pend')!;
    await act(async () => {
      await scoreRow(pendRow._id, HIGH);
      await hydrateSuggestions();
    });
    await act(async () => {});

    expect(feed.ids().slice(0, 6)).toEqual(before.slice(0, 6));
  });
});

describe('a High or Medium that lands below a Low story', () => {
  const lows = Array.from({ length: 8 }, (_, i) => [`l${i}`, LOW] as const);
  const mediums = Array.from({ length: 10 }, (_, i) => [`m${i}`, MEDIUM] as const);

  /** The morning open: yesterday's High and Medium are read, only Low stories are unread. */
  async function morning(extra?: () => Promise<void>) {
    await signInFixtureAccount();
    const feed = await mountWith([['oldH', HIGH], ['oldM', MEDIUM], ...lows], extra);
    await act(() => useFeedOrderStore.getState().markSkipped(['oldH', 'oldM']));
    await act(() => feed.result.current.onRefresh());
    await waitFor(() => expect(feed.ids().slice(8, 10).sort()).toEqual(['oldH', 'oldM']));
    return feed;
  }

  async function rescore(id: string, relevance: number) {
    const row = (await loadSuggestions()).find((s) => s.articleId === id)!;
    await act(async () => {
      await scoreRow(row._id, relevance);
      await hydrateSuggestions();
    });
    await act(async () => {});
  }

  it('morning open: they stay in the list, the pill counts them, and its tap puts them on top', async () => {
    const feed = await morning();
    const before = feed.ids();
    await onScreen(feed, before.slice(0, 3));

    await pickArrives('newH', HIGH);
    await pickArrives('newM', MEDIUM);
    await pickArrives('newL', LOW);

    // The rows on screen and the screen below them stay.
    expect(feed.ids().slice(0, 6)).toEqual(before.slice(0, 6));
    expect(feed.ids()).toEqual(expect.arrayContaining(['newH', 'newM']));
    expect(held(feed)).toBe(2);

    await act(() => feed.result.current.onRefresh());
    await waitFor(() => expect(feed.ids().slice(0, 2)).toEqual(['newH', 'newM']));
    expect(held(feed)).toBe(0);
  });

  it('pull to refresh: what the phone already holds goes on top, what comes after goes to the pill', async () => {
    const feed = await morning(() => seedTried(['t1']));
    const before = feed.ids();
    expect(before.at(-1)).toBe('t1');
    await onScreen(feed, before.slice(0, 3));

    // Mera scores the unread story at the end of the list.
    await rescore('t1', HIGH);
    expect(feed.ids()).toEqual(before);
    expect(held(feed)).toBe(1);

    await act(() => feed.result.current.onRefresh());
    await waitFor(() => expect(feed.ids()[0]).toBe('t1'));
    expect(held(feed)).toBe(0);

    const refreshed = feed.ids();
    await onScreen(feed, refreshed.slice(0, 3));
    await pickArrives('late', HIGH);
    expect(feed.ids().slice(0, 6)).toEqual(refreshed.slice(0, 6));
    expect(held(feed)).toBe(1);
  });

  it('ten Mediums, the reader at the last one: nothing on screen moves and the arrival is offered', async () => {
    await signInFixtureAccount();
    const feed = await mountWith([...mediums, ...lows]);
    await onScreen(feed, feed.ids().slice(0, 3));
    const before = feed.ids();
    await onScreen(feed, before.slice(7, 10));
    await pickArrives('early', HIGH);
    const pinnedTo = feed.ids().indexOf('early');

    expect(feed.ids().slice(0, pinnedTo)).toEqual(before.slice(0, pinnedTo));
    expect(pinnedTo).toBeGreaterThanOrEqual(13);
    expect(held(feed)).toBe(1);

    await act(() => feed.result.current.onRefresh());
    await waitFor(() => expect(feed.ids()[0]).toBe('early'));
    expect(held(feed)).toBe(0);
  });

  /** The list scrolls until exactly these rows are on screen (none: only the end card is). */
  async function scrollTo(feed: Feed, ids: readonly string[]) {
    const changed = feed.ids().map((key) => ({ key, isViewable: ids.includes(key) }));
    for (const pair of feed.result.current.viewabilityConfigCallbackPairs) {
      await act(() => pair.onViewableItemsChanged({ changed } as never));
    }
  }

  it('the pill counts a story until it was shown, wherever the reader scrolls', async () => {
    const feed = await morning();
    const top = feed.ids().slice(0, 3);
    await scrollTo(feed, top);
    await pickArrives('newH', HIGH);
    expect(held(feed)).toBe(1);

    // A flick to the end card, no row on screen.
    await scrollTo(feed, []);
    expect(held(feed)).toBe(1);

    await scrollTo(feed, ['newH']);
    expect(held(feed)).toBe(0);
    await scrollTo(feed, []);
    expect(held(feed)).toBe(0);
    await scrollTo(feed, top);
    expect(held(feed)).toBe(0);
  });

  it('a story read elsewhere leaves the pill', async () => {
    const feed = await morning();
    await scrollTo(feed, feed.ids().slice(0, 3));
    await pickArrives('newH', HIGH);
    await act(() => useFeedOrderStore.getState().markSkipped(['newH']));
    expect(held(feed)).toBe(0);
  });

  it.each([
    ['no unread articles', []],
    ['unread articles after the picks', ['t1']],
  ])('the reader read the top Lows and pulls (%s): the sync\'s High is listed right below the screen', async (_label, unread) => {
    const feed = await morning(() => (unread.length ? seedTried(unread) : Promise.resolve()));
    const read = feed.ids().slice(0, 2);
    await scrollTo(feed, read);
    await act(() => useFeedOrderStore.getState().markSkipped(read));

    await act(() => feed.result.current.onRefresh());
    await waitFor(() => expect(feed.ids().indexOf(read[0])).toBeGreaterThan(5));
    const refreshed = feed.ids();
    await pickArrives('newH', HIGH);

    expect(feed.ids().indexOf('newH')).toBe(6);
    expect(feed.ids().slice(0, 6)).toEqual(refreshed.slice(0, 6));
    expect(held(feed)).toBe(1);
  });

  it('right after a refresh, before the list reports again, no row on a full screen moves', async () => {
    await signInFixtureAccount();
    const many = Array.from({ length: 16 }, (_, i) => [`l${i}`, LOW] as const);
    const feed = await mountWith(many);
    await scrollTo(feed, feed.ids().slice(0, 7));
    await act(() => feed.result.current.onRefresh());
    const refreshed = feed.ids();

    await pickArrives('newH', HIGH);

    expect(feed.ids().slice(0, 14)).toEqual(refreshed.slice(0, 14));
    expect(feed.ids().indexOf('newH')).toBe(14);
  });

  /** Six articles Mera could not read yet, each its own story. */
  async function seedUnread() {
    const titles = [
      'Ferry strike disrupts the island crossings',
      'Library opens its archive of wartime letters',
      'Tidal power trial doubles its output target',
      'Bakers protest a sudden flour price jump',
      'Cyclists win a protected lane downtown',
      'Zoo welcomes twin snow leopard cubs',
    ];
    await seedArticles(titles.map((title, i) => ({ id: `u${i}`, title })));
    await batchMarkScoreFailed((await loadSuggestions()).filter((r) => /^u\d$/.test(r.articleId)).map((r) => r._id));
  }

  it('an unread story scored High below unread ones is offered', async () => {
    const feed = await mountWith([], seedUnread);
    await waitFor(() => expect(feed.ids()).toHaveLength(6));
    await scrollTo(feed, ['u0', 'u1']);

    await rescore('u4', HIGH);

    expect(feed.ids()[4]).toBe('u4');
    expect(held(feed)).toBe(1);
  });

  it('a refresh forgets what the last session showed, and keeps what is still on screen', async () => {
    await signInFixtureAccount();
    const feed = await mountWith([], seedUnread);
    await waitFor(() => expect(feed.ids()).toHaveLength(6));
    await scrollTo(feed, ['u4', 'u5']);
    await scrollTo(feed, ['u0', 'u1']);
    // The list reports only changes: the same two rows stay on screen, so nothing is reported.
    await act(() => feed.result.current.onRefresh());

    await rescore('u1', HIGH);
    expect(held(feed)).toBe(0);
    await rescore('u4', HIGH);
    expect(held(feed)).toBe(1);
  });

  it('an arrival below unread and read Highs is where it belongs: not offered', async () => {
    const feed = await mountWith([['h0', HIGH], ['h1', HIGH], ['h2', HIGH], ['h3', HIGH]]);
    await scrollTo(feed, ['h0', 'h1']);
    await pickArrives('m', MEDIUM);
    expect(feed.ids()).toEqual(['h0', 'h1', 'h2', 'h3', 'm']);
    expect(held(feed)).toBe(0);

    await act(() => useFeedOrderStore.getState().markSkipped(['h0', 'h1']));
    expect(held(feed)).toBe(0);
  });

  it('a High below a Low is still offered once the stories on top are read', async () => {
    const feed = await mountWith([['h0', HIGH], ['h1', HIGH], ['l0', LOW], ['l1', LOW]]);
    await scrollTo(feed, ['h0', 'h1']);
    await pickArrives('newH', HIGH);
    expect(feed.ids()).toEqual(['h0', 'h1', 'l0', 'l1', 'newH']);

    await act(() => useFeedOrderStore.getState().markSkipped(['h0', 'h1']));
    expect(held(feed)).toBe(1);
  });

  it('under the Unread filter the pill offers nothing: a refresh would take the story out of that list', async () => {
    const feed = await mountWith([], seedUnread);
    await act(async () => setFeedShow('unread'));
    await waitFor(() => expect(feed.ids()).toHaveLength(6));

    await rescore('u1', LOW);
    await rescore('u4', HIGH);

    expect(held(feed)).toBe(0);
    await act(async () => setFeedShow('all'));
  });

  it('judges a row by the article its card shows', async () => {
    const feed = await morning();
    await scrollTo(feed, feed.ids().slice(0, 3));
    await pickArrives('newH', HIGH);
    // The card has rendered newH; then a Low copy that reads better fronts the story.
    const row = feed.result.current.listData.find((it) => it.id === 'newH')!;
    feed.result.current.rowSessionRef.current.frozenRep.set('newH', row.suggestion);
    await finishRun();
    // A blurred Feed ingests nothing, so the copy first reaches the order as newH's story.
    await feed.focus(false);
    await arrive([['copy', LOW]]);
    await patchRows({ newH: { storyKey: 'sk' }, copy: { storyKey: 'sk', readingScore: 90 } });
    await feed.focus(true);
    await waitFor(() => expect(useFeedOrderStore.getState().itemsById.newH?.suggestion.articleId).toBe('copy'));
    await act(async () => {});

    expect(held(feed)).toBe(1);
  });

  it('a High rescored to Low keeps its place and does not make the older stories below it new', async () => {
    const feed = await mountWith([['h', HIGH], ...mediums]);
    const before = feed.ids();
    await onScreen(feed, before.slice(0, 2));

    await rescore('h', LOW);

    expect(feed.ids()).toEqual(before);
    expect(held(feed)).toBe(0);
  });
});

describe('automatic insert off: new picks wait behind the pill', () => {
  beforeEach(() => setFeedAlgo({ autoInsert: false }));
  afterEach(() => setFeedShow('all'));

  /** Seven Medium picks and a Low, the run done, the reader at the top: the pin is closed. */
  async function mountClosed() {
    const rows = Array.from({ length: 7 }, (_, i) => [`r${i}`, MEDIUM] as const);
    const feed = await mountWith([...rows, ['l1', LOW]]);
    await finishRun();
    await act(async () => {});
    return feed;
  }

  /** Every story the Feed would list is rendered as a pick or held by the pill. */
  function expectAllAccounted(feed: Feed) {
    const read = buildReadSnapshot(
      useFeedOrderStore.getState().cardStates,
      useOpenedStoriesStore.getState().ids,
      useForYouStore.getState().suggestions,
    );
    const stories = buildFeedList(useForYouStore.getState().suggestions, new Set(), Date.now(), null, {
      includeReasonPending: true,
      read,
    });
    expect(stories.length).toBe(feed.result.current.scoredCount + held(feed));
  }

  it('after the first run, an arrival is held and nothing rendered moves', async () => {
    const feed = await mountClosed();
    const before = feed.ids();
    await onScreen(feed, before.slice(0, 2));

    await pickArrives('hot');
    await pickArrives('late-low', LOW);

    expect(feed.ids()).toEqual(before);
    expect(held(feed)).toBe(2);
  });

  it('after a Show switch, a new pick is held behind the pill', async () => {
    const feed = await mountClosed();
    await act(() => useFeedOrderStore.getState().markViewed('r0'));
    const resorted = ['r1', 'r2', 'r3', 'r4', 'r5', 'r6', 'l1', 'r0'];

    await act(async () => setFeedShow('picks'));
    await waitFor(() => expect(feed.ids()).toEqual(resorted));
    await onScreen(feed, resorted.slice(0, 2));
    await pickArrives('hot');

    expect(feed.ids()).toEqual(resorted);
    expect(held(feed)).toBe(1);
  });

  it('with the pin closed, the bar equals the picks plus the pill', async () => {
    const feed = await mountClosed();
    await onScreen(feed, feed.ids().slice(0, 2));
    await pickArrives('hot');
    expectAllAccounted(feed);
  });

  it('opening on a screenful of stored picks: an arrival during the first run waits behind the pill', async () => {
    await signInFixtureAccount();
    const feed = await mountClosed();

    await act(() => feed.result.current.onRefresh());
    const before = feed.ids();
    await onScreen(feed, before.slice(0, 2));
    await pickArrives('hot');

    expect(feed.ids()).toEqual(before);
    expect(held(feed)).toBe(1);
  });

  it('a Feed starting with less than a screen still fills in live', async () => {
    const feed = await mountWith([['h', HIGH]]);
    await onScreen(feed, ['h']);

    await pickArrives('m', MEDIUM);
    await pickArrives('m2', MEDIUM);

    expect(feed.ids()).toEqual(['h', 'm', 'm2']);
    expect(held(feed)).toBe(0);
  });

  it('a Feed opening empty fills in live even once its first picks pass a screen', async () => {
    const feed = await mountWith([]);
    await arrive([['p1', MEDIUM], ['p2', MEDIUM], ['p3', MEDIUM]]);
    await waitFor(() => expect(feed.ids()).toHaveLength(3));
    await onScreen(feed, feed.ids().slice(0, 2));

    await pickArrives('p4', MEDIUM);
    await pickArrives('p5', MEDIUM);

    expect(feed.ids()).toEqual(expect.arrayContaining(['p1', 'p2', 'p3', 'p4', 'p5']));
    expect(held(feed)).toBe(0);
  });
});

describe('the pill and tail rows Mera reads in place', () => {
  it('a tried row scored later stays in place and is not announced: it is already on screen', async () => {
    const feed = await mountWith([['h', HIGH], ['m', MEDIUM]], () => seedTried(['t1']));
    await waitFor(() => expect(feed.ids()).toEqual(['h', 'm', 't1']));

    const t1 = (await loadSuggestions()).find((s) => s.articleId === 't1')!;
    await act(async () => {
      await scoreRow(t1._id, HIGH);
      await hydrateSuggestions();
    });
    await act(async () => {});

    // It keeps its tail slot this session and lands as a pick on the next.
    expect(feed.ids()).toEqual(['h', 'm', 't1']);
    expect(held(feed)).toBe(0);
  });

  /** Seven Medium picks and a tried t1 in the tail, the reader at the top; then Mera scores t1 High. */
  async function mountWithScoredTail() {
    const rows = Array.from({ length: 7 }, (_, i) => [`r${i}`, MEDIUM] as const);
    const feed = await mountWith(rows, () => seedTried(['t1']));
    await finishRun();
    await onScreen(feed, ['r0', 'r1']);
    return feed;
  }

  async function scoreTried(id: string, relevance: number) {
    const row = (await loadSuggestions()).find((s) => s.articleId === id)!;
    await act(async () => {
      await scoreRow(row._id, relevance);
      await hydrateSuggestions();
    });
    await act(async () => {});
  }

  it.each([
    ['a pill tap', (feed: Feed) => feed.result.current.onRefresh()],
    ['a Show switch', () => setFeedShow('picks')],
  ])('%s lands the tail row Mera read in place as a pick', async (_label, change) => {
    await signInFixtureAccount();
    const feed = await mountWithScoredTail();
    await scoreTried('t1', HIGH);
    expect(held(feed)).toBe(0);

    await act(async () => change(feed));
    await waitFor(() => expect(feed.ids()).toContain('t1'));
    await act(async () => {});

    // It leads the new session's list, not held again.
    expect(feed.ids()).toHaveLength(8);
    expect(feed.ids()[0]).toBe('t1');
    expect(held(feed)).toBe(0);
    setFeedShow('all');
  });

  it('a tail row the reader opened, scored later, is not announced: a new session would not land it', async () => {
    const feed = await mountWith([['h', HIGH], ['m', MEDIUM]], () => seedTried(['t1']));
    await waitFor(() => expect(feed.ids()).toEqual(['h', 'm', 't1']));
    await act(() => useOpenedStoriesStore.getState().markOpened('t1'));

    await scoreTried('t1', HIGH);

    expect(held(feed)).toBe(0);
  });

  it('a scored story joining a stored pick and a tail row is not announced: it is the stored pick', async () => {
    await seedComplete([['x1', MEDIUM, { clusterId: 'c1', stableClusterId: 's1' }]]);
    const feed = await mountWith([], () => seedTried(['t1']));
    await waitFor(() => expect(feed.ids()).toEqual(['x1', 't1']));

    // x3 shares x1's cluster and t1's headline, so the three are one story fronted by x3.
    await seedComplete([['x3', HIGH, { clusterId: 'c1', stableClusterId: 's1', title: 'Ferry timetable changes on route t1' }]]);
    await act(() => hydrateSuggestions());
    await act(async () => {});

    expect(feed.ids()).toEqual(['x1', 't1']);
    expect(held(feed)).toBe(0);
  });
});

describe('Show filter, minimap and counts', () => {
  afterEach(() => setFeedShow('all'));

  it("Mera's picks shows Low inline, with no tail", async () => {
    await act(() => setFeedMinimap(true));
    const feed = await mountWith([['h', HIGH], ['m', MEDIUM], ['l', LOW]], () => seedTried(['t1']));
    await act(() => setFeedShow('picks'));
    await waitFor(() => expect(feed.ids()).toEqual(['h', 'm', 'l']));
    expect(feed.result.current.minimapRows.map((r) => r.id)).toEqual(['h', 'm', 'l']);
    await act(() => setFeedMinimap(false));
  });

  it('the Show menu counts what each option renders', async () => {
    await mountWith([['h', HIGH], ['l', LOW]], () => seedTried(['t1']));
    const counts = () => useFeedShowCountsStore.getState().counts;
    await waitFor(() => expect(counts()).toMatchObject({ all: { n: 3 }, picks: { n: 2 }, unread: { n: 1 } }));
  });
});

describe('story election and the session boundary', () => {
  it('copies of one story are one card', async () => {
    await seedComplete([['med-old', MEDIUM], ['high-new', HIGH]]);
    await hydrateSuggestions();
    await patchRows({
      'med-old': { storyKey: 'sk-same', firstPubDate: new Date(Date.now() - 5 * 3600_000).toISOString() },
      'high-new': { storyKey: 'sk-same' },
    });
    const feed = await renderFeed();
    await waitFor(() => expect(feed.ids()).toHaveLength(1));
  });

  it('two rows that the server now groups as one story render as one card after a reset', async () => {
    await signInFixtureAccount();
    const feed = await mountWith([['a', HIGH], ['b', HIGH]]);
    expect(feed.ids()).toHaveLength(2);

    await patchRows({ a: { storyKey: 'sk-merged' }, b: { storyKey: 'sk-merged' } });
    await act(async () => {});
    expect(feed.ids()).toHaveLength(2);

    await act(() => feed.result.current.onRefresh());

    await waitFor(() => expect(feed.ids()).toHaveLength(1));
    expect(useFeedOrderStore.getState().order).toHaveLength(1);
  });

  it('a row whose representative switched survives the reset under its old id, viewed state kept', async () => {
    await signInFixtureAccount();
    const feed = await mountWith([['a', MEDIUM]]);
    await onScreen(feed, ['a']);
    await act(() => useFeedOrderStore.getState().markViewed('a'));

    await finishRun();
    // A blurred Feed the reader has seen ingests nothing, so the High copy first reaches the order as a's story.
    await feed.focus(false);
    await arrive([['h', HIGH]]);
    // h reads better (reading rank), so it fronts the story.
    await patchRows({ a: { storyKey: 'sk-grown' }, h: { storyKey: 'sk-grown', readingScore: 90 } });
    await feed.focus(true);
    await waitFor(() => expect(useFeedOrderStore.getState().itemsById.a?.suggestion.articleId).toBe('h'));

    await act(() => feed.result.current.onRefresh());
    await act(async () => {});

    expect(useFeedOrderStore.getState().order).toEqual(['a']);
    expect(useFeedOrderStore.getState().cardStates.a?.state).toBe('viewed');
  });
});

describe('a country picked for news only', () => {
  it('with no facts is still the no-facts state', async () => {
    await upsertLocation({ countryCode: 'PT', role: 'news' });
    await hydrateSuggestions();
    const feed = await renderFeed();
    await waitFor(() => expect(feed.result.current.noFacts).toBe(true));
  });
});

describe('followed stories and no facts', () => {
  it('is not the no-facts state: the Feed is reading', async () => {
    await followOnboardingStory({ label: 'Alpha story', searchText: 'Alpha story' });
    await hydrateSuggestions();
    const feed = await renderFeed();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 300)); });
    expect(feed.result.current.noFacts).toBe(false);
  });
});
