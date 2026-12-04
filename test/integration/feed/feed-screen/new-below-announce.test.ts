// "New stories below" reads the rendered rows: a pick inserted live below the reader is announced.
// Its own file because the announcement is latched once per process (module state in useFeedScreen).
import { AccessibilityInfo } from 'react-native';
import { resetFeedViewPrefs } from '@/components/custom/feed/feed-view-prefs';
import { useFeedOrderStore } from '@/lib/stores/feed-order-store';
import { setAppState } from '@/test/helpers';
import { LOW, MEDIUM, act, arrive, hydrateSuggestions, renderFeed, resetFeedStores, seedComplete, waitFor } from './support';

jest.setTimeout(20_000);

beforeEach(async () => {
  setAppState('active');
  resetFeedViewPrefs();
  await resetFeedStores();
});

it('a Low pick inserted live is rendered and announced', async () => {
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
  const said = () => announce.mock.calls.some(([text]) => text === 'feed.newStoriesBelowA11y' || /below/i.test(text));

  await seedComplete([['m0', MEDIUM], ['l0', LOW]]);
  await hydrateSuggestions();
  const feed = await renderFeed();
  await waitFor(() => expect(feed.ids()).toEqual(['m0', 'l0']));

  await arrive([['l1', LOW]]);
  await waitFor(() => expect(useFeedOrderStore.getState().order).toContain('l1'));
  await act(async () => {});
  await waitFor(() => expect(feed.ids()).toContain('l1'));
  await waitFor(() => expect(said()).toBe(true));
});
