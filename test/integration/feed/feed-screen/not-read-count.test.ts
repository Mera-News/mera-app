// The counts card's not-read count: the held card's gap (and its upgrade) reads it.
import { resetFeedViewPrefs } from '@/components/custom/feed/feed-view-prefs';
import { setNotReadWaiting, useFeedStatusCard } from '@/components/custom/for-you/feed-status-card';
import { setAppState } from '@/test/helpers';
import { HIGH, hydrateSuggestions, renderFeed, resetFeedStores, seedArticles, seedComplete, waitFor } from './support';

beforeEach(async () => {
  setAppState('active');
  resetFeedViewPrefs();
  setNotReadWaiting(null);
  await resetFeedStores();
});

const waiting = () => useFeedStatusCard.getState().notReadWaiting;

it('is published while the Feed is mounted, and withdrawn on unmount', async () => {
  await seedComplete([['pick', HIGH]]);
  await seedArticles([{ id: 'unread', title: 'Ferry strike disrupts the island crossings' }]);
  await hydrateSuggestions();
  const feed = await renderFeed();
  await waitFor(() => expect(waiting()).toBe(1));

  await feed.unmount();
  expect(waiting()).toBeNull();
});
