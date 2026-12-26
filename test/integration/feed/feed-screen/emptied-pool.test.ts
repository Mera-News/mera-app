// Deleting the last fact takes its articles with it. The list must then look as it does after a
// restart, without one: the saved order is left alone, its rows are just not drawn.
import { addFact, deleteFact } from '@/lib/database/services/fact-service';
import { createTopics } from '@/lib/database/services/topic-service';
import { useFeedOrderStore } from '@/lib/stores/feed-order-store';
import { useForYouStore } from '@/lib/stores/for-you-store';
import { setAppState } from '@/test/helpers';
import { HIGH, act, arrive, hydrateSuggestions, renderFeed, resetFeedStores, seedComplete, waitFor } from './support';

beforeEach(async () => {
  setAppState('active');
  await resetFeedStores();
});

/** A fact with one topic, and the matched-topics a row found by it carries. */
async function factWithTopic(statement: string, text: string) {
  const fact = await addFact(statement);
  const [topic] = await createTopics([{ factId: fact.id, text, weight: 1, provenance: 'llm' }]);
  return { fact, found: { matchedTopics: [{ topicId: topic.id, text }] } };
}

it('keeps the list when one of two facts goes, and drops every card with the last one', async () => {
  const racing = await factWithTopic('I follow Formula 1 racing', 'Formula 1');
  const bees = await factWithTopic('I keep bees', 'Beekeeping');
  await seedComplete([['p1', HIGH, racing.found], ['p2', HIGH, bees.found]]);
  await hydrateSuggestions();
  const feed = await renderFeed();
  await waitFor(() => expect(feed.ids()).toEqual(['p1', 'p2']));
  const order = useFeedOrderStore.getState().order;

  // Only the delete the app calls: nothing refreshes the store by hand.
  await act(() => deleteFact(racing.fact.id));
  expect(feed.ids()).toEqual(['p1', 'p2']);

  await act(() => deleteFact(bees.fact.id));
  await waitFor(() => expect(feed.ids()).toEqual([]));
  expect(useForYouStore.getState().suggestions).toEqual([]);
  expect(useFeedOrderStore.getState().order).toEqual(order);

  await arrive([['later', HIGH]]);
  await waitFor(() => expect(feed.ids()).toEqual(['later']));
}, 30_000);
