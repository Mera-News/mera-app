// Explore's Top headlines / Latest title menu. Real: WorldPages, ScopeArticleList, PublicationArticleList and its
// country port, the publication-articles hook, ArticleService, Apollo and MSW. Faked at the edges: the pager
// (TabPages renders the chosen page), the pages list, the choice chip (a row of buttons), reanimated, cards.
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { graphql, HttpResponse, initI18nEn, server } from '@/test/helpers';
import { __resetCountryOrderSupport, __resetExploreWindowSupport, __resetWorldTopicsSupport } from '@/lib/article-service';
import { useNetworkStore } from '@/lib/stores/network-store';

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
jest.mock('@/components/ui/bottom-sheet', () => ({ BottomSheet: () => null }));
jest.mock('@/components/custom/toast/IndeterminateBar', () => () => null);
jest.mock('@/components/custom/explore/ExploreSetupSheet', () => () => null);
jest.mock('@/components/custom/cards/ArticleStandaloneCompactCard', () => {
    const { Text } = jest.requireActual('react-native');
    const R = jest.requireActual('react');
    return { ArticleStandaloneCompactCard: ({ article }: any) => R.createElement(Text, { testID: `row-${article._id}` }, article._id) };
});
jest.mock('@/components/custom/nav/InlineChoiceChip', () => {
    const R = jest.requireActual('react');
    const { View, Pressable, Text } = jest.requireActual('react-native');
    return {
        __esModule: true,
        default: ({ options, value, labelOf, onChange, testID }: any) =>
            R.createElement(
                View,
                { testID: `${testID}-toggle`, accessibilityValue: { text: value } },
                ...options.map((o: string) => R.createElement(Pressable, { key: o, testID: `${testID}-${o}`, onPress: () => onChange(o) }, R.createElement(Text, null, labelOf(o)))),
            ),
    };
});
jest.mock('@/components/custom/explore/use-explore-pages', () => {
    const scope = (id: string, a3: string | null) => ({ id, kind: id === 'world' ? 'world' : 'country', label: a3 ? 'Netherlands' : '', icon: 'flag', countryCodeAlpha3: a3 });
    const pages = [
        { kind: 'world', id: 'world', world: { id: 'world', scope: scope('world', null), origin: 'world' } },
        { kind: 'country', id: 'country:NL', world: { id: 'country:NL', scope: scope('country:NLD', 'NLD'), origin: 'browse' } },
        { kind: 'publication', id: 'pub:p1', pub: { publisherId: 'p1', rawName: 'Harbour Daily', sourceNames: ['Harbour Daily'] } },
    ];
    return { useExplorePages: () => ({ pages, loaded: true, countries: [], followed: [], muted: [] }) };
});
jest.mock('@/components/custom/nav/TabPages', () => {
    const R = jest.requireActual('react');
    const { View, Pressable, Text } = jest.requireActual('react-native');
    return {
        __esModule: true,
        default: function TabPagesMock({ pages, renderPage, title }: any) {
            const [cur, setCur] = R.useState(pages[0].id);
            const heading = typeof title === 'function' ? title(cur) : title;
            return R.createElement(
                View,
                null,
                typeof heading === 'string' ? R.createElement(Text, { key: 'h', testID: 'plain-title' }, heading) : R.createElement(R.Fragment, { key: 'h' }, heading),
                ...pages.map((p: any) => R.createElement(Pressable, { key: p.id, testID: `go-${p.id}`, onPress: () => setCur(p.id) }, R.createElement(Text, null, p.id))),
                R.createElement(R.Fragment, { key: cur }, renderPage({ pageId: cur, active: true, header: { headerHeight: 0, scrollHandler: () => {} } })),
            );
        },
    };
});

import { WorldPages } from '@/components/custom/world/WorldPages';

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
const page = (ids: string[]) => ({
    __typename: 'ArticlesForPublicationSourceResponse',
    articles: ids.map(article),
    pageInfo: { __typename: 'PageInfo', endCursor: null, hasNextPage: false, pageSize: 20 },
    itemCursors: [],
});

