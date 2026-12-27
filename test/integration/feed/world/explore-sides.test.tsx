// Explore's two sides through the real WorldPages, TabPages, strip and lists, with the tabs and the order on
// the in-memory DB and the stories over MSW. Faked at the edges: the country pages, World's list, the sheet
// (its side is read), the cards, and Reanimated (shared values kept across renders).
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { consumePendingPage, setPendingPage } from '@/components/custom/nav/navigate-to-page';
import { forgetAllPublications } from '@/lib/explore/all-publications';
import { addPublicationTab } from '@/lib/explore/publication-tabs';
import { resetPageOrders, setWorldPageOrder, usePageOrderStore } from '@/lib/navigation/page-order';
import { useNetworkStore } from '@/lib/stores/network-store';
import { graphql, HttpResponse, initI18nEn, server } from '@/test/helpers';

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
jest.mock('expo-router', () => ({
    ...jest.requireActual('expo-router/react-navigation'),
    router: { push: jest.fn() },
    useFocusEffect: () => undefined,
    useIsFocused: () => true,
    useNavigation: () => ({ getParent: () => undefined, isFocused: () => true }),
    useRoute: () => ({ key: 'index' }),
}));
jest.mock('@/lib/hooks/use-collapsible-header', () => {
    const header = {
        scrollHandler: () => {},
        headerStyle: {},
        onHeaderLayout: () => {},
        headerHeight: 0,
        reveal: () => {},
        resetScrollOrigin: () => {},
        hidden: { value: 0 },
    };
    return { useCollapsibleHeader: () => header };
});
jest.mock('@/lib/haptics', () => ({ hapticLight: jest.fn(), hapticSelection: jest.fn() }));
jest.mock('@/lib/explore/world-pages', () => {
    const pages = [
        { id: 'world', scope: { id: 'world', kind: 'world', label: '' }, origin: 'world' },
        { id: 'country:NL', scope: { id: 'country:NLD', kind: 'country', label: 'Netherlands', countryCodeAlpha3: 'NLD' }, origin: 'browse' },
    ];
    const countries: string[] = [];
    return { useWorldPages: () => ({ pages, loaded: true, countries }), addWorldCountry: jest.fn(), removeWorldCountry: jest.fn() };
});
jest.mock('@/components/custom/explore/ScopeArticleList', () => () => null);
jest.mock('@/components/custom/explore/PageSortChip', () => () => null);
jest.mock('@/components/custom/toast/IndeterminateBar', () => () => null);
jest.mock('@/components/custom/explore/ExploreSetupSheet', () => ({ side, visible }: any) => {
    const { Text } = jest.requireActual('react-native');
    return visible ? jest.requireActual('react').createElement(Text, { testID: 'sheet' }, side) : null;
});
jest.mock('@/components/custom/cards/ArticleStandaloneCompactCard', () => ({
    ArticleStandaloneCompactCard: ({ article }: any) => {
        const { Text } = jest.requireActual('react-native');
        return jest.requireActual('react').createElement(Text, { testID: `row-${article._id}` }, article._id);
    },
}));

import { WorldPages } from '@/components/custom/world/WorldPages';

