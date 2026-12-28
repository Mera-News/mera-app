// World's list in preview mode (onboarding renders it outside the tab shell): preview cards carry no
// menu, publisher tap or zoom, a tap calls onPreviewPress and never navigates, and onSettled reports
// the first load once. Real: ScopeArticleList, its hook, ArticleService, Apollo, MSW.
// Mocked: expo-router's Link (asChild contract, as world-search-publication.test.tsx).
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';
import { PageTapsOffContext } from '@/components/custom/nav/page-active';
import ScopeArticleList from '@/components/custom/explore/ScopeArticleList';
import { HUNG_LOAD_MS } from '@/components/custom/explore/useScopeArticleList';
import { __resetExploreWindowSupport, __resetWorldTopicsSupport } from '@/lib/article-service';
import type { ExploreScope } from '@/lib/explore/scopes';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { beginSetup, endSetup } from '@/lib/setup/setup-store';
import { useNetworkStore } from '@/lib/stores/network-store';
import { initI18nEn, mockGql, mockGqlError, server, useStrictClock } from '@/test/helpers';
import { articlesForCountry, newsArticle, pageOf, stableClusterId } from '@/test/mock-backend/fixtures/articles';

const mockPush = jest.fn();
jest.mock('expo-router', () => {
  const R = jest.requireActual('react');
  const Link = ({ href, onPress, children }: { href: unknown; onPress?: (e: unknown) => void; children: React.ReactElement }) =>
    R.cloneElement(R.Children.only(children), {
      onPress: (e: unknown) => {
        onPress?.(e);
        mockPush(href);
      },
    });
  Link.AppleZoom = ({ children, ...rest }: { children: React.ReactElement }) => R.cloneElement(children, rest);
  const nav = jest.requireActual('expo-router/react-navigation');
  return {
    __esModule: true,
    Link,
    router: { push: (...a: unknown[]) => mockPush(...a) },
    useRouter: () => ({ push: (...a: unknown[]) => mockPush(...a) }),
    usePathname: () => '/',
    useLocalSearchParams: () => ({}),
    useSegments: () => [],
    useFocusEffect: () => {},
    useIsFocused: nav.useIsFocused,
    useNavigation: nav.useNavigation,
    useRoute: () => ({ key: 'screen', name: 'screen', params: {} }),
  };
});

const WORLD = { id: 'world', kind: 'world', label: '', icon: 'public', countryCodeAlpha3: null } as ExploreScope;
const ctx = { origin: 'http://localhost', now: Date.now() };
const at = (x: number, y: number) => ({ nativeEvent: { pageX: x, pageY: y } });
const pastLookup = () => new Promise((r) => setTimeout(r, 300));

/** Serve `list` through the country document (the world document latched off), optionally held. */
function serve(list: ReturnType<typeof articlesForCountry>, hold?: Promise<void>) {
  server.use(
    mockGqlError(/^GetWorldHeadlines/, 'GRAPHQL_VALIDATION_FAILED', { message: 'Cannot query field "worldHeadlines"' }),
    mockGql(/^GetTopHeadlinesForCountry/, async (v: Record<string, any>) => {
      await hold;
      const page = pageOf(list, v.first, v.after);
      return {
        topHeadlinesForCountry: {
          __typename: 'TopHeadlinesForCountryResponse',
          articles: page.items.map((a) => newsArticle(a, ctx)),
          headlines: page.items.map((a) => ({
            __typename: 'TopHeadline',
            stableClusterId: stableClusterId(a),
            clusterSize: 1,
            article: newsArticle(a, ctx),
          })),
          pageInfo: page.pageInfo,
          editionBuiltAt: new Date(ctx.now).toISOString(),
        },
      };
    }),
  );
}

beforeAll(initI18nEn);
beforeEach(() => {
  __resetExploreWindowSupport();
  __resetWorldTopicsSupport();
  useNetworkStore.setState({ isConnected: true, serverReachable: true });
});
afterEach(() => useNetworkStore.setState({ isConnected: true, serverReachable: true }));

it('an empty country says its name in the app language, as its tab does', async () => {
  serve([]);
  useAppLanguageStore.setState({ appLanguage: 'ar' });
  const scope = { id: 'country:NLD', kind: 'country', label: 'Netherlands', icon: 'flag', countryCodeAlpha3: 'NLD' } as ExploreScope;
  try {
    await render(<ScopeArticleList scope={scope} />);
    await screen.findByText(/هولندا/, { includeHiddenElements: true });
    expect(screen.queryByText(/Netherlands/, { includeHiddenElements: true })).toBeNull();
  } finally {
    useAppLanguageStore.setState({ appLanguage: 'en' });
  }
});

