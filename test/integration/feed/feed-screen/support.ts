// Shared setup for the Feed list-lifecycle seam tests (useFeedScreen): seeding through the app's
// own services, store resets, and the hook render. Imported first by every test file here so the
// harness helpers load at file-load time, not inside the first beforeEach.
import { renderHookInScreen } from '@/test/helpers';
import { act, waitFor } from '@testing-library/react-native';
import { useFeedScreen } from '@/components/custom/feed/useFeedScreen';
import { resetFeedViewPrefs } from '@/components/custom/feed/feed-view-prefs';
import type { PageHeaderBinding } from '@/components/custom/nav/types';
import { loadSuggestions } from '@/lib/database/services/article-suggestion-reads';
import { saveScoringResult } from '@/lib/database/services/article-suggestion-scoring-writes';
import { getSetting } from '@/lib/database/services/setting-service';
import { useDatabaseStore } from '@/lib/stores/database-store';
import { FEED_CARD_STATE_SETTING_KEY, useFeedOrderStore } from '@/lib/stores/feed-order-store';
import { useForYouStore } from '@/lib/stores/for-you-store';
import { useOpenedStoriesStore } from '@/lib/stores/opened-stories-store';
import { resetForYouStore, scoreRow, seedArticles, settleWrites } from '../../core/sync/seed';


export { scoreRow, seedArticles, settleWrites };

/** Relevance values inside each band (bandOf: HIGH >= 0.8, MEDIUM >= 0.6, LOW >= 0.4). */
export const HIGH = 0.9;
export const MEDIUM = 0.7;
export const LOW = 0.45;

/** A distinct headline per id, so story grouping never merges two seeded rows. */
const TITLES = [
  'Parliament approves coastal flood barrier funding',
  'Lithium refinery opens near the northern border',
  'Chess federation reverses its ruling on rapid titles',
  'Volcanic ash grounds regional flights for a second day',
  'Orchestra announces a surprise winter residency',
  'Central bank holds rates as inflation cools',
  'Archaeologists date the harbour wall to the bronze age',
  'Wheat harvest beats the forecast across the plains',
  'Telescope array captures a rare double eclipse',
  'City council votes to pilot a night tram line',
  'Cavers map a lost river under the plateau',
  'Striking dockworkers reach a wage settlement',
  'Gallery hands back looted bronzes after decades',
  'Beekeepers report record honey yields',
  'Satellite launch slips because of high winds',
  'Novelist wins the national literature prize',
  'Hospital opens its first robotic surgery wing',
  'Marathon champion retires following knee injury',
  'Drought forces farmers to abandon rice paddies',
  'Regulators fine an airline over cancelled tickets',
  'Rare orchid blooms in a botanical garden',
  'Submarine cable restores island internet',
];
let titleCursor = 0;

/** Insert complete rows (`scoreRow`: terminal, no note owed) in the order given. */
export async function seedComplete(
  rows: readonly (readonly [id: string, relevance: number, extra?: Partial<Parameters<typeof seedArticles>[0][number]>])[],
): Promise<void> {
  await withFrozenNow(async () => {
    await seedArticles(rows.map(([id, , extra]) => ({ id, title: TITLES[titleCursor++ % TITLES.length] + ` (${id})`, ...extra })));
    for (const [id, relevance] of rows) await scoreRow(await localId(id), relevance);
  });
}

// feedScore decays on createdAt, so rows seeded a millisecond apart would reorder: equal-relevance
// rows only tie (and fall back to id order) when they share one millisecond. Timers stay real.
async function withFrozenNow(seed: () => Promise<void>): Promise<void> {
  const frozen = jest.spyOn(Date, 'now').mockReturnValue(Date.now());
  try {
    await seed();
  } finally {
    frozen.mockRestore();
  }
}

/** Insert a scored row whose note is still owed: status `reason_pending`. */
export async function seedReasonPending(id: string, relevance: number): Promise<void> {
  await withFrozenNow(async () => {
    await seedArticles([{ id, title: TITLES[titleCursor++ % TITLES.length] + ` (${id})` }]);
    await saveScoringResult(await localId(id), { relevance, reason: '', reasonSkipped: false });
  });
}

