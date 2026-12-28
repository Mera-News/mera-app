// The World topic pill and sheet. Real: WorldPages, WorldTopicPill, ScopeArticleList header, the
// hook, ArticleService, Apollo and MSW. Faked at the edges: the pager (TabPages renders the chosen
// page), the sheet primitive (its onClosed is fired by the test), the pages list, reanimated, cards.
// The feature ships OFF (lib/config/feature-gates.ts); these tests keep its code honest while hidden.
jest.mock('@/lib/config/feature-gates', () => ({
    ...jest.requireActual('@/lib/config/feature-gates'),
    WORLD_TOPIC_PILL_ENABLED: true,
}));

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import React from 'react';
import { graphql, HttpResponse, initI18nEn, mockGql, server } from '@/test/helpers';
import { __resetExploreWindowSupport, __resetWorldTopicsSupport } from '@/lib/article-service';
import { useNetworkStore } from '@/lib/stores/network-store';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';

let mockClosed: (() => void) | undefined;
let mockClose: (() => void) | undefined;
jest.mock('@/components/ui/bottom-sheet', () => {
    const { View } = jest.requireActual('react-native');
    const R = jest.requireActual('react');
    return {
        BottomSheet: ({ open, onClose, onClosed, children, testID }: any) => {
            mockClosed = onClosed;
            mockClose = onClose;
            return open ? R.createElement(View, { testID }, children) : null;
        },
    };
});
jest.mock('react-native-reanimated', () => {
    const { FlatList, View } = jest.requireActual('react-native');
    const R = jest.requireActual('react');
    return {
        useSharedValue: (v: unknown) => R.useRef({ value: v }).current,
        __esModule: true,
        default: { View, FlatList },
        useAnimatedScrollHandler: () => () => {},
        FadeIn: { duration() { return this; }, reduceMotion() { return this; } }, FadeOut: { duration() { return this; }, reduceMotion() { return this; } }, ReduceMotion: { Never: 'never' },
        useComposedEventHandler: () => () => {},
        runOnJS: (f: unknown) => f,
    };
});
jest.mock('@/components/custom/toast/IndeterminateBar', () => () => null);
// The country pages' sort chip (page-sort.test.tsx covers it).
jest.mock('@/components/custom/nav/InlineChoiceChip', () => () => null);
jest.mock('@/components/custom/explore/ExploreAdd', () => ({ AddField: () => null, AddList: () => null, useHasWords: () => false }));
jest.mock('@/components/custom/explore/ExploreSides', () => () => null);
jest.mock('@/components/custom/cards/ArticleStandaloneCompactCard', () => ({ ArticleStandaloneCompactCard: () => null }));
let mockCountries: string[] = [];
jest.mock('@/lib/explore/world-pages', () => {
    const scope = (id: string, label: string, a3: string | null) => ({ id, kind: id === 'world' ? 'world' : 'country', label, icon: 'flag', countryCodeAlpha3: a3 });
    const pages = [
        { id: 'world', scope: scope('world', '', null), origin: 'world' },
        { id: 'country:NL', scope: scope('country:NLD', 'Netherlands', 'NLD'), origin: 'browse' },
    ];
    return { useWorldPages: () => ({ pages, loaded: true, countries: mockCountries }), addWorldCountry: jest.fn(), removeWorldCountry: jest.fn() };
});
jest.mock('@/lib/navigation/page-order', () => ({
    ...jest.requireActual('@/lib/navigation/page-order'),
    setWorldPageOrder: jest.fn(),
    usePageOrderStore: (sel: (s: { stored: null }) => unknown) => sel({ stored: null }),
    applyPageOrder: (_stored: unknown, ids: string[]) => ids,
}));
jest.mock('@/components/custom/publication-preferences/use-adjusted-sources', () => {
    const publications: unknown[] = [];
    return { useAdjustedSources: () => ({ publications }) };
});
jest.mock('@/components/custom/nav/TabPages', () => {
    const R = jest.requireActual('react');
    const { View, Pressable, Text } = jest.requireActual('react-native');
    return {
        __esModule: true,
        default: function TabPagesMock({ pages, renderPage }: any) {
            const [cur, setCur] = R.useState(pages[0].id);
            return R.createElement(
                View,
                null,
                ...pages.map((p: any) =>
                    R.createElement(Pressable, { key: p.id, testID: `go-${p.id}`, onPress: () => setCur(p.id) }, R.createElement(Text, null, p.id)),
                ),
                R.createElement(R.Fragment, { key: cur }, renderPage({ pageId: cur, active: true, header: { headerHeight: 0, scrollHandler: () => {} } })),
            );
        },
    };
});

import { WorldPages } from '@/components/custom/world/WorldPages';

