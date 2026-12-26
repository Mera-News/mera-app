// Screens this version replaced with a page (Facts, Places, Settings > Feed algorithm, a country section):
// a spot an older build saved and old links, on the real navigators with the real redirect routes.
jest.unmock('expo-router');
jest.mock('expo-router/build/react-navigation/core/useClientLayoutEffect', () => ({
  useClientLayoutEffect: jest.requireActual('react').useLayoutEffect,
}));
jest.mock('expo-router/build/utils/useLatestCallback', () => {
  // As on a phone. Without it expo-router takes its server path here, and a redirect's effect runs before the router has the new screen.
  Object.defineProperty(globalThis.navigator, 'product', { value: 'ReactNative', configurable: true });
  return jest.requireActual('expo-router/build/utils/useLatestCallback');
});
jest.mock('react-native/src/private/components/safeareaview/specs/RCTSafeAreaViewNativeComponent', () => ({ __esModule: true, default: 'SafeAreaView' }));
jest.mock('react-native/src/private/components/debuggingoverlay/specs/DebuggingOverlayNativeComponent', () => ({ __esModule: true, default: 'DebuggingOverlay', Commands: {} }));
jest.mock('@/lib/hooks/use-collapsible-header', () => ({
  useCollapsibleHeader: () => ({
    scrollHandler: () => {}, headerStyle: {}, onHeaderLayout: () => {}, headerHeight: 0, reveal: () => {}, resetScrollOrigin: () => {}, hidden: { value: false },
  }),
}));
jest.mock('@/components/custom/nav/PageStrip', () => ({ __esModule: true, default: () => null, HEADER_BOTTOM_PAD: 0, HEADER_SIDE_PAD: 0, HEADER_TOP_PAD: 0 }));
jest.mock('@/components/custom/nav/PagePager', () => ({
  __esModule: true,
  default: ({ index, renderPanel }: { index: number; renderPanel: (i: number, a: boolean) => React.ReactNode }) => renderPanel(index, true),
}));
jest.mock('@/lib/motion-gate', () => ({ useMotionAllowed: () => false }));
jest.mock('@/components/custom/facts/FactPage', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/ui/gluestack-ui-provider', () => ({ GluestackUIProvider: ({ children }: { children: React.ReactNode }) => children }));
// The article's body: it reports itself like the real one, after `mockArticle.load` has run.
const mockArticle = { load: async () => {} };
jest.mock('@/components/custom/news-detail/ReasonFirstArticle', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/custom/news-detail/ArticleDetailScreen', () => {
  const { useEffect, useState } = jest.requireActual('react');
  const { Text } = jest.requireActual('react-native');
  const { useReportRestoredScreen } = jest.requireActual('@/lib/navigation/use-restore-state');
  return {
    __esModule: true,
    default: function Article({ onBack, backIcon }: { onBack: () => void; backIcon: string }) {
      const [ready, setReady] = useState(false);
      useEffect(() => { void mockArticle.load().then(() => setReady(true)); }, []);
      useReportRestoredScreen(ready ? 'ready' : 'loading');
      return <Text onPress={onBack}>article {backIcon}</Text>;
    },
  };
});

import { act, screen as shown } from '@testing-library/react-native';
import { router, Stack } from 'expo-router';
import { NativeTabs } from 'expo-router/native-tabs';
import { renderRouter } from 'expo-router/testing-library';
import React from 'react';
import { Text } from 'react-native';

import * as nativeIntent from '@/app/+native-intent';
import FactsRoute from '@/app/logged-in/app_container/feed/facts';
import InterestRoute from '@/app/logged-in/app_container/feed/interest';
import LocationsRoute from '@/app/logged-in/app_container/feed/locations';
import * as feedLayout from '@/app/logged-in/app_container/feed/_layout';
import * as libraryLayout from '@/app/logged-in/app_container/library/_layout';
import AlgoRoute from '@/app/logged-in/app_container/you/feed-algorithm';
import * as youLayout from '@/app/logged-in/app_container/you/_layout';
import ArticleRoute from '@/app/logged-in/article-detail';
import RootFactFeed from '@/app/logged-in/fact-feed';
import RootFacts from '@/app/logged-in/facts';
import RootLocations from '@/app/logged-in/locations';
import RootPersonaAudit from '@/app/logged-in/persona-audit';
import PrefDisplay from '@/app/logged-in/preferences/display';
import PrefManageData from '@/app/logged-in/preferences/manage-data';
import PrefMeraProtocol from '@/app/logged-in/preferences/mera-protocol';
import PrefNotifications from '@/app/logged-in/preferences/notifications';
import RootPublicationPreferences from '@/app/logged-in/publication-preferences';
import RootSources from '@/app/logged-in/sources';
import RootVisited from '@/app/logged-in/visited-publications';
import { useMeraAi } from '@/lib/subscription/use-mera-ai';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { useRegisterTabStack } from '@/components/custom/nav/navigate-to-page';
import TabPages from '@/components/custom/nav/TabPages';
import { DEFAULT_PAGE_ORDER, type TabId } from '@/lib/navigation/page-order';
import { addFact } from '@/lib/database/services/fact-service';
import { __resetResumeSpotForTests, parseResumeSpot, restoreSpot } from '@/lib/navigation/resume-spot';

