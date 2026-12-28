// A town's or region's list in Explore: its own stories only. Real:
// PlaceArticleList, the shared list and paging hook, ArticleService, Apollo and MSW. Faked: reanimated, cards.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { graphql, HttpResponse, initI18nEn, server } from '@/test/helpers';
import { useDisplayPrefsStore } from '@/lib/stores/display-prefs-store';
import { useNetworkStore } from '@/lib/stores/network-store';
import { PageTapsOffContext } from '@/components/custom/nav/page-active';
import { PlaceArticleList } from '@/components/custom/explore/PlaceArticleList';
import PublicationArticleList from '@/components/custom/explore/PublicationArticleList';

const mockDrawers = new Set<unknown>();
/** The empty mark: its clock, its frame worklet and the style that reads the clock. */
const mockMark = { running: jest.fn(), frame: (_: unknown) => {}, style: (): any => null };
jest.mock('react-native-reanimated', () => {
    const { FlatList, View } = jest.requireActual('react-native');
    const R = jest.requireActual('react');
    return {
        useSharedValue: (v: unknown) =>
            R.useRef({ value: v, get() { return this.value; }, set(next: unknown) { this.value = next; } }).current,
        useAnimatedStyle: (updater: () => any) => {
            mockMark.style = updater;
            return updater();
        },
        useFrameCallback: (frame: (f: unknown) => void) => {
            mockMark.frame = frame;
            return R.useRef({ setActive: mockMark.running }).current;
        },
        __esModule: true,
        default: {
            View,
            // Every row drawer the list was handed.
            FlatList: (props: any) => {
                mockDrawers.add(props.renderItem);
                return R.createElement(FlatList, props);
            },
        },
        useAnimatedScrollHandler: () => () => {},
        useComposedEventHandler: () => () => {},
        runOnJS: (f: unknown) => f,
    };
});
jest.mock('@/components/custom/cards/ArticleStandaloneCompactCard', () => {
    const { Text } = jest.requireActual('react-native');
    const R = jest.requireActual('react');
    return { ArticleStandaloneCompactCard: ({ article }: any) => R.createElement(Text, { testID: `row-${article._id}` }, article._id) };
});

const EMPTY = 'Nothing new here today';
const OFFLINE = "You're offline. World pages and search need a connection.";
const northHolland = { countryCode: 'NL', region: 'North Holland', city: '', normalized: '' };
const hilversum = { countryCode: 'NL', region: 'North Holland', city: 'Hilversum', normalized: 'hilversum' };

type Row = [string, 'CITY' | 'REGION'];
/** One entry per request, in order: a page of rows, or 'fail'. The last one repeats. */
let pages: (Row[] | 'fail')[];
let requests: Record<string, unknown>[];

const article = (id: string) => ({
    __typename: 'NewsArticle',
    _id: id,
    title: id,
    title_en_internal_only: id,
    description: null,
    description_en_internal_only: null,
    pubDate: '2026-12-18T08:00:00.000Z',
    article_url: `https://example.com/${id}`,
    image_url: null,
    creator: null,
    source_uri: null,
    original_language_code: 'en',
    geo_tags: [],
    event_type: null,
    entities: [],
    publicationSource: { __typename: 'PublicationSource', _id: 's1', publication_name: 'Harbour Daily', country_code: 'NLD' },
});

beforeAll(initI18nEn);
beforeEach(() => {
    requests = [];
    pages = [[]];
    useNetworkStore.setState({ isConnected: true, serverReachable: true } as never);
    const answer = ({ variables }: { variables: Record<string, unknown> }): any => {
        const i = requests.push(variables) - 1;
        const page = pages[Math.min(i, pages.length - 1)];
        if (page === 'fail') return HttpResponse.json({ errors: [{ message: 'boom' }] });
        const more = i < pages.length - 1;
        return HttpResponse.json({
            data: {
                articlesForPlace: {
                    __typename: 'ArticlesForPlaceResponse',
                    articles: page.map(([id]) => article(id)),
                    levels: page.map(([, level]) => level),
                    pageInfo: { __typename: 'CursorPageInfo', endCursor: more ? `c${i}` : null, hasNextPage: more, pageSize: 20 },
                },
            },
        });
    };
    server.use(graphql.query('GetArticlesForPlace', answer), graphql.query('GetArticlesForRegion', answer));
});

const show = (place: Parameters<typeof PlaceArticleList>[0]['place'] = hilversum) =>
    render(<PlaceArticleList place={place} active headerHeight={0} bottomClearance={0} />);
