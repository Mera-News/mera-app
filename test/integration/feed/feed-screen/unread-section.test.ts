// The Continuous view under Show: All lists every fetched article. With no picks the not-read
// articles are the list; with picks they follow them. As Mera reads one, a relevant one stays where
// it is; one Mera discards starts leaving (`leavingIds`), and once gone it counts in the collapsed
// Discarded section at the end. Real stores and the in-memory DB; the fly-down itself is FeedScreen's.
import { setNotReadWaiting, useFeedStatusCard } from '@/components/custom/for-you/feed-status-card';
import { loadSuggestions } from '@/lib/database/services/article-suggestion-reads';
import { saveScoringResult } from '@/lib/database/services/article-suggestion-scoring-writes';
import { clearNoteHolds, holdForOwnNote } from '@/lib/feed-ordering/note-hold';
import { useForYouStore, type ForYouSuggestion } from '@/lib/stores/for-you-store';
import { setAppState } from '@/test/helpers';
import { HIGH, act, hydrateSuggestions, renderFeed, resetFeedStores, scoreRow, seedArticles, seedComplete, waitFor } from './support';

beforeEach(async () => {
  setAppState('active');
  setNotReadWaiting(null);
  await resetFeedStores();
});
afterEach(() => clearNoteHolds());

type Feed = Awaited<ReturnType<typeof renderFeed>>;
/** The list reports these rows on screen (its 1% viewability pair). */
async function onScreen(feed: Feed, ids: readonly string[]) {
  const [, visible] = feed.result.current.viewabilityConfigCallbackPairs;
  await act(() => visible.onViewableItemsChanged({ changed: ids.map((key) => ({ key, isViewable: true })) } as never));
}
async function localId(articleId: string) {
  const row = (await loadSuggestions()).find((s) => s.articleId === articleId);
  if (!row) throw new Error(`no row ${articleId}`);
  return row._id;
}
/** Change rows in the For You store only, as a write the next hydrate would bring. */
const patch = (articleId: string, change: Partial<ForYouSuggestion>) =>
  act(async () =>
    useForYouStore.setState((st) => ({
      suggestions: st.suggestions.map((s) => (s.articleId === articleId ? { ...s, ...change } : s)),
    })),
  );

async function score(articleId: string, relevance: number) {
  await scoreRow(await localId(articleId), relevance);
  await act(async () => {
    await hydrateSuggestions();
  });
}

const unread = [
  { id: 'u1', title: 'Ferry strike disrupts the island crossings' },
  { id: 'u2', title: 'Glacier retreat measured at record pace' },
];

it('with no picks, every fetched article is listed at once, even before Mera tried to read it', async () => {
  await seedArticles(unread);
  await hydrateSuggestions();
  const feed = await renderFeed();
  await waitFor(() => expect(feed.ids().sort()).toEqual(['u1', 'u2']));
  expect(feed.result.current.picksCount).toBe(0);
  expect(feed.result.current.discardedSection.count).toBe(0);
});

it('with no picks, one Mera discards leaves, then counts in Discarded', async () => {
  await seedArticles(unread);
  await hydrateSuggestions();
  const feed = await renderFeed();
  await waitFor(() => expect(feed.ids().sort()).toEqual(['u1', 'u2']));
  await onScreen(feed, ['u1', 'u2']);
  await score('u1', 0.1);
  // Still in its place while it leaves, and not yet counted.
  await waitFor(() => expect([...feed.result.current.leavingIds]).toEqual(['u1']));
  expect(feed.ids()).toContain('u1');
  expect(feed.result.current.discardedSection.count).toBe(0);
  await act(async () => feed.result.current.onLeaveGone('u1'));
  expect(feed.ids()).toEqual(['u2']);
  expect(feed.result.current.leavingIds.size).toBe(0);
  expect(feed.result.current.discardedSection.count).toBe(1);
  expect(feed.result.current.discardedSection.rows.map((r) => r.id)).toEqual(['u1']);
});

it('with picks, the unread articles follow them and the waiting count is published; a relevant read stays put', async () => {
  await seedComplete([['pick', HIGH]]);
  await seedArticles(unread);
  await hydrateSuggestions();
  const feed = await renderFeed();
  await waitFor(() => expect(feed.ids()).toEqual(['pick', 'u1', 'u2']));
  expect(feed.result.current.picksCount).toBe(1);
  expect(feed.result.current.notReadDividerOn).toBe(true);
  expect(useFeedStatusCard.getState().notReadWaiting).toBe(2);
  await score('u2', HIGH);
  await waitFor(() => expect(useFeedStatusCard.getState().notReadWaiting).toBe(1));
  expect(feed.ids()).toEqual(['pick', 'u1', 'u2']);
  expect(feed.result.current.leavingIds.size).toBe(0);
});

it('with picks, an unread article Mera discards leaves', async () => {
  await seedComplete([['pick', HIGH]]);
  await seedArticles(unread);
  await hydrateSuggestions();
  const feed = await renderFeed();
  await waitFor(() => expect(feed.ids()).toEqual(['pick', 'u1', 'u2']));
  await onScreen(feed, ['pick', 'u1', 'u2']);
  await score('u1', 0.2);
  await waitFor(() => expect([...feed.result.current.leavingIds]).toEqual(['u1']));
  await act(async () => feed.result.current.onLeaveGone('u1'));
  expect(feed.ids()).toEqual(['pick', 'u2']);
  expect(feed.result.current.discardedSection.count).toBe(1);
});

it('a discarded story already there before the session counts in Discarded at once', async () => {
  await seedComplete([['pick', HIGH], ['low', 0.1]]);
  await hydrateSuggestions();
  const feed = await renderFeed();
  await waitFor(() => expect(feed.ids()).toEqual(['pick']));
  expect(feed.result.current.discardedSection.count).toBe(1);
});

