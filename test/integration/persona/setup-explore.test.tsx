// Setup's Explore area: the chips with × and the open tab's list. Real: PageStrip, both lists, their
// hooks, ArticleService, Apollo, the cards; the server is the mock backend. The tabs are hand made.
import React from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { router } from 'expo-router';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import type { ExplorePage } from '@/components/custom/explore/use-explore-pages';
import type { PageId } from '@/components/custom/nav/page-registry';
import type { SetupTabs } from '@/components/custom/onboarding/flow/setup-tabs';
import SetupExplore from '@/components/custom/onboarding/parts/SetupExplore';
import { __resetExploreWindowSupport, __resetWorldTopicsSupport } from '@/lib/article-service';
import { flushTranslationCacheWrites } from '@/lib/database/services/translation-cache-service';
import { deriveExploreScopes } from '@/lib/explore/scopes';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { useNetworkStore } from '@/lib/stores/network-store';
import { getTranslationQueueStats } from '@/lib/translation-queue';
import { toastManager } from '@/lib/toast-manager';
import { articlesForCountry, newsArticle, stableClusterId } from '@/test/mock-backend/fixtures/articles';

// A device keeps a shared value across renders; the global mock does not.
jest.mock('react-native-reanimated', () => {
  const R = require('react');
  const shared = (value: unknown) => {
    const sv = { value, get: () => sv.value, set: (v: unknown) => void (sv.value = v) };
    return sv;
  };
  return {
    __esModule: true,
    ...require('react-native-reanimated/mock'),
    useComposedEventHandler: () => () => {},
    useSharedValue: (v: unknown) => R.useRef(shared(v)).current,
    makeMutable: shared,
  };
});

// The strip always holds a gesture detector, which needs a root, as the app gives it.
const draw = (el: React.ReactElement) => render(el, { wrapper: GestureHandlerRootView });
import { graphql, initI18nEn, mockGql, server } from '@/test/helpers';

jest.mock('@/components/custom/toast/IndeterminateBar', () => () => null);
// The title's menu chip holds a Modal, whose native spec jest cannot load.
jest.mock('react-native/Libraries/Modal/Modal', () => ({ __esModule: true, default: () => null }));

const [worldScope, nlScope] = deriveExploreScopes([], 'NL');
const WORLD: ExplorePage = { kind: 'world', id: 'world', world: { id: 'world', scope: worldScope } as never };
const NL: ExplorePage = { kind: 'country', id: 'country:NL' as PageId, world: { id: 'country:NL', scope: nlScope } as never };
const PUB: ExplorePage = {
  kind: 'publication',
  id: 'pub:d00000000000000000000001' as PageId,
  pub: { publisherId: 'd00000000000000000000001', rawName: 'NL Times', countryCode: 'NLD', sourceNames: ['NL Times'] },
};
const open = jest.fn();
const remove = jest.fn(async () => {});
const tabsOn = (activeId: PageId): SetupTabs => ({
  pages: [WORLD, NL, PUB],
  activeId,
  countries: ['NLD'],
  loaded: true,
  open,
  remove,
  addCountry: async () => true,
  addPublication: async () => true,
});

/** Every operation the screen sent, by name, with its variables. */
let asked: { name: string; variables: Record<string, unknown> }[] = [];
const lists = () => asked.filter((a) => /Headlines|Publisher|Publication(?!Display)|ArticlesForCountry/.test(a.name) && !/DisplayNames/.test(a.name));

beforeAll(initI18nEn);
beforeEach(() => {
  asked = [];
  server.use(
    graphql.operation(({ operationName, variables }) => {
      asked.push({ name: operationName, variables });
      return undefined;
    }),
  );
  __resetExploreWindowSupport();
  __resetWorldTopicsSupport();
  useAppLanguageStore.setState({ appLanguage: 'en' });
  useNetworkStore.setState({ isConnected: true });
});
afterEach(async () => {
  cleanup();
  await waitFor(() => {
    const q = getTranslationQueueStats();
    expect(q.pending + q.inFlight).toBe(0);
  });
  await act(async () => {});
  await flushTranslationCacheWrites();
  jest.restoreAllMocks();
});

const ui = (activeId: PageId, onSettled = jest.fn(), page = false, own?: 'place' | 'publication') => (
  <SetupExplore tabs={tabsOn(activeId)} own={own} page={page} bottomClearance={0} onSettled={onSettled} />
);

