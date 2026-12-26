// Deleting the last fact empties the stored articles the Feed can show. The list must then look as it
// does after a restart, without one: the saved order is left alone, its rows are just not drawn.
import { addFact, deleteFact } from '@/lib/database/services/fact-service';
import { useFeedOrderStore } from '@/lib/stores/feed-order-store';
import { useForYouStore } from '@/lib/stores/for-you-store';
import { setAppState } from '@/test/helpers';
import { HIGH, act, arrive, hydrateSuggestions, renderFeed, resetFeedStores, seedArticles, seedComplete, waitFor } from './support';

beforeEach(async () => {
  setAppState('active');
  await resetFeedStores();
});

it('drops every card when the last fact takes the articles with it, and an old card never comes back', async () => {
  await seedComplete([['p1', HIGH], ['p2', HIGH]]);
  await seedArticles([{ id: 'u1', title: 'Glacier retreat exposes a medieval trade path' }]);
  await hydrateSuggestions();
  const fact = await addFact('I follow Formula 1 racing');
  const feed = await renderFeed();
  await waitFor(() => expect(feed.ids()).toEqual(['p1', 'p2', 'u1']));
  const order = useFeedOrderStore.getState().order;

  // The last fact goes, then what the end-of-pass refresh does with none left.
  await act(() => deleteFact(fact.id));
  await act(() => useForYouStore.getState().pruneOrphanedData());

  await waitFor(() => expect(feed.ids()).toEqual([]));
  expect(useFeedOrderStore.getState().order).toEqual(order);

  await arrive([['later', HIGH]]);
  await waitFor(() => expect(feed.ids()).toEqual(['later']));
}, 30_000);