const TOPICS = [
    { __typename: 'CanonicalTopic', id: 'ct-politics', path: '/Politics', label: 'Politics', level: 1, parentId: null },
    { __typename: 'CanonicalTopic', id: 'ct-sports', path: '/Sports', label: 'Sports', level: 1, parentId: null },
    { __typename: 'CanonicalTopic', id: 'ct-ref', path: '/Reference', label: 'Reference', level: 1, parentId: null },
];
const facet = (topicId: string, count: number) => ({ __typename: 'CanonicalTopicFacet', topicId, count });
/** The World documents: with the reader's countries and language, with the language, and with neither. */
const WORLD_DOCS = /^GetWorldHeadlines(ForLanguage|ForReader)?$/;
let facetsFor: (code: string) => unknown[];
let sent: { code: string; ids?: string[] }[];

function install() {
    server.use(
        mockGql('GetCanonicalTopics', { canonicalTopics: TOPICS }),
        graphql.operation(({ operationName, variables }) => {
            if (!WORLD_DOCS.test(operationName)) return undefined;
            sent.push({ code: variables.countryCode as string, ids: variables.canonicalTopicIds as string[] | undefined });
            return HttpResponse.json({
                data: {
                    worldHeadlines: {
                        __typename: 'WorldHeadlinesResponse',
                        headlines: [],
                        pageInfo: { __typename: 'PageInfo', hasNextPage: false, endCursor: null },
                        editionBuiltAt: null,
                        facets: facetsFor(variables.countryCode as string),
                    },
                },
            });
        }),
    );
}

async function pickRow(slug: string) {
    await fireEvent.press(await screen.findByTestId('world-topic-pill'));
    await fireEvent.press(await screen.findByTestId(`world-topic-row-${slug}`));
    await act(() => mockClosed?.());
}

beforeAll(initI18nEn);
beforeEach(() => {
    __resetExploreWindowSupport();
    __resetWorldTopicsSupport();
    sent = [];
    mockClosed = undefined;
    mockClose = undefined;
    useNetworkStore.setState({ isConnected: true, serverReachable: true } as never);
    facetsFor = (code) =>
        code === 'NLD' ? [facet('ct-sports', 3)] : [facet('ct-politics', 4), facet('ct-sports', 2), facet('ct-ref', 9)];
    install();
});
afterEach(() => {
    useAppLanguageStore.setState({ appLanguage: 'en' });
    mockCountries = [];
});

it('picking applies only after the sheet has closed, and the sheet hides Reference', async () => {
    await render(<WorldPages />);
    await fireEvent.press(await screen.findByTestId('world-topic-pill'));
    expect(await screen.findByTestId('world-topic-row-politics')).toBeTruthy();
    expect(screen.queryByTestId('world-topic-row-reference')).toBeNull();
    await fireEvent.press(screen.getByTestId('world-topic-row-politics'));
    expect(sent.some((s) => s.ids?.length)).toBe(false);
    expect(screen.queryByTestId('world-topic-clear')).toBeNull();
    await act(() => mockClosed?.());
    await waitFor(() => expect(sent.at(-1)?.ids).toEqual(['ct-politics']));
    expect(await screen.findByTestId('world-topic-clear')).toBeTruthy();
    expect(await screen.findByText('4 stories about Politics')).toBeTruthy();
});

it('a country switch keeps the pick when that page has it', async () => {
    await render(<WorldPages />);
    await pickRow('sports');
    await screen.findByText('2 stories about Sports');
    await fireEvent.press(screen.getByTestId('go-country:NL'));
    expect(await screen.findByText('3 stories about Sports')).toBeTruthy();
});

it('a country switch falls back with the line when that page lacks the pick', async () => {
    await render(<WorldPages />);
    await pickRow('politics');
    await screen.findByText('4 stories about Politics');
    await fireEvent.press(screen.getByTestId('go-country:NL'));
    expect(await screen.findByText('No Politics stories here right now, so this shows all topics.')).toBeTruthy();
    expect(screen.getByTestId('world-topic-clear')).toBeTruthy();
});

it('clear returns to All', async () => {
    await render(<WorldPages />);
    await pickRow('politics');
    await fireEvent.press(await screen.findByTestId('world-topic-clear'));
    await waitFor(() => expect(screen.queryByTestId('world-topic-clear')).toBeNull());
    await waitFor(() => expect(sent.at(-1)?.ids).toBeUndefined());
});

it('the latch hides the pill', async () => {
    server.use(
        graphql.operation(({ operationName }) =>
            WORLD_DOCS.test(operationName)
                ? HttpResponse.json({ errors: [{ message: 'x', extensions: { code: 'GRAPHQL_VALIDATION_FAILED' } }] })
                : undefined,
        ),
    );
    await render(<WorldPages />);
    await screen.findByTestId('explore-list');
    await waitFor(() => expect(sent.length).toBe(0));
    await act(async () => {});
    expect(screen.queryByTestId('world-topic-pill')).toBeNull();
});

