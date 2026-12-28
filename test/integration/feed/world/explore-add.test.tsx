// Explore's add button and its field, through the real WorldPages, TabPages, strip, place search and stored rows.
// Faked at the edges: the news lists, the requests (MSW), and Reanimated (shared values kept across renders).
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { BackHandler, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { consumePendingPage } from '@/components/custom/nav/navigate-to-page';
import * as settingService from '@/lib/database/services/setting-service';
import { getPreferenceKind, setPreferenceKind } from '@/lib/database/services/publication-preference-service';
import { addBrowseCountry } from '@/lib/explore/browse-countries';
import { getBrowsePlaces } from '@/lib/explore/browse-places';
import { addPublicationTab } from '@/lib/explore/publication-tabs';
import { resetPageOrders, usePageOrderStore } from '@/lib/navigation/page-order';
import { useNetworkStore } from '@/lib/stores/network-store';
import { toastManager } from '@/lib/toast-manager';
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
let mockFocused = true;
jest.mock('expo-router', () => ({
    ...jest.requireActual('expo-router/react-navigation'),
    router: { push: jest.fn() },
    useFocusEffect: (cb: () => void) => jest.requireActual('react').useEffect(cb, [cb]),
    useIsFocused: () => mockFocused,
    useNavigation: () => ({ getParent: () => undefined, isFocused: () => mockFocused }),
    useRoute: () => ({ key: 'index' }),
}));
jest.mock('@/lib/hooks/use-collapsible-header', () => {
    const header = {
        scrollHandler: () => {},
        headerStyle: {},
        onHeaderLayout: () => {},
        headerHeight: 150,
        reveal: () => {},
        resetScrollOrigin: () => {},
        hidden: { value: 0 },
    };
    return { useCollapsibleHeader: () => header };
});
jest.mock('@/lib/haptics', () => ({ hapticLight: jest.fn(), hapticSelection: jest.fn() }));
jest.mock('@/components/custom/explore/ScopeArticleList', () => {
    const R = jest.requireActual('react');
    const { View } = jest.requireActual('react-native');
    const TapsOff = () => <View testID="scope-list" tapsOff={R.useContext(jest.requireActual('@/components/custom/nav/page-active').PageTapsOffContext)} />;
    return TapsOff;
});
jest.mock('@/components/custom/explore/PublicationArticleList', () => ({ __esModule: true, default: () => null, CountryLatestList: () => null }));
jest.mock('@/components/custom/explore/PlaceArticleList', () => ({ PlaceArticleList: () => null }));
jest.mock('@/components/custom/explore/PageSortChip', () => () => null);
jest.mock('@/components/custom/toast/IndeterminateBar', () => () => null);

import { WorldPages } from '@/components/custom/world/WorldPages';

const town = (city: string, region: string | null, countryCode: string) => ({
    __typename: 'Place',
    _id: `${countryCode}-${city}`,
    city,
    region,
    countryCode,
    displayName: city,
    normalized: city.toLowerCase(),
    population: 1,
    search_keys: [city.toLowerCase()],
});
const publisher = (id: string, name: string) => ({
    __typename: 'NewsPublisher',
    _id: id,
    name,
    country_code: 'NLD',
    country_name: 'Netherlands',
    website_url: null,
    subscription_uri: null,
    publicationSources: [],
    matchingSources: [],
});
const TOWNS = [
    town('Zzmarkerton', 'Overijssel', 'NL'),
    // The server also finds a town by a name in another script or by a later word of its name.
    { ...town('Bhopal', 'Madhya Pradesh', 'IN'), search_keys: ['bhopal', 'भोपाल'] },
    { ...town('San Francisco', 'California', 'US'), search_keys: ['san francisco', 'francisco'] },
];
const PUBLISHERS = [publisher('a', 'Alpha'), publisher('b', 'Bravo'), publisher('m', 'Muted Mail')];

const hidden = { includeHiddenElements: true } as const;
const chips = () =>
    screen
        .queryAllByTestId(/^page-pill-.*-frame$/, hidden)
        .map((el) => String(el.props.testID).slice('page-pill-'.length, -'-frame'.length))
        .filter((id) => id !== 'held');
const selected = (id: string) => screen.getByTestId(id).props.accessibilityState?.selected;
const press = (id: string) => act(async () => void fireEvent.press(screen.getByTestId(id)));
const type = (text: string) => act(async () => void fireEvent.changeText(screen.getByTestId('explore-add-field'), text));
const field = () => screen.queryByTestId('explore-add-field');
const ui = () => (
    <GestureHandlerRootView>
        <WorldPages />
    </GestureHandlerRootView>
);
const open = async () => {
    const view = await render(ui());
    await fireEvent(screen.getByTestId('world-pages-pager'), 'layout', { nativeEvent: { layout: { width: 390 } } });
    await waitFor(() => expect(chips()).toEqual(['world', 'country:NL']));
    return view;
};
/** Every testID on screen. */
const testIds = () => JSON.stringify(screen.toJSON()).match(/"testID":"[^"]*"/g)?.join() ?? '';

let failPlaces = false;
jest.setTimeout(30_000);
beforeAll(initI18nEn);
beforeEach(async () => {
    mockFocused = true;
    failPlaces = false;
    resetPageOrders();
    consumePendingPage('world');
    useNetworkStore.setState({ isConnected: true, serverReachable: true } as never);
    await addBrowseCountry('NL');
    server.use(
        graphql.operation(({ operationName, variables }) => {
            const q = String(variables.query ?? '').toLowerCase();
            if (operationName === 'PlaceSearch') {
                if (failPlaces) return HttpResponse.json({ errors: [{ message: 'boom' }] });
                return HttpResponse.json({ data: { placeSearch: TOWNS.filter((p) => p.search_keys.some((k) => k.startsWith(q))) } });
            }
            if (operationName === 'GetNewsPublishers') {
                return HttpResponse.json({
                    data: { newsPublishers: { __typename: 'NewsPublishersResponse', newsPublishers: PUBLISHERS, publishers: PUBLISHERS, pageInfo: { __typename: 'PageInfo', endCursor: null, hasNextPage: false, pageSize: 300 }, itemCursors: [] } },
                });
            }
            if (operationName === 'SearchPublishers') {
                return HttpResponse.json({ data: { searchPublishers: { __typename: 'PublisherSearchResponse', publishers: PUBLISHERS.filter((p) => p.name.toLowerCase().includes(q)), pageInfo: { __typename: 'PageInfo', endCursor: null, hasNextPage: false, pageSize: 20 } } } });
            }
            return undefined;
        }),
    );
});

it('the button names what the open side adds; no field until it is tapped', async () => {
    await open();
    expect(screen.getByTestId('explore-add').props.accessibilityLabel).toBe('Add a place');
    await press('page-pill-publications');
    expect(screen.getByTestId('explore-add').props.accessibilityLabel).toBe('Add a publication');
    expect(field()).toBeNull();
    expect(screen.queryByTestId('world-add-pages')).toBeNull();

    await press('explore-add');
    expect(field()!.props).toMatchObject({ autoFocus: true, placeholder: 'Find a publication' });
    // It stands where the switch stood.
    expect(screen.queryByTestId('page-pill-publications')).toBeNull();
});

it('Places: nothing listed at rest; a town makes its tab and its country, opens it, and the field closes', async () => {
    await open();
    await press('explore-add');
    expect(field()!.props.placeholder).toBe('City, town, village or country');
    expect(screen.queryByTestId('explore-add-list')).toBeNull();
    // Every tab but World carries its x.
    expect(screen.getByTestId('page-pill-country:NL-remove')).toBeTruthy();
    expect(screen.queryByTestId('page-pill-world-remove')).toBeNull();

    await type('zzm');
    await screen.findByTestId('explore-add-town-0');
    await press('explore-add-town-0');
    await waitFor(() => expect(chips()).toEqual(['world', 'country:NL', 'place-3', 'place-4']));
    await waitFor(() => expect(selected('page-pill-place-4')).toBe(true));
    expect((await getBrowsePlaces()).map((p) => p.city)).toEqual(['', 'Zzmarkerton']);
    expect(field()).toBeNull();
    expect(screen.queryByTestId('page-pill-country:NL-remove')).toBeNull();
    expect(usePageOrderStore.getState().stored).toEqual(['world', 'country:NL', 'place:NL|overijssel|', 'place:NL|overijssel|zzmarkerton']);

    // Already a tab: a check, and a tap only opens it.
    await press('page-pill-world');
    await press('explore-add');
    await type('zzm');
    await screen.findByTestId('explore-add-town-0');
    expect(selected('explore-add-town-0')).toBe(true);
    expect(testIds()).not.toMatch(/markerton/i);
    await press('explore-add-town-0');
    await waitFor(() => expect(selected('page-pill-place-4')).toBe(true));
    expect(chips()).toHaveLength(4);

    // A country the same way, and Return takes one named in full.
    await press('explore-add');
    await type('belgium');
    await act(async () => void fireEvent(field()!, 'submitEditing'));
    await waitFor(() => expect(selected('page-pill-country:BE')).toBe(true));
    expect(field()).toBeNull();
});

it('a town found by a name the phone does not hold stays while the words extend', async () => {
    await open();
    await press('explore-add');
    for (const [asked, longer] of [['भोप', 'भोपा'], ['franci', 'francis']]) {
        await type(asked);
        await screen.findByTestId('explore-add-town-0');
        // Before the new answer lands.
        await type(longer);
        expect(screen.queryByTestId('explore-add-town-0')).not.toBeNull();
        await type('qq');
        expect(screen.queryByTestId('explore-add-town-0')).toBeNull();
    }
});

it('Return takes the one town answered for a name in another script, never for part of an English one', async () => {
    await open();
    await press('explore-add');
    await type('francis');
    await screen.findByTestId('explore-add-town-0');
    await act(async () => void fireEvent(field()!, 'submitEditing'));
    await act(() => new Promise((r) => setTimeout(r, 500)));
    expect(await getBrowsePlaces()).toEqual([]);
    await type('भोपाल');
    await screen.findByTestId('explore-add-town-0');
    await act(async () => void fireEvent(field()!, 'submitEditing'));
    await waitFor(async () => expect((await getBrowsePlaces()).map((p) => p.city)).toContain('Bhopal'));
});

it("Publications: the country's are listed at once, never a tab or one not preferred; a tap adds the tab and no star", async () => {
    await setPreferenceKind('Muted Mail', 'mute');
    await addPublicationTab({ publisherId: 'a', rawName: 'Alpha' });
    await open();
    await press('page-pill-publications');
    await press('explore-add');
    await screen.findByText('Bravo');
    expect(screen.queryByTestId('explore-add-1')).toBeNull();
    await press('explore-add-0');
    await waitFor(() => expect(chips()).toEqual(['pub:a', 'pub:b']));
    await waitFor(() => expect(selected('page-pill-pub:b')).toBe(true));
    expect(await getPreferenceKind('Bravo')).toBe('none');
    expect(field()).toBeNull();

    // Found by name, a tab keeps its row with a check.
    await press('explore-add');
    expect(screen.getByTestId('page-pill-pub:b-remove')).toBeTruthy();
    await type('alph');
    await waitFor(() => expect(selected('explore-add-0')).toBe(true));
    await press('explore-add-0');
    await waitFor(() => expect(selected('page-pill-pub:a')).toBe(true));
    expect(field()).toBeNull();
});

it('the check, Back, a tap on the news and leaving the tab each close the field', async () => {
    let back: Parameters<typeof BackHandler.addEventListener>[1] | undefined;
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
        back = handler;
        return { remove: () => { back = undefined; } };
    });
    const view = await open();
    const closed = async () => {
        expect(field()).toBeNull();
        expect(screen.getByTestId('page-pill-places')).toBeTruthy();
        expect(screen.queryByTestId('page-pill-country:NL-remove')).toBeNull();
        await press('explore-add');
        // The words do not come back.
        expect(field()!.props.value).toBe('');
        await type('q');
    };
    await press('explore-add');
    await type('q');
    // With words the check is Return: no full match, so nothing closes.
    await press('explore-add-done');
    expect(field()!.props.value).toBe('q');
    await type('');
    await press('explore-add-done');
    await closed();
    await act(async () => expect(back!({} as never)).toBe(true));
    expect(back).toBeUndefined();
    await closed();
    await fireEvent(screen.getByTestId('world-pages-body'), 'touchEnd');
    await closed();
    mockFocused = false;
    await view.rerender(ui());
    mockFocused = true;
    await view.rerender(ui());
    expect(field()).toBeNull();
    jest.restoreAllMocks();
});