it('an unread article the reader opened stays in place', async () => {
  await seedArticles(unread);
  await hydrateSuggestions();
  const feed = await renderFeed();
  await waitFor(() => expect(feed.ids().sort()).toEqual(['u1', 'u2']));
  await onScreen(feed, ['u1', 'u2']);
  await patch('u1', { status: 'already_read' } as Partial<ForYouSuggestion>);
  expect(feed.result.current.leavingIds.size).toBe(0);
  expect(feed.ids().sort()).toEqual(['u1', 'u2']);
});

it('an unread article held for its own note stays in place', async () => {
  await seedArticles(unread);
  await hydrateSuggestions();
  const feed = await renderFeed();
  await waitFor(() => expect(feed.ids().sort()).toEqual(['u1', 'u2']));
  await onScreen(feed, ['u1', 'u2']);
  const id = await localId('u1');
  holdForOwnNote([id]);
  await saveScoringResult(id, { relevance: HIGH, reason: '', reasonSkipped: false });
  await act(async () => {
    await hydrateSuggestions();
  });
  expect(feed.result.current.leavingIds.size).toBe(0);
  expect(feed.ids().sort()).toEqual(['u1', 'u2']);
});

it('a gone article that Mera then reads as relevant comes back in place', async () => {
  await seedArticles(unread);
  await hydrateSuggestions();
  const feed = await renderFeed();
  await waitFor(() => expect(feed.ids().sort()).toEqual(['u1', 'u2']));
  await onScreen(feed, ['u1', 'u2']);
  await score('u1', 0.1);
  await waitFor(() => expect([...feed.result.current.leavingIds]).toEqual(['u1']));
  await act(async () => feed.result.current.onLeaveGone('u1'));
  expect(feed.ids()).toEqual(['u2']);
  await score('u1', HIGH);
  await waitFor(() => expect(feed.ids().sort()).toEqual(['u1', 'u2']));
});

it('an article Mera discards while off screen goes at once, with no hold', async () => {
  await seedArticles(unread);
  await hydrateSuggestions();
  const feed = await renderFeed();
  await waitFor(() => expect(feed.ids().sort()).toEqual(['u1', 'u2']));
  await onScreen(feed, ['u2']);
  await score('u1', 0.1);
  await waitFor(() => expect(feed.ids()).toEqual(['u2']));
  expect(feed.result.current.discardedSection.count).toBe(1);
});

it('an unread article read as relevant while shown is not a new story for the pill', async () => {
  await seedComplete([['pick', HIGH]]);
  await seedArticles(unread);
  await hydrateSuggestions();
  const feed = await renderFeed();
  await waitFor(() => expect(feed.ids()).toEqual(['pick', 'u1', 'u2']));
  // The reader has all three on screen.
  const [anchor] = feed.result.current.viewabilityConfigCallbackPairs;
  await act(() =>
    anchor.onViewableItemsChanged({ changed: feed.ids().map((key) => ({ key, isViewable: true })) } as never),
  );
  await score('u2', HIGH);
  await waitFor(() => expect(useFeedStatusCard.getState().notReadWaiting).toBe(1));
  expect(feed.result.current.held).toBe(0);
});

it('the Unread header stays for the session once shown, even when every unread article is read', async () => {
  await seedComplete([['pick', HIGH]]);
  await seedArticles([unread[0]]);
  await hydrateSuggestions();
  const feed = await renderFeed();
  await waitFor(() => expect(feed.ids()).toEqual(['pick', 'u1']));
  expect(feed.result.current.notReadDividerOn).toBe(true);
  await score('u1', HIGH);
  await waitFor(() => expect(useFeedStatusCard.getState().notReadWaiting).toBe(0));
  expect(feed.result.current.notReadDividerOn).toBe(true);
});

it('a copy of an unread story on the list is never listed under Discarded too', async () => {
  await seedArticles(unread.map((u) => ({ ...u, clusterId: 'c1' })));
  await hydrateSuggestions();
  const feed = await renderFeed();
  await waitFor(() => expect(feed.ids()).toHaveLength(1));
  await score('u2', 0.1);
  await patch('u1', { status: 'already_read' } as Partial<ForYouSuggestion>);
  expect(feed.ids()).toHaveLength(1);
  expect(feed.result.current.discardedSection.count).toBe(0);
});

it('Discarded agrees with the Feed on a High story kept past 48 hours: its fresh discarded copy is behind it', async () => {
  await seedComplete([['pick', HIGH, { clusterId: 'c2' }], ['copy', 0.1, { clusterId: 'c2' }]]);
  await hydrateSuggestions();
  await patch('pick', { firstPubDate: new Date(Date.now() - 3 * 24 * 3600_000).toISOString() });
  const feed = await renderFeed();
  await waitFor(() => expect(feed.ids()).toEqual(['pick']));
  expect(feed.result.current.discardedSection.count).toBe(0);
});

it('a second "gone" for the same story (card timer and fallback both fire) changes nothing', async () => {
  await seedArticles(unread);
  await hydrateSuggestions();
  const feed = await renderFeed();
  await waitFor(() => expect(feed.ids().sort()).toEqual(['u1', 'u2']));
  await onScreen(feed, ['u1', 'u2']);
  await score('u1', 0.1);
  await waitFor(() => expect([...feed.result.current.leavingIds]).toEqual(['u1']));
  await act(async () => feed.result.current.onLeaveGone('u1'));
  const list = feed.result.current.listData;
  await act(async () => feed.result.current.onLeaveGone('u1'));
  expect(feed.result.current.listData).toBe(list);
});