const TABS: TabId[] = ['feed', 'stories', 'world', 'library', 'you'];
const root = (tab: TabId) => function Root() {
  useRegisterTabStack(tab);
  const locked = useMeraAi() === 'off' && tab === 'feed';
  const pages = tab === 'world' ? (['world'] as const) : DEFAULT_PAGE_ORDER[tab];
  if (locked) return <Text>page locked</Text>;
  return <TabPages tab={tab} pages={pages.map((id) => ({ id, label: id }))} renderPage={({ pageId }) => <Text>page {pageId}</Text>} />;
};
const plain = (name: string) => function Plain() { return <Text>{name}</Text>; };
const inTab = (tab: string, names: string[]) => Object.fromEntries(names.map((n) => [`logged-in/app_container/${tab}/${n}`, plain(n)]));
/** A tab's real layout settings around a bare Stack (the layout itself measures the native bar). */
const layoutOf = (tab: TabId) => ({
  ...({ feed: feedLayout, library: libraryLayout, you: youLayout } as Partial<Record<TabId, object>>)[tab],
  default: () => <Stack />,
});
const screens = {
  '+native-intent': nativeIntent as never,
  _layout: () => <Stack />,
  'logged-in/_layout': () => <Stack />,
  'logged-in/index': () => null,
  'logged-in/article-detail': ArticleRoute,
  'logged-in/facts': RootFacts,
  'logged-in/locations': RootLocations,
  'logged-in/app_container/_layout': () => <NativeTabs>{TABS.map((n) => <NativeTabs.Trigger key={n} name={n} />)}</NativeTabs>,
  ...Object.fromEntries(TABS.flatMap((t) => [[`logged-in/app_container/${t}/_layout`, layoutOf(t)], [`logged-in/app_container/${t}/index`, root(t)]])),
  'logged-in/app_container/feed/facts': FactsRoute,
  'logged-in/app_container/feed/locations': LocationsRoute,
  'logged-in/app_container/feed/interest': InterestRoute,
  'logged-in/app_container/feed/fact': InterestRoute,
  ...inTab('feed', ['sources', 'activity']),
  ...inTab('library', ['history']),
  ...inTab('you', ['display', 'notifications', 'mera-protocol', 'data', 'backup']),
  'logged-in/fact-feed': RootFactFeed,
  'logged-in/persona-audit': RootPersonaAudit,
  'logged-in/publication-preferences': RootPublicationPreferences,
  'logged-in/sources': RootSources,
  'logged-in/visited-publications': RootVisited,
  'logged-in/preferences/display': PrefDisplay,
  'logged-in/preferences/manage-data': PrefManageData,
  'logged-in/preferences/mera-protocol': PrefMeraProtocol,
  'logged-in/preferences/notifications': PrefNotifications,
  'logged-in/app_container/you/feed-algorithm': AlgoRoute,
};

interface State { index?: number; routes: { name: string; state?: State }[] }
/** Every screen in the tree, the focused one of each level starred. */
const tree = (s: State): string =>
  s.routes.map((r, i) => `${i === (s.index ?? s.routes.length - 1) ? '*' : ''}${r.name}${r.state ? `(${tree(r.state)})` : ''}`).join(' ');
/** The logged-in stack, without the tabs still at their root in the background. */
const place = () =>
  tree((shown as unknown as { getRouterState(): State }).getRouterState())
    .replace(/(?<![*\w])(feed|stories|world|library|you)\(\*index\) ?/g, '')
    .replace(/ \)/g, ')')
    .slice('*__root(*logged-in('.length, -2);
const pages = () => shown.queryAllByText(/^page/, { includeHiddenElements: true }).map((n) => [n.props.children].flat().join(''));

const frames = async (done: () => boolean) => {
  for (let i = 0; i < 200 && !done(); i++) await act(async () => { await jest.advanceTimersByTimeAsync(16); });
};
let openLink: (e: { url: string }) => Promise<void>;
beforeAll(() => {
  jest.spyOn(require('expo-linking'), 'addEventListener').mockImplementation(((_: string, cb: typeof openLink) => {
    openLink = cb;
    return { remove() {} };
  }) as never);
});