const article = (id: string, hour: number) => ({
    __typename: 'NewsArticle',
    _id: id,
    title: id,
    title_en_internal_only: id,
    description: null,
    description_en_internal_only: null,
    pubDate: `2026-12-18T${String(hour).padStart(2, '0')}:00:00.000Z`,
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
const STORIES: Record<string, ReturnType<typeof article>[]> = {
    a: [article('a1', 12), article('a2', 11), article('a3', 10)],
    b: [article('b1', 8)],
};
let sent: { op: string; vars: Record<string, unknown> }[];

const hidden = { includeHiddenElements: true } as const;
/** The chips under the switch, in order. */
const chips = () =>
    screen
        .queryAllByTestId(/^page-pill-.*-frame$/, hidden)
        .map((el) => String(el.props.testID).slice('page-pill-'.length, -'-frame'.length))
        .filter((id) => id !== 'held');
const isOpen = (id: string) => screen.getByTestId(`page-pill-${id}`).props.accessibilityState.selected;
const press = (id: string) => fireEvent.press(screen.getByTestId(`page-pill-${id}`));
const open = async () => {
    await render(
        <GestureHandlerRootView>
            <WorldPages />
        </GestureHandlerRootView>,
    );
    await fireEvent(screen.getByTestId('world-pages-pager'), 'layout', { nativeEvent: { layout: { width: 390 } } });
};
const addTwo = async () => {
    await addPublicationTab({ publisherId: 'a', rawName: 'Alpha' });
    await addPublicationTab({ publisherId: 'b', rawName: 'Bravo' });
};

beforeAll(initI18nEn);
beforeEach(() => {
    sent = [];
    resetPageOrders();
    forgetAllPublications();
    consumePendingPage('world');
    useNetworkStore.setState({ isConnected: true, serverReachable: true } as never);
    server.use(
        graphql.operation(({ operationName, variables }) => {
            if (!operationName.startsWith('GetArticlesForPublisher')) return undefined;
            sent.push({ op: operationName, vars: variables });
            return HttpResponse.json({
                data: {
                    articlesForPublisher: {
                        __typename: 'ArticlesForPublicationSourceResponse',
                        articles: STORIES[variables.newsPublisherId as string] ?? [],
                        pageInfo: { __typename: 'PageInfo', endCursor: null, hasNextPage: false, pageSize: 10 },
                        itemCursors: [],
                    },
                },
            });
        }),
    );
});

it('opens on Places; each side has its own tabs and keeps the one it was left on', async () => {
    await addTwo();
    await open();
    await waitFor(() => expect(chips()).toEqual(['world', 'country:NL']));
    expect(isOpen('places')).toBe(true);
    await press('country:NL');

    await press('publications');
    await waitFor(() => expect(chips()).toEqual(['pub:all', 'pub:a', 'pub:b']));
    expect(isOpen('pub:all')).toBe(true);
    await press('pub:b');

    await press('places');
    expect(chips()).toEqual(['world', 'country:NL']);
    expect(isOpen('country:NL')).toBe(true);
    await press('publications');
    expect(isOpen('pub:b')).toBe(true);
});

it("All mixes everyone's newest by time, one ordinary request per publication, and none before it is opened", async () => {
    await addTwo();
    await open();
    await waitFor(() => expect(chips()).toContain('country:NL'));
    expect(sent).toEqual([]);
    await press('publications');
    await screen.findByTestId('row-a1');
    // Two of Alpha's, then Bravo's older one, then Alpha again.
    expect(screen.getAllByTestId(/^row-/).map((r) => r.props.testID)).toEqual(['row-a1', 'row-a2', 'row-b1', 'row-a3']);
    expect(sent.map((r) => r.vars.newsPublisherId).sort()).toEqual(['a', 'b']);
    for (const { vars } of sent) expect(JSON.stringify(vars)).not.toMatch(/"a".*"b"|"b".*"a"/);
});

it('coming back to All asks no publication again; pulling the list does', async () => {
    await addTwo();
    await open();
    await press('publications');
    await screen.findByTestId('row-a1');
    await press('places');
    await press('publications');
    await screen.findByTestId('row-a1');
    expect(sent).toHaveLength(2);
    await act(async () => screen.getByTestId('explore-pub-list-all').props.refreshControl.props.onRefresh());
    await waitFor(() => expect(sent).toHaveLength(4));
});

it('All is first and stays: not removed, not moved, and nothing goes before it', async () => {
    await addTwo();
    await open();
    await press('publications');
    await waitFor(() => expect(chips()).toHaveLength(3));
    const actions = (id: string) => (screen.getByTestId(`page-pill-${id}`).props.accessibilityActions ?? []).map((a: { name: string }) => a.name);
    expect(actions('pub:all')).toEqual([]);
    expect(actions('pub:a')).toEqual(['later', 'remove']);
    await fireEvent(screen.getByTestId('page-pill-pub:b'), 'accessibilityAction', { nativeEvent: { actionName: 'earlier' } });
    expect(chips()).toEqual(['pub:all', 'pub:b', 'pub:a']);
    expect(usePageOrderStore.getState().stored).not.toContain('pub:all');
});

it("an order from before the two sides keeps each side's own, and moving a place leaves the publications", async () => {
    await addTwo();
    setWorldPageOrder(['pub:b', 'country:NL', 'pub:a', 'world']);
    await open();
    await waitFor(() => expect(chips()).toEqual(['country:NL', 'world']));
    await fireEvent(screen.getByTestId('page-pill-world'), 'accessibilityAction', { nativeEvent: { actionName: 'earlier' } });
    expect(chips()).toEqual(['world', 'country:NL']);
    await press('publications');
    await waitFor(() => expect(chips()).toEqual(['pub:all', 'pub:b', 'pub:a']));
});

it('a link or shortcut to a publication opens its side, already open or not', async () => {
    await addTwo();
    setPendingPage('pub:b');
    await open();
    await waitFor(() => expect(chips()).toContain('pub:b'));
    expect(isOpen('pub:b')).toBe(true);

    await act(async () => setPendingPage('country:NL'));
    await waitFor(() => expect(chips()).toEqual(['world', 'country:NL']));
    expect(isOpen('country:NL')).toBe(true);

    await act(async () => setPendingPage('pub:a'));
    await waitFor(() => expect(chips()).toContain('pub:a'));
    expect(isOpen('pub:a')).toBe(true);
});

it('with no publication: one button that opens the publication search; + follows the side', async () => {
    await open();
    await press('publications');
    await fireEvent.press(await screen.findByTestId('explore-find-publication'));
    expect(screen.getByTestId('sheet')).toHaveTextContent('publications');
    expect(chips()).toEqual([]);
    expect(sent).toEqual([]);
    await press('places');
    await fireEvent.press(screen.getByTestId('world-add-pages'));
    expect(screen.getByTestId('sheet')).toHaveTextContent('places');
});