const list = () => screen.getByTestId('explore-place-list');
const texts = () => screen.getAllByText(/./).map((el) => el.props.children);
const endReached = () => act(async () => { list().props.onEndReached?.(); });
const pull = () => act(async () => { list().props.refreshControl.props.onRefresh(); });

it('a town shows its own stories only, and stops asking where its region starts', async () => {
    pages = [[['a', 'CITY'], ['b', 'CITY']], [['b2', 'CITY'], ['c', 'REGION']], [['d', 'REGION']]];
    await show();
    await screen.findByTestId('row-b');
    expect(requests[0]).toEqual(expect.objectContaining({ countryCode: 'NL', region: 'North Holland', city: 'hilversum' }));
    await endReached();
    await screen.findByTestId('row-b2');
    expect(requests[1]).toEqual(expect.objectContaining({ after: 'c0' }));
    await endReached();
    await act(() => new Promise((r) => setTimeout(r, 30)));
    expect(requests).toHaveLength(2);
    expect(texts()).toEqual(['a', 'b', 'b2']);
    expect(screen.queryAllByRole('header')).toEqual([]);
});

it('a region shows every story it is given, and asks on', async () => {
    pages = [[['c', 'REGION']], [['d', 'REGION']]];
    await show(northHolland);
    await screen.findByTestId('row-c');
    await endReached();
    await screen.findByTestId('row-d');
    expect(texts()).toEqual(['c', 'd']);
    expect(requests[0]).not.toHaveProperty('city');
});

it('a town with nothing of its own says so, and pull to refresh still works', async () => {
    pages = [[['c', 'REGION']], [['a', 'CITY']]];
    await show();
    await screen.findByText(EMPTY);
    expect(texts()).toEqual([EMPTY]);
    await pull();
    await screen.findByTestId('row-a');
});

it('with taps off on the page the news takes none, and the list itself still scrolls', async () => {
    pages = [[['a', 'CITY']]];
    await render(
        <PageTapsOffContext.Provider value>
            <PlaceArticleList place={hilversum} active headerHeight={0} bottomClearance={0} />
        </PageTapsOffContext.Provider>,
    );
    await screen.findByTestId('row-a');
    expect(list().props.contentContainerStyle.pointerEvents).toBe('none');
    expect(list().props.pointerEvents).toBeUndefined();
});

it('an empty region says so too', async () => {
    await show(northHolland);
    await screen.findByText(EMPTY);
});

describe('the mark over an empty tab', () => {
    afterEach(() => useDisplayPrefsStore.setState({ liteMode: false }));
    const at = (active: boolean) => <PlaceArticleList place={hilversum} active={active} headerHeight={0} bottomClearance={0} />;

    it('moves only while its tab is the open one, and goes on from where it stopped', async () => {
        const view = await render(at(true));
        await screen.findByText(EMPTY);
        expect(mockMark.running).toHaveBeenLastCalledWith(true);
        const before = mockMark.style();
        mockMark.frame({ timeSincePreviousFrame: 2000 });
        const after = mockMark.style();
        expect(after).not.toEqual(before);
        await view.rerender(at(false));
        expect(mockMark.running).toHaveBeenLastCalledWith(false);
        mockMark.frame({ timeSincePreviousFrame: null });
        expect(mockMark.style()).toEqual(after);
        // Read outside the style's own body, the clock would be read once and the light would stand still.
        const closure = Object.values((mockMark.style as { __closure?: object }).__closure ?? {});
        expect(closure.some((v) => typeof (v as { get?: unknown })?.get === 'function')).toBe(true);
    });

    it('stands still in Lite', async () => {
        useDisplayPrefsStore.setState({ liteMode: true });
        await render(at(true));
        await screen.findByText(EMPTY);
        expect(mockMark.running).not.toHaveBeenCalledWith(true);
        expect(screen.queryByTestId('explore-empty-mark')).toBeNull(); // not read out
        expect(screen.getByTestId('explore-empty-mark', { includeHiddenElements: true })).toBeTruthy();
    });
});

it('a load error offers Try again and is not shown as no stories', async () => {
    pages = ['fail', [['a', 'CITY']]];
    await show();
    await screen.findByTestId('explore-pub-error');
    expect(screen.queryByText(EMPTY)).toBeNull();
    await fireEvent.press(screen.getByTestId('explore-pub-retry'));
    await screen.findByTestId('row-a');
});