it.each([
  ['World', 'world', 'explore-list'],
  ['a country', 'country:NL', 'explore-list'],
  ['a publication', 'pub:d00000000000000000000001', 'explore-pub-list-d00000000000000000000001'],
])('%s: one request, for the open tab only, then ready', async (_n, id, testID) => {
  const onSettled = jest.fn();
  await draw(ui(id as PageId, onSettled));
  await waitFor(() => expect(onSettled).toHaveBeenCalledWith(id, 'ready'));
  expect(onSettled).toHaveBeenCalledTimes(1);
  expect(lists()).toHaveLength(1);
  expect(StyleSheet.flatten(screen.getByTestId(testID).props.contentContainerStyle)).toMatchObject({ paddingHorizontal: 20 });
  if (id.startsWith('pub:')) expect(screen.getByTestId(testID).props.refreshControl).toBeUndefined();
});

it.each(['world', 'pub:d00000000000000000000001'])('%s: a card tap shows the toast and opens nothing; no menu', async (id) => {
  const info = jest.spyOn(toastManager, 'showInfo').mockImplementation(() => undefined);
  const push = jest.spyOn(router, 'push');
  await draw(ui(id as PageId));
  const cards = await screen.findAllByTestId(/^card-/);
  await fireEvent.press(cards[0]);
  await fireEvent(cards[0], 'longPress');
  expect(info).toHaveBeenCalledWith("You can read this & more once you've completed onboarding.");
  expect(push).not.toHaveBeenCalled();
  expect(screen.queryByTestId('compact-card-more')).toBeNull();
});

it('× removes only on the page that added the tab, World has none, and the chip itself opens', async () => {
  const view = await draw(ui('world'));
  await fireEvent.press(screen.getByLabelText('Remove Netherlands'));
  expect(remove).toHaveBeenCalledWith('country:NL');
  expect(screen.queryByLabelText('Remove NL Times')).toBeNull();
  await view.rerender(ui('world', jest.fn(), false, 'publication'));
  expect(screen.queryByLabelText('Remove Netherlands')).toBeNull();
  expect(screen.getByLabelText('Remove NL Times')).toBeTruthy();
  expect(screen.queryByTestId('page-pill-world-remove')).toBeNull();
  await fireEvent.press(screen.getByTestId('page-pill-pub:d00000000000000000000001'));
  expect(open).toHaveBeenCalledWith('pub:d00000000000000000000001');
});

it.each([
  ['last', PUB, [WORLD, NL], 540],
  ['in the middle', NL, [WORLD, PUB], 900],
] as const)('a chip added off screen, %s, scrolls into view once it is laid out', async (_where, added, before, contentWidth) => {
  // The mock gives every ScrollView the same scrollTo.
  const { scrollTo } = new (ScrollView as unknown as new (props: object) => { scrollTo: jest.Mock })({});
  const at = (left: number, width: number) => ({ nativeEvent: { layout: { x: left, y: 0, width, height: 44 } } });
  const view = await draw(<SetupExplore tabs={{ ...tabsOn('world'), pages: before }} page={false} bottomClearance={0} onSettled={jest.fn()} />);
  await view.rerender(<SetupExplore tabs={tabsOn(added.id)} page={false} bottomClearance={0} onSettled={jest.fn()} />);
  expect(scrollTo).not.toHaveBeenCalled();
  // In one go: the chip scrolls a frame after its layout, by the row's width at that time.
  await act(async () => {
    void fireEvent(screen.getByTestId('page-strip-scroll'), 'layout', at(0, 300));
    void fireEvent(screen.getByTestId('page-strip-scroll'), 'contentSizeChange', contentWidth, 44);
    void fireEvent(screen.getByTestId(`page-pill-${added.id}-frame`), 'layout', at(410, 120));
  });
  await waitFor(() => expect(scrollTo).toHaveBeenCalledWith({ x: expect.any(Number), animated: true }));
  // The whole chip is in the 300 wide row.
  const to = scrollTo.mock.calls[0][0].x;
  expect(to).toBeLessThanOrEqual(410);
  expect(to + 300).toBeGreaterThanOrEqual(530);
});

it('a list once loaded is kept: switching back and a later Place ask nothing', async () => {
  const onSettled = jest.fn();
  const view = await draw(ui('world', onSettled));
  await waitFor(() => expect(onSettled).toHaveBeenCalledWith('world', 'ready'));
  await view.rerender(ui('country:NL', onSettled));
  await waitFor(() => expect(onSettled).toHaveBeenCalledWith('country:NL', 'ready'));
  await view.rerender(<SetupExplore tabs={{ ...tabsOn('world'), countries: ['NLD', 'DEU'] }} page={false} bottomClearance={0} onSettled={onSettled} />);
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 100)));
  expect(lists()).toHaveLength(2);
});