afterEach(() => useSubscriptionStore.setState({ lastKnownTier: null }));

const FEED = '*app_container(*feed(*index))';
const OVER_FEED = 'app_container(*feed(*index)) *article-detail';
const ARTICLE = { route: 'article-detail', params: { articleId: 'a1' } };
const at = (route: string, params = {}) => ({ route, params });

describe('a spot an older build saved', () => {
  async function restore(spot: { tab: TabId; page: string; tabStack: object[]; rootStack?: object[] }) {
    await renderRouter(screens, { initialUrl: '/logged-in' });
    let result: string | undefined;
    await act(async () => {
      void restoreSpot(parseResumeSpot({ v: 1, rootStack: [], ...spot })!).then((r) => { result = r; });
    });
    await frames(() => result !== undefined);
    await frames(() => false);
    return result;
  }

  it.each([
    ['Feed algorithm', { tab: 'you', page: 'settings', tabStack: [at('feed-algorithm')] }, FEED, 'profile'],
    ['an article above Feed algorithm', { tab: 'you', page: 'settings', tabStack: [at('feed-algorithm')], rootStack: [ARTICLE] }, OVER_FEED, 'profile'],
    ['Facts', { tab: 'feed', page: 'profile', tabStack: [at('facts')] }, FEED, 'profile'],
    ['an article above Facts', { tab: 'feed', page: 'profile', tabStack: [at('facts')], rootStack: [ARTICLE] }, OVER_FEED, 'profile'],
    ['Places', { tab: 'feed', page: 'profile', tabStack: [at('locations')] }, FEED, 'profile'],
    ['an article above a country section', { tab: 'feed', page: 'feed', tabStack: [at('interest', { factId: 'headline-country-NLD' })], rootStack: [ARTICLE] }, OVER_FEED, 'feed'],
    // Still a screen: rebuilt as it was.
    ['an article above Publications', { tab: 'feed', page: 'profile', tabStack: [at('sources')], rootStack: [ARTICLE] }, 'app_container(*feed(index *sources)) *article-detail', 'profile'],
  ] as const)('%s', async (_, spot, expected, page) => {
    expect(await restore({ ...spot, tabStack: [...spot.tabStack], rootStack: 'rootStack' in spot ? [...spot.rootStack] : [] })).toBe('restored');
    expect(place()).toBe(expected);
    // One For you, on the page asked for; Settings still draws its own page.
    expect(pages()).toEqual([`page ${page}`, 'page stories', 'page world', 'page saved', 'page settings']);
  });

  it.each([
    ['a fact', []],
    ['an article above a fact', [ARTICLE]],
  ])('%s, with Mera AI off since', async (_, rootStack) => {
    const { id: factId } = (await addFact({ statement: 'Likes cycling' } as never)) as { id: string };
    useSubscriptionStore.setState({ lastKnownTier: 'none' });
    expect(await restore({ tab: 'feed', page: 'profile', tabStack: [at('fact', { factId })], rootStack })).toBe('restored');
    expect(place()).toBe(rootStack.length ? OVER_FEED : FEED);
    expect(pages()[0]).toBe('page locked');
  });

  it('a notification tap held over the update opens on top of it', async () => {
    await restore({ tab: 'feed', page: 'profile', tabStack: [at('facts')] });
    await act(async () => { router.push('/logged-in/article-detail?articleId=a1'); });
    expect(place()).toBe(OVER_FEED);
    await act(async () => { router.back(); });
    expect(place()).toBe(FEED);
    expect(pages()[0]).toBe('page profile');
  });

  it('a fact opened from Facts keeps the fact, and Back from it is Profile', async () => {
    const fact = await addFact({ statement: 'Likes cycling' } as never);
    const factId = (fact as { id: string }).id;
    expect(await restore({ tab: 'feed', page: 'profile', tabStack: [at('facts'), at('fact', { factId })] })).toBe('restored');
    expect(place()).toBe('*app_container(*feed(index *fact))');
    await act(async () => { router.back(); });
    expect(place()).toBe(FEED);
    expect(pages()[0]).toBe('page profile');
  });
});