it('says when the search failed and when a tab was not saved', async () => {
    const said = jest.spyOn(toastManager, 'showInfo').mockImplementation(() => {});
    await open();
    await press('explore-add');
    failPlaces = true;
    await type('zzm');
    await screen.findByText('Search is unavailable right now');
    failPlaces = false;
    await press('explore-add-retry');
    await screen.findByTestId('explore-add-town-0');
    const write = jest.spyOn(settingService, 'setSetting').mockRejectedValue(new Error('cannot write Zzmarkerton'));
    await press('explore-add-town-0');
    await waitFor(() => expect(said).toHaveBeenCalledTimes(1));
    write.mockRestore();
    said.mockRestore();
    expect(chips()).toEqual(['world', 'country:NL']);
    expect(field()).toBeNull();
});

it('a quick second tap adds nothing, on the news that came under the finger', async () => {
    await open();
    await press('page-pill-publications');
    await press('explore-add');
    await screen.findByText('Alpha');
    await press('explore-add-0');
    expect(screen.queryByTestId('explore-add-list')).toBeNull();
    expect(screen.getByTestId('explore-add-rest')).toBeTruthy();
    await waitFor(() => expect(chips()).toEqual(['pub:a']));
    await waitFor(() => expect(screen.queryByTestId('explore-add-rest')).toBeNull());
});

