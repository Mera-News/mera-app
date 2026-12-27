// World's article list, Search results and the publication page open their rows through expo-router's Link
// (Apple's zoom on iOS 18+): a tap pushes once, to the article route, with no imperative open on top.
// Mocked: expo-router's Link (its asChild contract, as card-zoom-open.test.tsx) and the in-screen hooks' edges.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import ExploreSearchResults from '@/components/custom/explore/ExploreSearchResults';
import ScopeArticleList from '@/components/custom/explore/ScopeArticleList';
import PublicationPage from '@/components/custom/publication-page/PublicationPage';
import { __resetPublisherOrderSupport } from '@/lib/article-service';
import { setScopePreferenceKind } from '@/lib/database/services/publication-preference-service';
import { __resetPublicationProfileSession } from '@/lib/publication-profile-service';
import { initI18nEn, mockGql, mockGqlError, server } from '@/test/helpers';
import { openChoiceMenu } from '@/test/integration/feed/nav/choice-menu-support';
import { articleFixtures, articlesForCountry, newsArticle, pageOf, stableClusterId } from '@/test/mock-backend/fixtures/articles';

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
    // Read at call time: the factory runs during imports, before mockPush is assigned.
    router: { push: (...a: unknown[]) => mockPush(...a) },
    useRouter: () => ({ push: (...a: unknown[]) => mockPush(...a) }),
    usePathname: () => '/',
    useLocalSearchParams: () => ({}),
    useSegments: () => [],
    useFocusEffect: () => {},
    useIsFocused: nav.useIsFocused,
    useNavigation: nav.useNavigation,
    // No navigator here: the publication page reads its route key only to report a restore.
    useRoute: () => ({ key: 'screen', name: 'screen', params: {} }),
  };
});

// The publication page holds a dialog; the preset's Modal loads an untransformed native spec.
// Its onDismiss (iOS: the window is gone) is held for the test to run.
let mockDismissed: (() => void) | undefined;
jest.mock('react-native/Libraries/Modal/Modal', () => {
  const R = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  const MockModal = ({ visible, children, onDismiss }: { visible?: boolean; children?: React.ReactNode; onDismiss?: () => void }) => {
    const was = R.useRef(visible);
    R.useEffect(() => {
      if (was.current && !visible) mockDismissed = onDismiss;
      was.current = visible;
    }, [visible, onDismiss]);
    return visible ? <View>{children}</View> : null;
  };
  return { __esModule: true, default: MockModal };
});

beforeAll(initI18nEn);
beforeEach(() => mockPush.mockClear());
const at = (x: number, y: number) => ({ nativeEvent: { pageX: x, pageY: y } });
/** Past openArticle's 120 ms reason lookup, so an imperative push riding on the Link's would show. */
const pastLookup = () => new Promise((r) => setTimeout(r, 300));

const shown = {
  status: 'success',
  errorKind: null,
  more: 'idle',
  onRetry: () => {},
  onLoadMore: () => {},
  onRetryMore: () => {},
} as const;

describe('Search results', () => {
  const hit = { _id: 'hit-1', title_en: 'Cabinet falls', publication_name: null, country_code: null, image_url: null, pubDate: null } as never;

  it('shows no count, and asks for more when the end is near', async () => {
    const onLoadMore = jest.fn();
    await render(<ExploreSearchResults {...shown} hits={[hit]} onLoadMore={onLoadMore} />);
    expect(screen.queryByTestId('explore-search-count')).toBeNull();
    await fireEvent(screen.getByTestId('explore-search-results'), 'endReached');
    expect(onLoadMore).toHaveBeenCalled();
    expect(screen.queryByTestId('explore-search-more-loading')).toBeNull();
  });

  it('keeps the rows over a loading row, and over Retry after a failed page', async () => {
    const onRetryMore = jest.fn();
    const view = await render(<ExploreSearchResults {...shown} hits={[hit]} more="loading" />);
    expect(screen.getByTestId('explore-search-more-loading')).toBeTruthy();
    await view.rerender(<ExploreSearchResults {...shown} hits={[hit]} more="error" onRetryMore={onRetryMore} />);
    expect(screen.getByTestId('explore-search-result-hit-1')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('explore-search-more-retry'));
    expect(onRetryMore).toHaveBeenCalledTimes(1);
  });

  it('a tap pushes once, to the article route, preferring the reason', async () => {
    const hit = {
      _id: 'hit-1',
      title_en: 'Cabinet falls after the budget vote',
      publication_name: 'Harbour Daily',
      country_code: 'NL',
      image_url: null,
      pubDate: new Date().toISOString(),
    } as never;
    await render(<ExploreSearchResults {...shown} hits={[hit]} />);
    const row = screen.getByTestId('explore-search-result-hit-1');
    await fireEvent(row, 'pressIn', at(10, 10));
    await fireEvent.press(row, at(11, 11));
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/logged-in/article-detail',
      params: { articleId: 'hit-1', preferReason: '1' },
    });
  });
});