async function localId(articleId: string): Promise<string> {
  const row = (await loadSuggestions()).find((s) => s.articleId === articleId);
  if (!row) throw new Error(`seed: no row for ${articleId}`);
  return row._id;
}

/** Load the stored rows into the For You store, the way hydration does at launch. */
export async function hydrateSuggestions(): Promise<void> {
  await useForYouStore.getState().hydrateSuggestionsFromDb();
}

/** Every store the hook reads, back to a blank, un-hydrated slate (the Feed algorithm too). `feed-order-store.reset()` also
 *  cancels a pending card-state persist timer (module state); it leaves `hydrated: true`, which
 *  the explicit setState undoes. */
export async function resetFeedStores(): Promise<void> {
  resetFeedViewPrefs();
  useFeedOrderStore.getState().reset();
  useFeedOrderStore.setState({ hydrated: false });
  resetForYouStore();
  useForYouStore.setState({ suggestionsHydrated: false });
  useOpenedStoriesStore.setState({ ids: new Set(), articleIds: new Set(), hydrated: false });
  useDatabaseStore.getState().setReady(false);
  await settleWrites();
}

export const header: PageHeaderBinding = {
  scrollHandler: (() => {}) as unknown as PageHeaderBinding['scrollHandler'],
  headerHeight: 100,
  hidden: { value: 0 } as PageHeaderBinding['hidden'],
  reveal: jest.fn(),
};

/** Mount the hook as the app does: DB ready, opened set loaded (the hook's own bootstrap does that
 *  too), suggestions in the store. Resolves once the feed-order store has hydrated. */
export async function renderFeed(isFocused = true) {
  useDatabaseStore.getState().setReady(true);
  await useOpenedStoriesStore.getState().hydrate();
  const view = await renderHookInScreen(
    ({ focused }: { focused: boolean }) => useFeedScreen({ isFocused: focused, header }),
    { initialProps: { focused: isFocused } },
  );
  await waitFor(() => expect(useFeedOrderStore.getState().hydrated).toBe(true));
  return {
    ...view,
    ids: () => view.result.current.listData.map((it) => it.id),
    /** Flip the hook's `isFocused` parameter. */
    focus: (focused: boolean) => view.rerender({ focused }),
  };
}

/** The card-state blob the store persists, parsed (null when nothing was written). */
export async function persistedCardStates(): Promise<Record<string, [string, number]> | null> {
  const raw = await getSetting(FEED_CARD_STATE_SETTING_KEY);
  return raw ? JSON.parse(raw).states : null;
}

/** New complete rows reach the For You store, as a sync's hydration does. */
export async function arrive(rows: readonly (readonly [id: string, relevance: number])[]): Promise<void> {
  await seedComplete(rows);
  await act(async () => {
    await hydrateSuggestions();
  });
}

// Bound at load, before any fake clock: jest's fake timers also fake `process.hrtime` and `performance.now`.
const realNow = performance.now.bind(performance);

/** The session's scoring run finishes (fold readiness rule A): the fold may draw. One ms past
 *  now, so it is later than the session start even within the mount's millisecond. */
export async function finishRun(): Promise<void> {
  const at = Date.now() + 1;
  await act(() => useForYouStore.setState({ lastProcessingRunFinishedAt: at }));
  // A session that starts in the same millisecond would read this run as its own (stamp > start):
  // wait until the clock passes it. Bounded in real time, since a strict fake clock never moves.
  const spinFrom = realNow();
  while (Date.now() <= at && realNow() - spinFrom < 5) {
    // spin
  }
}

/** A strict fake clock: time moves only when the test says so (`jest.setSystemTime`), never in
 *  step with real time. `useFakeClock` lets real time leak in under load, which an upper-bound
 *  timing assertion cannot tolerate. Call it before seeding: seeded pubDates read `Date.now()`. */
export function useStrictClock(now: number = Date.now()): void {
  jest.useFakeTimers({
    advanceTimers: false,
    doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'],
    now,
  });
}

export { act, waitFor };
