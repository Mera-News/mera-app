// The Feed has no filter and never lists a story Mera discarded, through useFeedScreen with the real
// stores and the in-memory DB. What an older build stored for its filter changes nothing.
import { loadFeedViewPrefs, resetFeedViewPrefs } from '@/components/custom/feed/feed-view-prefs';
import { loadSuggestions } from '@/lib/database/services/article-suggestion-reads';
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import { useFeedOrderStore } from '@/lib/stores/feed-order-store';
import { useForYouStore } from '@/lib/stores/for-you-store';
import { setAppState } from '@/test/helpers';
import { HIGH, act, arrive, hydrateSuggestions, renderFeed, resetFeedStores, scoreRow, seedArticles, seedComplete, waitFor } from './support';

beforeEach(async () => {
  setAppState('active');
  resetFeedViewPrefs();
  await resetFeedStores();
});

const unread = [{ id: 'u1', title: 'Ferry strike disrupts the island crossings' }];
type Feed = Awaited<ReturnType<typeof renderFeed>>;
async function onScreen(feed: Feed, ids: readonly string[]) {
  const [, visible] = feed.result.current.viewabilityConfigCallbackPairs;
  await act(() => visible.onViewableItemsChanged({ changed: ids.map((key) => ({ key, isViewable: true })) } as never));
}
async function rescore(articleId: string, relevance: number) {
  const row = (await loadSuggestions()).find((s) => s.articleId === articleId)!;
  await scoreRow(row._id, relevance);
  await act(async () => {
    await hydrateSuggestions();
  });
}

it('lists the picks, then the articles Mera has not read, and no discarded one', async () => {
  await seedComplete([['pick', HIGH], ['low', 0.2], ['zero', 0]]);
  await seedArticles(unread);
  await hydrateSuggestions();
  const feed = await renderFeed();
  await waitFor(() => expect(feed.ids()).toEqual(['pick', 'u1']));

  await arrive([['low2', 0.1]]);
  await act(async () => {});
  expect(feed.ids()).toEqual(['pick', 'u1']);
  expect(useFeedOrderStore.getState().order).toEqual(['pick']);
});

it.each(['picks', 'unread', 'discarded'])('a stored filter "%s" from an older build has no effect, and stays as it was', async (stored) => {
  await setSetting('feed_show', stored);
  await setSetting('feed_view', 'sectioned');
  await loadFeedViewPrefs();
  await seedComplete([['pick', HIGH], ['low', 0.2]]);
  await seedArticles(unread);
  await hydrateSuggestions();
  const feed = await renderFeed();
  await waitFor(() => expect(feed.ids()).toEqual(['pick', 'u1']));
  expect(await getSetting('feed_show')).toBe(stored);
  expect(await getSetting('feed_view')).toBe('sectioned');
});

it('a suggested story Mera later discards leaves the list, and comes back if Mera reads it as relevant again', async () => {
  await seedComplete([['p1', HIGH], ['p2', HIGH]]);
  await hydrateSuggestions();
  const feed = await renderFeed();
  await waitFor(() => expect(feed.ids().sort()).toEqual(['p1', 'p2']));
  await onScreen(feed, ['p1', 'p2']);

  await rescore('p1', 0.1);
  await waitFor(() => expect([...feed.result.current.leavingIds]).toEqual(['p1']));
  expect(feed.ids().sort()).toEqual(['p1', 'p2']);
  await act(async () => feed.result.current.onLeaveGone('p1'));
  expect(feed.ids()).toEqual(['p2']);
  expect(feed.result.current.picksCount).toBe(1);
  expect(feed.result.current.held).toBe(0);

  await rescore('p1', HIGH);
  await waitFor(() => expect(feed.ids().sort()).toEqual(['p1', 'p2']));
});

it('a suggested story older than the window leaves too once Mera discards it', async () => {
  await seedComplete([['p1', HIGH], ['p2', HIGH]]);
  await hydrateSuggestions();
  const feed = await renderFeed();
  await waitFor(() => expect(feed.ids().sort()).toEqual(['p1', 'p2']));
  const old = new Date(Date.now() - 3 * 24 * 3600_000).toISOString();
  await act(async () =>
    useForYouStore.setState((st) => ({
      suggestions: st.suggestions.map((s) => (s.articleId === 'p1' ? { ...s, firstPubDate: old, relevance: 0.1 } : s)),
    })),
  );
  await waitFor(() => expect(feed.ids()).toEqual(['p2']));
});