let sent: { op: string; vars: Record<string, unknown> }[];
let countryOrderRejected: boolean;

beforeAll(initI18nEn);
beforeEach(() => {
    __resetExploreWindowSupport();
    __resetWorldTopicsSupport();
    __resetCountryOrderSupport();
    sent = [];
    countryOrderRejected = false;
    useNetworkStore.setState({ isConnected: true, serverReachable: true } as never);
    server.use(
        graphql.operation(({ operationName, variables }) => {
            if (!/^GetArticlesFor(Country|Publisher)/.test(operationName)) return undefined;
            sent.push({ op: operationName, vars: variables });
            if (operationName === 'GetArticlesForCountryOrdered' && countryOrderRejected) {
                return HttpResponse.json({ errors: [{ message: 'Unknown argument "order"', extensions: { code: 'GRAPHQL_VALIDATION_FAILED' } }] });
            }
            const key = operationName.startsWith('GetArticlesForCountry') ? 'articlesForCountry' : 'articlesForPublisher';
            const ids = variables.order === 'NEWEST' ? ['newest-1', 'newest-2'] : ['top-1'];
            return HttpResponse.json({ data: { [key]: page(ids) } });
        }),
    );
});

it('World has no Latest, so its title stays plain', async () => {
    await render(<WorldPages />);
    await screen.findByTestId('go-world');
    expect(screen.queryByTestId('explore-sort-toggle')).toBeNull();
    expect(screen.getByTestId('plain-title').props.children).toBe('Headlines');
});

it('one sort for every page: a country opens on Top headlines, Latest carries to the publication', async () => {
    await render(<WorldPages />);
    await fireEvent.press(screen.getByTestId('go-country:NL'));
    expect((await screen.findByTestId('explore-sort-toggle')).props.accessibilityValue.text).toBe('headlines');
    expect(sent.filter((r) => r.op.startsWith('GetArticlesForCountry'))).toHaveLength(0);

    await fireEvent.press(screen.getByTestId('explore-sort-latest'));
    await screen.findByTestId('row-newest-1');
    expect(sent).toEqual([{ op: 'GetArticlesForCountryOrdered', vars: expect.objectContaining({ countryCode: 'NLD', order: 'NEWEST' }) }]);

    // World shows headlines meanwhile; the choice survives the swipe.
    await fireEvent.press(screen.getByTestId('go-world'));
    expect(screen.queryByTestId('explore-sort-toggle')).toBeNull();
    await fireEvent.press(screen.getByTestId('go-pub:p1'));
    await screen.findByTestId('row-newest-1');
    expect(sent[sent.length - 1]).toEqual({ op: 'GetArticlesForPublisher', vars: expect.objectContaining({ newsPublisherId: 'p1', order: 'NEWEST' }) });
    expect(screen.getByTestId('explore-sort-toggle').props.accessibilityValue.text).toBe('latest');
});

it('a publication page opens on Top headlines', async () => {
    await render(<WorldPages />);
    await fireEvent.press(screen.getByTestId('go-pub:p1'));
    await screen.findByTestId('row-top-1');
    expect(sent[0]).toEqual({ op: 'GetArticlesForPublisher', vars: expect.objectContaining({ newsPublisherId: 'p1', order: 'TOP_HEADLINES' }) });
    expect(screen.getByTestId('explore-sort-toggle').props.accessibilityValue.text).toBe('headlines');
});

it('a server that ignores the country order takes Latest away', async () => {
    countryOrderRejected = true;
    await render(<WorldPages />);
    await fireEvent.press(screen.getByTestId('go-country:NL'));
    await fireEvent.press(await screen.findByTestId('explore-sort-latest'));
    await waitFor(() => expect(sent.map((r) => r.op)).toEqual(['GetArticlesForCountryOrdered', 'GetArticlesForCountry']));
    await waitFor(() => expect(screen.queryByTestId('explore-sort-toggle')).toBeNull());
});