it('a next page error keeps the list and offers Try again', async () => {
    pages = [[['a', 'CITY']], 'fail', [['c', 'CITY']]];
    await show();
    await screen.findByTestId('row-a');
    await endReached();
    await fireEvent.press(await screen.findByTestId('explore-pub-more-retry'));
    await screen.findByTestId('row-c');
    expect(screen.getByTestId('row-a')).toBeTruthy();
});

it('offline asks for nothing and loads when the link returns', async () => {
    useNetworkStore.setState({ isConnected: false } as never);
    pages = [[['a', 'CITY']]];
    await show();
    await screen.findByText(OFFLINE);
    expect(screen.queryByText(EMPTY)).toBeNull();
    expect(requests).toHaveLength(0);
    await act(async () => { useNetworkStore.setState({ isConnected: true } as never); });
    await waitFor(() => expect(screen.getByTestId('row-a')).toBeTruthy());
});

it('a page that was never the visible one sends nothing until it is', async () => {
    pages = [[['a', 'CITY']]];
    const at = (active: boolean) => <PlaceArticleList place={hilversum} active={active} headerHeight={0} bottomClearance={0} />;
    const view = await render(at(false));
    await act(() => new Promise((r) => setTimeout(r, 30)));
    expect(requests).toEqual([]);
    expect(screen.getByTestId('explore-pub-loading')).toBeTruthy();
    await view.rerender(at(true));
    await screen.findByTestId('row-a');
    // Once seen it stays loaded.
    await view.rerender(at(false));
    expect(screen.getByTestId('row-a')).toBeTruthy();
    expect(requests).toHaveLength(1);
});

// Setup shows a town's tab the moment it is picked, and shows Continue once its list has settled.
it.each([
    ['a town with no story yet', [] as Row[], 'empty', /Nothing new here today/],
    ['a server without town news', 'fail' as const, 'error', null],
])('%s settles, so setup never waits on it', async (_case, page, status, line) => {
    pages = [page];
    const onSettled = jest.fn();
    await render(<PlaceArticleList place={hilversum} active headerHeight={0} bottomClearance={0} onSettled={onSettled} />);
    await waitFor(() => expect(onSettled).toHaveBeenCalledWith(status));
    if (line) expect(screen.getByText(line)).toBeTruthy();
    else expect(screen.getByTestId('explore-pub-retry')).toBeTruthy();
});

describe('the publication list, which shares the empty states', () => {
    const showPublication = () => render(<PublicationArticleList publisherId="p1" active headerHeight={0} bottomClearance={0} />);
    const answer = (failed: boolean) =>
        server.use(
            graphql.query('GetArticlesForPublisher', () =>
                HttpResponse.json(
                    failed
                        ? { errors: [{ message: 'boom' }] }
                        : {
                              data: {
                                  articlesForPublisher: {
                                      __typename: 'ArticlesForPublicationSourceResponse',
                                      articles: [],
                                      pageInfo: { __typename: 'PageInfo', endCursor: null, hasNextPage: false, pageSize: 20 },
                                      itemCursors: [],
                                  },
                              },
                          },
                ),
            ),
        );
    const NONE = 'No recent articles from this source.';

    it('offline says so, not that there is no news', async () => {
        useNetworkStore.setState({ isConnected: false } as never);
        await showPublication();
        await screen.findByText(OFFLINE);
        expect(screen.queryByText(NONE)).toBeNull();
    });

    it('a failed load offers Try again, not that there is no news', async () => {
        answer(true);
        await showPublication();
        await screen.findByTestId('explore-pub-error');
        expect(screen.getByTestId('explore-pub-retry')).toBeTruthy();
        expect(screen.queryByText(NONE)).toBeNull();
    });

    it('a next page does not rebuild the row drawer', async () => {
        let asked = 0;
        server.use(
            graphql.query('GetArticlesForPublisher', () => {
                const n = asked++;
                return HttpResponse.json({
                    data: {
                        articlesForPublisher: {
                            __typename: 'ArticlesForPublicationSourceResponse',
                            articles: [article(`p${n}`)],
                            pageInfo: { __typename: 'PageInfo', endCursor: n ? null : 'c0', hasNextPage: !n, pageSize: 20 },
                            itemCursors: [],
                        },
                    },
                });
            }),
        );
        await showPublication();
        await screen.findByTestId('row-p0');
        mockDrawers.clear();
        await act(async () => { screen.getByTestId('explore-pub-list-p1').props.onEndReached?.(); });
        await screen.findByTestId('row-p1');
        expect(mockDrawers.size).toBe(1);
    });

    it('a load that succeeded empty says there is no news', async () => {
        answer(false);
        await showPublication();
        await screen.findByText(NONE);
    });
});
