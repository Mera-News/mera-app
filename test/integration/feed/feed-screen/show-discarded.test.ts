// Discarded by Mera shows only at the end of the Feed, through useFeedScreen with the real stores
// and the in-memory DB. Seams: the Show menu never counts or offers it, its rows are the end
// section under All (never the list, never the order store), and no other Show option builds it.
import { setFeedShow, resetFeedViewPrefs, useFeedShowCountsStore } from '@/components/custom/feed/feed-view-prefs';
import { useFeedOrderStore } from '@/lib/stores/feed-order-store';
import { setAppState } from '@/test/helpers';
import { HIGH, act, arrive, hydrateSuggestions, renderFeed, resetFeedStores, seedComplete, waitFor } from './support';

beforeEach(async () => {
  setAppState('active');
  resetFeedViewPrefs();
  useFeedShowCountsStore.setState({ counts: null });
  await resetFeedStores();
});

const counts = () => useFeedShowCountsStore.getState().counts;

it('All lists the pick and keeps the below-gate rows in the end section only; the Show counts never carry Discarded', async () => {
  await seedComplete([['pick', HIGH], ['low', 0.2], ['zero', 0]]);
  await hydrateSuggestions();
  const feed = await renderFeed();
  await waitFor(() => expect(feed.ids()).toEqual(['pick']));
  expect(counts()).toEqual({ all: { n: 1 }, picks: { n: 1 }, unread: { n: 0 } });
  await waitFor(() => expect(feed.result.current.discardedSection.count).toBe(2));
  expect(feed.result.current.discardedSection.rows.map((r) => r.id).sort()).toEqual(['low', 'zero']);
  expect(useFeedOrderStore.getState().order).toEqual(['pick']);

  // A new discarded row joins the end section, never the list or the order store.
  await arrive([['low2', 0.1]]);
  await waitFor(() => expect(feed.result.current.discardedSection.count).toBe(3));
  expect(feed.ids()).toEqual(['pick']);
  expect(useFeedOrderStore.getState().order).not.toContain('low2');
  expect(counts()?.discarded).toBeUndefined();

  // Mera's picks shows no end section.
  await act(() => setFeedShow('picks'));
  await waitFor(() => expect(feed.result.current.discardedSection.count).toBe(0));
});

it('the counts are withdrawn when the Continuous list unmounts', async () => {
  await seedComplete([['pick', HIGH]]);
  await hydrateSuggestions();
  const feed = await renderFeed();
  await waitFor(() => expect(counts()?.picks?.n).toBe(1));
  await feed.unmount();
  expect(counts()).toBeNull();
});