const ctx = { origin: 'http://localhost', now: Date.now() };
describe('World list', () => {
  it('a tap pushes once, carrying the story id', async () => {
    const list = articlesForCountry(null).slice(0, 1);
    server.use(
      mockGqlError('GetWorldHeadlines', 'GRAPHQL_VALIDATION_FAILED', { message: 'Cannot query field "worldHeadlines"' }),
      mockGql('GetTopHeadlinesForCountry', (v: Record<string, any>) => {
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
    const scope = { id: 'world', kind: 'world', label: '', icon: 'public', countryCodeAlpha3: null } as never;
    await render(<ScopeArticleList scope={scope} scrollHandler={(() => {}) as never} />);
    const row = await waitFor(() => screen.getByText(newsArticle(list[0], ctx).title_en as string, { includeHiddenElements: true }));
    await fireEvent(row, 'pressIn', at(10, 10));
    await fireEvent.press(row, at(11, 11));
    await pastLookup();
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush.mock.calls[0][0]).toEqual({
      pathname: '/logged-in/article-detail',
      params: { articleId: list[0].id, preferReason: '1', stableClusterId: stableClusterId(list[0]) },
    });
  });
});

describe('Publication page', () => {
  beforeEach(() => {
    __resetPublisherOrderSupport();
    __resetPublicationProfileSession();
  });

  it('a tap on a news row pushes once, to the article route, preferring the reason', async () => {
    const pub = articleFixtures.publications[0];
    const own = articleFixtures.articles.find((a) => a.publicationIndex === 0)!;
    await render(<PublicationPage publisherId={pub.publisherId} order="NEWEST" onBack={() => {}} />);
    const row = await waitFor(() => screen.getAllByText(own.title, { includeHiddenElements: true })[0]);
    await fireEvent(row, 'pressIn', at(10, 10));
    await fireEvent.press(row, at(11, 11));
    await pastLookup();
    expect(mockPush).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith({
      pathname: '/logged-in/article-detail',
      params: { articleId: own.id, preferReason: '1' },
    });
  });

  it('No preference on a star from a country opens its help only once the menu is gone', async () => {
    await setScopePreferenceKind({ scopeKind: 'country', scopeValue: 'NLD' }, 'boost', 'Netherlands', 'user');
    await render(<PublicationPage publisherId={articleFixtures.publications[0].publisherId} order="NEWEST" onBack={() => {}} />);
    await waitFor(() =>
      expect(screen.getByTestId('publication-pref-toggle').props).toMatchObject({
        accessibilityLabel: expect.stringContaining('Included with Netherlands'),
        accessibilityState: { disabled: false },
      }),
    );
    await openChoiceMenu('publication-pref', ['none', 'muted', 'prioritised']);
    await act(async () => void (await fireEvent.press(screen.getByTestId('publication-pref-none'))));
    expect(screen.queryByTestId('publication-pref-options')).toBeNull();
    const help = () => screen.queryByTestId('inherited-star-help', { includeHiddenElements: true });
    expect(help()).toBeNull();
    await act(async () => mockDismissed?.());
    expect(help()).toBeTruthy();
  });
});