it('Return adds only a publication named in full', async () => {
    await open();
    await press('page-pill-publications');
    await press('explore-add');
    await screen.findByText('Bravo');
    for (const words of ['b', 'brav']) {
        await type(words);
        await act(async () => void fireEvent(field()!, 'submitEditing'));
        await act(() => new Promise((r) => setTimeout(r, 500)));
        expect(chips()).toEqual([]);
        expect(screen.getByText('Bravo', { exact: false })).toBeTruthy();
    }
    await type(' BRAVO');
    await act(async () => void fireEvent(field()!, 'submitEditing'));
    await waitFor(() => expect(chips()).toEqual(['pub:b']));
});

it('nothing lies over the news, so a swipe scrolls it, and the scroll closes the field', async () => {
    await open();
    const tapsOff = () => screen.getAllByTestId('scope-list')[0].props.tapsOff;
    expect(tapsOff()).toBe(false);
    await press('explore-add');
    expect(screen.queryByTestId('explore-remove-mode-scrim')).toBeNull();
    // The card under the finger never opens, and a page that claims the touch would stop the list scrolling on iOS.
    expect(tapsOff()).toBe(true);
    expect(Object.keys(screen.getByTestId('world-pages-body').props).filter((k) => k.includes('Responder'))).toEqual([]);
    await fireEvent(screen.getByTestId('world-pages-body'), 'touchCancel');
    expect(field()).toBeNull();
    expect(tapsOff()).toBe(false);
});

it("the field sets its own line height: iOS keeps the last field's for the placeholder", async () => {
    await open();
    await press('explore-add');
    expect(StyleSheet.flatten(field()!.props.style).lineHeight).toBeGreaterThan(0);
});