it('a list that failed offline loads once the phone is back', async () => {
  useNetworkStore.setState({ isConnected: false });
  server.use(mockGql(/WorldHeadlines/, () => { throw new Error('down'); }));
  const onSettled = jest.fn();
  await draw(ui('world', onSettled));
  await waitFor(() => expect(onSettled).toHaveBeenCalledWith('world', 'offline'));
  server.resetHandlers();
  await act(async () => useNetworkStore.setState({ isConnected: true }));
  expect((await screen.findAllByTestId(/^card-/)).length).toBeGreaterThan(0);
});

it('a chip and its x take one tap with the keyboard up', async () => {
  await draw(ui('world'));
  expect(screen.getByTestId('page-strip-scroll').props.keyboardShouldPersistTaps).toBe('handled');
});

it('turning into the page asks nothing again, drops × and shows the two sides', async () => {
  const onSettled = jest.fn();
  const view = await draw(ui('country:NL', onSettled));
  await waitFor(() => expect(onSettled).toHaveBeenCalled());
  expect(screen.queryByText('Places')).toBeNull();
  const list = screen.getByTestId('explore-list');
  await view.rerender(ui('country:NL', onSettled, true));
  expect(screen.getByTestId('explore-list')).toBe(list);
  expect(StyleSheet.flatten(list.props.contentContainerStyle)).toMatchObject({ paddingHorizontal: 14 });
  expect(screen.queryByTestId('page-pill-country:NL-remove')).toBeNull();
  // A picture of Explore's switch: seen, not read out or pressed.
  expect(screen.getAllByText('Places', { includeHiddenElements: true }).length).toBeGreaterThan(0);
  expect(lists()).toHaveLength(1);
  expect(onSettled).toHaveBeenCalledTimes(1);
});

it.each([
  ['empty', 'empty'],
  ['error', 'error'],
  ['offline', 'offline'],
])('a publication list settles %s', async (kind, status) => {
  if (kind === 'offline') useNetworkStore.setState({ isConnected: false });
  if (kind === 'empty') {
    server.use(
      mockGql(/Publisher|Publication(?!Display)/, () => ({
        articlesForPublisher: { __typename: 'ArticlesPage', articles: [], pageInfo: { __typename: 'PageInfo', hasNextPage: false, endCursor: null } },
      })),
    );
  }
  if (kind === 'error') server.use(mockGql(/Publisher|Publication(?!Display)/, () => { throw new Error('down'); }));
  const onSettled = jest.fn();
  await draw(ui('pub:d00000000000000000000001', onSettled));
  await waitFor(() => expect(onSettled).toHaveBeenCalledWith('pub:d00000000000000000000001', status));
});

// The server sends the original title and the English one apart: the card translates the English one.
it('an Odia headline reads from its English title, never the Odia one', async () => {
  const odia = 'ଓଡ଼ିଶାରେ ବନ୍ୟା';
  useAppLanguageStore.setState({ appLanguage: 'hi' });
  useAppLanguageStore.getState().cacheTranslation('Floods in Odisha', 'ओडिशा में बाढ़', { forLanguage: 'hi', source: 'en' });
  const fixture = articlesForCountry(null)[0];
  const article = {
    ...newsArticle(fixture, { origin: 'http://localhost', now: Date.now() }),
    title: odia,
    title_en: null,
    title_en_internal_only: 'Floods in Odisha',
    original_language_code: 'or',
  };
  server.use(
    mockGql(/^GetWorldHeadlines/, () => ({
      worldHeadlines: {
        __typename: 'WorldHeadlinesResponse',
        headlines: [{ __typename: 'TopHeadline', stableClusterId: stableClusterId(fixture), clusterSize: 1, publisherCount: 1, article }],
        pageInfo: { __typename: 'PageInfo', hasNextPage: false, endCursor: null },
        editionBuiltAt: new Date().toISOString(),
        facets: [],
      },
    })),
  );
  await draw(ui('world'));
  expect(await screen.findByText('ओडिशा में बाढ़')).toBeTruthy();
  expect(screen.queryByText(odia)).toBeNull();
});

it('Arabic: the chips row mirrors itself', async () => {
  useAppLanguageStore.setState({ appLanguage: 'ar' });
  await draw(ui('world'));
  expect(StyleSheet.flatten(screen.getByTestId('setup-explore-strip').props.style)).toMatchObject({ direction: 'rtl' });
});
