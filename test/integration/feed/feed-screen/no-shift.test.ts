// Nothing on screen moves when picks arrive (owner, MERA-APP-8T). Every fetched article shows
// (owner): one Mera has not read yet is listed after the picks. A new pick lands
// at least one screen of cards past the last card on screen, or at the end of the list. Driven
// through useFeedScreen with the real stores and the list's own viewability pairs.
import { loadSuggestions } from '@/lib/database/services/article-suggestion-reads';
import { batchMarkScoreFailed } from '@/lib/database/services/article-suggestion-scoring-writes';
import { useFeedOrderStore } from '@/lib/stores/feed-order-store';
import { setAppState } from '@/test/helpers';
import {
  HIGH,
  MEDIUM,
  act,
  arrive,
  finishRun,
  hydrateSuggestions,
  renderFeed,
  resetFeedStores,
  seedArticles,
  seedComplete,
  waitFor,
} from './support';

beforeEach(async () => {
  setAppState('active');
  await resetFeedStores();
});

type Feed = Awaited<ReturnType<typeof renderFeed>>;

const UNREAD_TITLES = [
  'Ferry strike disrupts the island crossings',
  'Glacier retreat exposes a medieval trade path',
  'Library opens its archive of wartime letters',
  'Tidal power trial doubles its output target',
  'Bakers protest a sudden flour price jump',
  'Museum returns a carved door to its village',
];

async function seedNotRead(ids: readonly string[]) {
  await seedArticles(ids.map((id, i) => ({ id, title: UNREAD_TITLES[i] })));
}

/** Mera tried these rows and the attempt finished with no score (P1.13b's stamp). */
async function markTriedUnscored(ids: readonly string[]) {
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

/** A pick reaches the phone and the Feed ingests it. */
async function pickArrives(id: string) {
  await arrive([[id, HIGH]]);
  await waitFor(() => expect(useFeedOrderStore.getState().order).toContain(id));
  await act(async () => {});
}

/** Every on-screen row keeps its index, and `arrival` is either not rendered or at least one
 *  screen of cards past the last row on screen. */
function expectNoShift(feed: Feed, before: readonly string[], shown: readonly string[], arrival: string) {
  const after = feed.ids();
  for (const id of shown) expect(after.indexOf(id)).toBe(before.indexOf(id));
  const at = after.indexOf(arrival);
  const lastShown = Math.max(...shown.map((id) => before.indexOf(id)));
  if (at >= 0) expect(at).toBeGreaterThanOrEqual(lastShown + 1 + shown.length);
}

it('a row Mera has not read renders after the picks, and an arriving pick moves nothing on screen', async () => {
  await seedComplete([['p1', HIGH], ['p2', HIGH]]);
  await seedNotRead(['u1', 'u2', 'u3', 'u4']);
  await hydrateSuggestions();
  const feed = await renderFeed();
  await waitFor(() => expect(feed.ids()).toEqual(['p1', 'p2', 'u1', 'u2', 'u3', 'u4']));
  const before = feed.ids();

  await onScreen(feed, ['p1', 'p2']);
  await pickArrives('hot');

  expectNoShift(feed, before, ['p1', 'p2'], 'hot');
});

it('cold start: rows waiting for their first read show at once, and the first pick moves none on screen', async () => {
  await seedNotRead(['u1', 'u2', 'u3', 'u4', 'u5']);
  await hydrateSuggestions();
  const feed = await renderFeed();
  await waitFor(() => expect(feed.ids()).toEqual(['u1', 'u2', 'u3', 'u4', 'u5']));
  const before = feed.ids();

  const shown = before.slice(0, 3);
  await onScreen(feed, shown);
  await pickArrives('hot');

  expectNoShift(feed, before, shown, 'hot');
});

it('short cards: a pick lands a whole screen of cards below the last card on screen', async () => {
  // A Feed that opens with less than a screen fills in live through its first run; one that
  // opens on a screenful holds arrivals behind the pill instead (fold.test, "a session's first run").
  await seedComplete([['r0', MEDIUM]]);
  await hydrateSuggestions();
  const feed = await renderFeed();
  await waitFor(() => expect(feed.ids()).toEqual(['r0']));
  await onScreen(feed, ['r0']);
  await arrive(Array.from({ length: 7 }, (_, i) => [`r${i + 1}`, MEDIUM] as const));
  await waitFor(() => expect(feed.ids()).toHaveLength(8));
  const before = feed.ids();

  const shown = before.slice(0, 4);
  await onScreen(feed, shown);
  await pickArrives('hot');

  expectNoShift(feed, before, shown, 'hot');
  expect(feed.ids()).toContain('hot');
});

it('a pick may join the end of a short list: nothing on screen moves', async () => {
  await seedComplete([['p1', MEDIUM], ['p2', MEDIUM]]);
  await hydrateSuggestions();
  const feed = await renderFeed();
  await waitFor(() => expect(feed.ids()).toHaveLength(2));
  const before = feed.ids();

  await onScreen(feed, before);
  await pickArrives('hot');

  expect(feed.ids()).toEqual([...before, 'hot']);
});

describe('rows Mera has not read', () => {
  it('render after the picks, tried or not', async () => {
    await seedComplete([['p1', HIGH], ['p2', HIGH]]);
    await seedNotRead(['tried', 'waiting']);
    await markTriedUnscored(['tried']);
    await hydrateSuggestions();
    const feed = await renderFeed();
    await finishRun();
    await waitFor(() => expect(feed.ids()).toEqual(['p1', 'p2', 'tried', 'waiting']));
  });

  it('a row fetched after mount joins the end, behind the picks', async () => {
    await seedComplete([['p1', HIGH]]);
    await hydrateSuggestions();
    const feed = await renderFeed();
    await finishRun();
    await waitFor(() => expect(feed.ids()).toEqual(['p1']));

    await seedNotRead(['later']);
    await act(async () => {
      await hydrateSuggestions();
    });

    await waitFor(() => expect(feed.ids()).toEqual(['p1', 'later']));
  });

  it('with tried rows on screen after the picks, an arriving pick moves nothing', async () => {
    await seedComplete([['p1', HIGH], ['p2', HIGH]]);
    await seedNotRead(['t1', 't2', 't3']);
    await markTriedUnscored(['t1', 't2', 't3']);
    await hydrateSuggestions();
    const feed = await renderFeed();
    await finishRun();
    await waitFor(() => expect(feed.ids()).toHaveLength(5));
    const before = feed.ids();

    const shown = before.slice(0, 3);
    await onScreen(feed, shown);
    await pickArrives('hot');

    // The P2.7 hold: a pick could only land above the tried rows on screen, so it waits.
    expectNoShift(feed, before, shown, 'hot');
    expect(feed.ids()).toEqual(before);
  });
});