describe('preview cards', () => {
  it('have no ••• or publisher button, and a tap calls onPreviewPress without navigating', async () => {
    const list = articlesForCountry(null).slice(0, 1);
    serve(list);
    const onPreviewPress = jest.fn();
    await render(<ScopeArticleList scope={WORLD} onPreviewPress={onPreviewPress} />);
    const row = await waitFor(() => screen.getByText(newsArticle(list[0], ctx).title_en as string, { includeHiddenElements: true }));
    expect(screen.queryByTestId('compact-card-more', { includeHiddenElements: true })).toBeNull();
    expect(screen.queryByTestId('compact-card-publication', { includeHiddenElements: true })).toBeNull();
    await fireEvent(row, 'pressIn', at(10, 10));
    await fireEvent.press(row, at(11, 11));
    await pastLookup();
    expect(onPreviewPress).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalled();
  });

  // The test renderer drops a list's content style, so the style is read off the list.
  it('with taps off on the page the news takes none, and the list itself still scrolls', async () => {
    serve(articlesForCountry(null).slice(0, 1));
    const ui = (off: boolean) => (
      <PageTapsOffContext.Provider value={off}>
        <ScopeArticleList scope={WORLD} />
      </PageTapsOffContext.Provider>
    );
    const view = await render(ui(true));
    await waitFor(() => expect(screen.getByTestId('compact-card-more', { includeHiddenElements: true })).toBeTruthy());
    const list = () => screen.getByTestId('explore-list', { includeHiddenElements: true }).props;
    expect(StyleSheet.flatten(list().contentContainerStyle).pointerEvents).toBe('none');
    expect(list().pointerEvents).toBeUndefined();
    await view.rerender(ui(false));
    expect(StyleSheet.flatten(list().contentContainerStyle).pointerEvents).toBe('auto');
  });

  it('in setup the cards take the tap and what stands round them does not; with no cards nothing does', async () => {
    beginSetup('user-1');
    serve([]);
    const view = await render(<ScopeArticleList scope={WORLD} />);
    const list = () => screen.getByTestId('explore-list', { includeHiddenElements: true }).props;
    expect(StyleSheet.flatten(list().contentContainerStyle).pointerEvents).toBe('none');
    await view.unmount();
    serve(articlesForCountry(null).slice(0, 1));
    await render(<ScopeArticleList scope={WORLD} />);
    await waitFor(() => expect(screen.getByTestId('compact-card-more', { includeHiddenElements: true })).toBeTruthy());
    expect(StyleSheet.flatten(list().contentContainerStyle).pointerEvents).toBe('auto');
    expect(list().ListHeaderComponentStyle).toEqual({ pointerEvents: 'none' });
    expect(list().ListFooterComponentStyle).toEqual({ pointerEvents: 'none' });
    await act(async () => endSetup());
  });

  it('preview off keeps the ••• and publisher buttons', async () => {
    serve(articlesForCountry(null).slice(0, 1));
    await render(<ScopeArticleList scope={WORLD} />);
    await waitFor(() => expect(screen.getAllByTestId('compact-card-more', { includeHiddenElements: true }).length).toBe(1));
    expect(screen.getAllByTestId('compact-card-publication', { includeHiddenElements: true }).length).toBe(1);
  });
});

// The server may put a starred publication's copy in a story's place.
it('a tap opens the copy the card shows, with the story id', async () => {
  const [copy] = articlesForCountry(null).slice(5, 6);
  server.use(
    mockGql(/^GetWorldHeadlines/, () => ({
      worldHeadlines: {
        __typename: 'WorldHeadlinesResponse',
        headlines: [
          { __typename: 'TopHeadline', stableClusterId: 'story-a', clusterSize: 3, publisherCount: 2, article: newsArticle(copy, ctx) },
        ],
        pageInfo: { __typename: 'CursorPageInfo', hasNextPage: false, endCursor: null, pageSize: 10 },
        editionBuiltAt: new Date(ctx.now).toISOString(),
        facets: [],
      },
    })),
  );
  await render(<ScopeArticleList scope={WORLD} />);
  const title = await waitFor(() => screen.getByText(newsArticle(copy, ctx).title_en as string, { includeHiddenElements: true }));
  await fireEvent(title, 'pressIn', at(10, 10));
  await fireEvent.press(title, at(11, 11));
  await pastLookup();
  expect(JSON.stringify(mockPush.mock.calls)).toContain(copy.id);
  expect(JSON.stringify(mockPush.mock.calls)).toContain('story-a');
});