it('the latch firing under a pick resets to All', async () => {
    await render(<WorldPages />);
    await pickRow('politics');
    await screen.findByTestId('world-topic-clear');
    server.use(
        graphql.operation(({ operationName, variables }) =>
            WORLD_DOCS.test(operationName) && variables.countryCode === 'NLD'
                ? HttpResponse.json({ errors: [{ message: 'x', extensions: { code: 'GRAPHQL_VALIDATION_FAILED' } }] })
                : undefined,
        ),
    );
    await fireEvent.press(screen.getByTestId('go-country:NL'));
    await waitFor(() => expect(screen.queryByTestId('world-topic-pill')).toBeNull());
    expect(screen.queryByTestId('world-topic-clear')).toBeNull();
});

it('is hidden offline', async () => {
    useNetworkStore.setState({ isConnected: false } as never);
    await render(<WorldPages />);
    await screen.findByTestId('explore-list');
    await act(async () => {});
    expect(screen.queryByTestId('world-topic-pill')).toBeNull();
});

it('is hidden when every facet is zero', async () => {
    facetsFor = () => [facet('ct-politics', 0), facet('ct-sports', 0)];
    await render(<WorldPages />);
    await screen.findByTestId('explore-list');
    await waitFor(() => expect(sent.length).toBeGreaterThan(0));
    await act(async () => {});
    expect(screen.queryByTestId('world-topic-pill')).toBeNull();
});

it('a page still loading never shows the previous page counts', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    server.use(
        graphql.operation(async ({ operationName, variables }) => {
            if (!WORLD_DOCS.test(operationName) || variables.countryCode !== 'NLD') return undefined;
            await gate;
            return undefined; // fall through to install()'s handler
        }),
    );
    await render(<WorldPages />);
    await screen.findByTestId('world-topic-pill');
    await fireEvent.press(screen.getByTestId('go-country:NL'));
    await waitFor(() => expect(screen.queryByTestId('world-topic-pill')).toBeNull());
    await act(async () => release());
    await fireEvent.press(await screen.findByTestId('world-topic-pill'));
    expect(await screen.findByTestId('world-topic-row-sports')).toBeTruthy();
    expect(screen.queryByTestId('world-topic-row-politics')).toBeNull();
});

it('the topic rows scroll inside a capped list, so a tall sheet keeps All topics on screen', async () => {
    await render(<WorldPages />);
    await fireEvent.press(await screen.findByTestId('world-topic-pill'));
    const list = await screen.findByTestId('world-topic-list');
    expect(list.type).toBe('RCTScrollView');
    const style = Object.assign({}, ...[list.props.style].flat(Infinity).filter(Boolean));
    expect(style.maxHeight).toBeGreaterThan(0);
    expect(style.maxHeight).toBeLessThan(874);
    expect(within(list).getByTestId('world-topic-row-all')).toBeTruthy();
    expect(within(list).getByTestId('world-topic-row-politics')).toBeTruthy();
});

it('a scrim tap or drag closes without picking', async () => {
    await render(<WorldPages />);
    await fireEvent.press(await screen.findByTestId('world-topic-pill'));
    await screen.findByTestId('world-topic-row-politics');
    await act(() => mockClose?.());
    await act(() => mockClosed?.());
    await act(async () => {});
    expect(screen.queryByTestId('world-topic-clear')).toBeNull();
    expect(sent.some((x) => x.ids?.length)).toBe(false);
});

it('a picked row applies even if the sheet never reports it has gone', async () => {
    await render(<WorldPages />);
    await fireEvent.press(await screen.findByTestId('world-topic-pill'));
    await fireEvent.press(await screen.findByTestId('world-topic-row-politics'));
    await waitFor(() => expect(sent.at(-1)?.ids).toEqual(['ct-politics']), { timeout: 3000 });
    expect(await screen.findByTestId('world-topic-clear')).toBeTruthy();
});

it('an app-language change asks for a fresh first page in the new language', async () => {
    const asked: { op: string; after: unknown; language: unknown }[] = [];
    server.use(
        graphql.operation(({ operationName, variables }) => {
            if (WORLD_DOCS.test(operationName)) asked.push({ op: operationName, after: variables.after, language: variables.language });
            return undefined;
        }),
    );
    await render(<WorldPages />);
    await waitFor(() => expect(asked.length).toBe(1));
    await act(() => useAppLanguageStore.setState({ appLanguage: 'fr' }));
    await waitFor(() => expect(asked.length).toBe(2));
    expect(asked).toEqual([
        { op: 'GetWorldHeadlinesForLanguage', after: undefined, language: 'en' },
        { op: 'GetWorldHeadlinesForLanguage', after: undefined, language: 'fr' },
    ]);
});

it('sends the reader\'s Places with the language', async () => {
    mockCountries = ['IND', 'NLD'];
    const asked: { op: string; countries: unknown; language: unknown }[] = [];
    server.use(
        graphql.operation(({ operationName, variables }) => {
            if (WORLD_DOCS.test(operationName)) asked.push({ op: operationName, countries: variables.countries, language: variables.language });
            return undefined;
        }),
    );
    await render(<WorldPages />);
    await waitFor(() => expect(asked.length).toBe(1));
    expect(asked[0]).toEqual({ op: 'GetWorldHeadlinesForReader', countries: ['IND', 'NLD'], language: 'en' });
});