describe('an article and its way back', () => {
  const article = () => shown.queryAllByText(/^article/).map((n) => [n.props.children].flat().join(''));
  const pressBack = async () => { await act(async () => { shown.getByText(/^article/).props.onPress(); }); };
  beforeEach(() => __resetResumeSpotForTests());
  afterEach(() => { mockArticle.load = async () => {}; });

  it.each([
    ['above Facts', { page: 'profile', tabStack: [at('facts')] }, 'profile'],
    ['alone', { page: null, tabStack: [] }, 'feed'],
  ])('%s, after an update: it stays open though drawing it held the phone for 3 s', async (_, under, page) => {
    mockArticle.load = async () => { jest.setSystemTime(Date.now() + 3000); };
    await renderRouter(screens, { initialUrl: '/logged-in' });
    let result: string | undefined;
    await act(async () => {
      void restoreSpot(parseResumeSpot({ v: 1, tab: 'feed', rootStack: [ARTICLE], ...under })!).then((r) => { result = r; });
    });
    await frames(() => result !== undefined);
    expect(result).toBe('restored');
    expect(place()).toBe(OVER_FEED);
    expect(article()).toEqual(['article back']);
    await pressBack();
    expect(place()).toBe(FEED);
    expect(pages()[0]).toBe(`page ${page}`);
  });

  it('opened from the Feed, before any other tab: back to the Feed', async () => {
    await renderRouter(screens, { initialUrl: '/logged-in/app_container/feed' });
    await act(async () => { router.push('/logged-in/article-detail?articleId=a1'); });
    expect(article()).toEqual(['article back']);
    await pressBack();
    expect(place()).toBe(FEED);
  });

  it('opened by a link with nothing under it: home, to the Feed', async () => {
    await renderRouter(screens, { initialUrl: '/logged-in/article-detail?articleId=a1' });
    expect(article()).toEqual(['article home']);
    await pressBack();
    expect(place()).toBe(FEED);
  });
});

describe('an old link', () => {
  const LINKS: [string, string][] = [
    ['app_container/feed/facts', 'profile'],
    ['app_container/you/facts', 'profile'],
    ['app_container/profile/facts', 'profile'],
    ['facts', 'profile'],
    ['app_container/feed/locations', 'profile'],
    ['locations', 'profile'],
    ['app_container/you/feed-algorithm', 'profile'],
    ['app_container/feed/interest?factId=headline-country-NLD', 'feed'],
  ];
  const expectPage = async (page: string) => {
    await frames(() => false);
    expect(place()).toBe(FEED);
    expect(pages()).toEqual([`page ${page}`, 'page stories', 'page world', 'page saved', 'page settings']);
  };

  it.each(LINKS)('with the app closed: %s', async (path, page) => {
    await renderRouter(screens, { initialUrl: `/logged-in/${path}` });
    await expectPage(page);
  });

  it.each(LINKS)('with the app open on Explore: %s', async (path, page) => {
    await renderRouter(screens, { initialUrl: '/logged-in/app_container/world' });
    await act(async () => { await openLink({ url: `meraapp://logged-in/${path}` }); });
    await expectPage(page);
  });

  it.each(LINKS)('with the app open on an article: %s', async (path, page) => {
    await renderRouter(screens, { initialUrl: '/logged-in/app_container/feed' });
    await act(async () => { router.push('/logged-in/article-detail?articleId=a1'); });
    await act(async () => { await openLink({ url: `meraapp://logged-in/${path}` }); });
    await expectPage(page);
  });

  // A screen that moved into a tab: it opens over that tab's root, in the one set of tabs.
  const MOVED: [string, string][] = [
    ['sources', 'feed(index *sources)'],
    ['publication-preferences', 'feed(index *sources)'],
    ['persona-audit', 'feed(index *activity)'],
    ['fact-feed?factId=f1', 'feed(index *interest)'],
    ['visited-publications', 'library(index *history)'],
    ['preferences/display', 'you(index *display)'],
    ['preferences/notifications', 'you(index *notifications)'],
    ['preferences/mera-protocol', 'you(index *mera-protocol)'],
    ['preferences/manage-data', 'you(index *data)'],
    ['preferences/manage-data?restore=1', 'you(index *backup)'],
  ];

  it.each(MOVED)('to a moved screen, with the app closed: %s', async (path, expected) => {
    await renderRouter(screens, { initialUrl: `/logged-in/${path}` });
    await frames(() => false);
    expect(place()).toBe(`*app_container(*${expected})`);
    await act(async () => { router.back(); });
    expect(place()).toBe(`*app_container(*${expected.split('(')[0]}(*index))`);
  });

  it.each(MOVED)('to a moved screen, with the app open: %s', async (path, expected) => {
    await renderRouter(screens, { initialUrl: '/logged-in/app_container/world' });
    await act(async () => { await openLink({ url: `meraapp://logged-in/${path}` }); });
    await frames(() => false);
    expect(place()).toBe(`*app_container(*${expected})`);
  });
});