describe('how many publications carry the story', () => {
  it('is shown and spoken from 2 up, and left out at 1, 0 or missing', async () => {
    const list = articlesForCountry(null).slice(0, 4);
    const counts = [12, 1, 0, undefined];
    server.use(
      mockGql(/^GetWorldHeadlines/, () => ({
        worldHeadlines: {
          __typename: 'WorldHeadlinesResponse',
          headlines: list.map((a, i) => ({
            __typename: 'TopHeadline',
            // Four stories: the list shows one card per story id.
            stableClusterId: `story-${i}`,
            clusterSize: 30,
            publisherCount: counts[i],
            article: newsArticle(a, ctx),
          })),
          pageInfo: { __typename: 'PageInfo', hasNextPage: false, endCursor: null },
          editionBuiltAt: new Date(ctx.now).toISOString(),
          facets: [],
        },
      })),
    );
    await render(<ScopeArticleList scope={WORLD} onPreviewPress={jest.fn()} />);
    await waitFor(() => expect(screen.getAllByTestId('compact-card-footer', { includeHiddenElements: true })).toHaveLength(4));
    expect(screen.getAllByText(/sources?$/, { includeHiddenElements: true })).toHaveLength(1);
    expect(screen.getByText('· 12 sources', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getAllByLabelText(/sources?$/)).toHaveLength(1);
    expect(screen.getByLabelText(/, 12 sources$/)).toBeTruthy();
  });
});

describe('onSettled', () => {
  it('ready once rows land, and only once', async () => {
    serve(articlesForCountry(null));
    const onSettled = jest.fn();
    await render(<ScopeArticleList scope={WORLD} onSettled={onSettled} />);
    await waitFor(() => expect(onSettled).toHaveBeenCalledWith('ready'));
    await waitFor(() => expect(screen.getByTestId('explore-list')).toBeTruthy());
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it('empty when the answer holds nothing', async () => {
    serve([]);
    const onSettled = jest.fn();
    await render(<ScopeArticleList scope={WORLD} onSettled={onSettled} />);
    await waitFor(() => expect(onSettled).toHaveBeenCalledWith('empty'));
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it('error when the load fails', async () => {
    server.use(
      mockGqlError(/^GetWorldHeadlines/, 'GRAPHQL_VALIDATION_FAILED', { message: 'Cannot query field "worldHeadlines"' }),
      mockGqlError(/^GetTopHeadlinesForCountry/, 'INTERNAL_SERVER_ERROR'),
    );
    const onSettled = jest.fn();
    await render(<ScopeArticleList scope={WORLD} onSettled={onSettled} />);
    await waitFor(() => expect(onSettled).toHaveBeenCalledWith('error'));
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it('offline when the device has no link', async () => {
    useNetworkStore.setState({ isConnected: false });
    server.use(
      mockGqlError(/^GetWorldHeadlines/, 'GRAPHQL_VALIDATION_FAILED', { message: 'Cannot query field "worldHeadlines"' }),
      mockGqlError(/^GetTopHeadlinesForCountry/, 'INTERNAL_SERVER_ERROR'),
    );
    const onSettled = jest.fn();
    await render(<ScopeArticleList scope={WORLD} onSettled={onSettled} />);
    await waitFor(() => expect(onSettled).toHaveBeenCalledWith('offline'));
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it('error at HUNG_LOAD_MS while the request hangs, and nothing more when it lands', async () => {
    useStrictClock(Date.now());
    let release!: () => void;
    serve(articlesForCountry(null), new Promise<void>((r) => (release = r)));
    const onSettled = jest.fn();
    await render(<ScopeArticleList scope={WORLD} onSettled={onSettled} />);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(HUNG_LOAD_MS - 1);
    });
    expect(onSettled).not.toHaveBeenCalled();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(1);
    });
    expect(onSettled).toHaveBeenCalledWith('error');
    release();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(500);
    });
    expect(onSettled).toHaveBeenCalledTimes(1);
  });
});
