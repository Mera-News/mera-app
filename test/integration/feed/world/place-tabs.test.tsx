// Town tabs in Explore, through WorldPages: the sheet's search and suggestions, Done, × and Undo, and what
// must never carry a town (a request, a log, a testID). Real: WorldPages, the sheet, the place search, the
// stored rows, Apollo and MSW. Faked: the switch, the pager, the lists, the country pages, gestures' sheet.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useFocusEffect } from 'expo-router';
import React from 'react';

import database from '@/lib/database';
import { addBrowsePlace, getBrowsePlaces } from '@/lib/explore/browse-places';
import logger from '@/lib/logger';
import { loadPageOrders, resetPageOrders, usePageOrderStore } from '@/lib/navigation/page-order';
import * as settingService from '@/lib/database/services/setting-service';
import { usePublicationDisplayStore } from '@/lib/stores/publication-display-store';
import { toastManager } from '@/lib/toast-manager';
import { graphql, HttpResponse, initI18nEn, server } from '@/test/helpers';

let mockOn = true;
jest.mock('@/lib/config/feature-gates', () => {
    const real = jest.requireActual('@/lib/config/feature-gates');
    return Object.defineProperty({ ...real }, 'PLACE_TABS_ENABLED', { get: () => mockOn, enumerable: true });
});
jest.mock('@/lib/explore/world-pages', () => {
    const pages = [
        { id: 'world', scope: { id: 'world', kind: 'world', label: '' }, origin: 'world' },
        { id: 'country:NL', scope: { id: 'country:NLD', kind: 'country', label: 'Netherlands', countryCodeAlpha3: 'NLD' }, origin: 'browse' },
    ];
    const countries: string[] = [];
    return { useWorldPages: () => ({ pages, loaded: true, countries }), addWorldCountry: jest.fn(), removeWorldCountry: jest.fn() };
});
jest.mock('@/components/custom/explore/ScopeArticleList', () => () => null);
jest.mock('@/components/custom/explore/PublicationArticleList', () => ({ __esModule: true, default: () => null, CountryLatestList: () => null }));
const mockPlaceLists: Record<string, any> = {};
jest.mock('@/components/custom/explore/PlaceArticleList', () => ({
    PlaceArticleList: (props: any) => {
        mockPlaceLists[props.place.city] = props;
        return null;
    },
}));
jest.mock('@/components/custom/explore/PageSortChip', () => () => null);
jest.mock('@/components/custom/sheets/TallSheet', () => {
    const R = jest.requireActual('react');
    const { View, Pressable, Text } = jest.requireActual('react-native');
    const { GestureHandlerRootView } = jest.requireActual('react-native-gesture-handler');
    return {
        __esModule: true,
        default: ({ visible, footer, testID, children }: any) =>
            visible ? R.createElement(GestureHandlerRootView, null, R.createElement(View, { testID }, children, footer)) : null,
        SheetButton: ({ label, onPress, testID }: any) => R.createElement(Pressable, { onPress, testID }, R.createElement(Text, null, label)),
    };
});
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return { __esModule: true, default: ({ visible, children }: any) => (visible ? <View>{children}</View> : null) };
});
let mockPills: { id: string; label: string; icon?: string }[] = [];
jest.mock('@/components/custom/nav/TabPages', () => {
    const R = jest.requireActual('react');
    const { View, Pressable } = jest.requireActual('react-native');
    return {
        __esModule: true,
        default: ({ pages, renderPage, onAddPages, onRemovePage }: any) => {
            mockPills = pages;
            return R.createElement(
                View,
                null,
                R.createElement(Pressable, { testID: 'add', onPress: onAddPages }),
                ...pages.map((p: any, i: number) =>
                    R.createElement(
                        View,
                        { key: p.id },
                        R.createElement(Pressable, { testID: `remove-${i}`, onPress: () => onRemovePage(p.id) }),
                        renderPage({ pageId: p.id, active: false, header: { headerHeight: 0, scrollHandler: () => {} } }),
                    ),
                ),
            );
        },
    };
});

import { WorldPages } from '@/components/custom/world/WorldPages';

const row = (city: string, region: string | null, countryCode: string, normalized = city.toLowerCase()) => ({
    __typename: 'Place',
    _id: `${countryCode}-${region}-${normalized}`,
    city,
    region,
    countryCode,
    displayName: city,
    normalized,
    population: 1,
    search_keys: [normalized],
});
const DEVENTER = { countryCode: 'NL', region: 'Overijssel', city: 'Deventer', normalized: 'deventer' };

let rows: ReturnType<typeof row>[];
let searches: unknown[];
let failSearch: boolean;

beforeAll(initI18nEn);
beforeEach(() => {
    mockOn = true;
    rows = [row('Deventer', 'Overijssel', 'NL')];
    searches = [];
    failSearch = false;
    resetPageOrders();
    for (const k of Object.keys(mockPlaceLists)) delete mockPlaceLists[k];
    jest.mocked(useFocusEffect).mockImplementation((cb) => React.useEffect(cb, [cb]));
    server.use(
        graphql.query('PlaceSearch', ({ variables }) => {
            searches.push(variables.query);
            if (failSearch) return HttpResponse.json({ errors: [{ message: 'boom' }] });
            return HttpResponse.json({ data: { placeSearch: rows } });
        }),
    );
});

const labels = () => mockPills.map((p) => p.label);
const openSheet = async () => {
    await fireEvent.press(screen.getByTestId('add'));
    await waitFor(() => expect(screen.getByTestId('explore-setup-sheet')).toBeTruthy());
};
const type = (text: string) => act(async () => fireEvent.changeText(screen.getByTestId('explore-setup-field-input'), text));
const done = () => act(async () => { void fireEvent.press(screen.getByTestId('explore-setup-done')); });
/** The old setup's Places kept a town; new rows do not. */
const oldPlaceRow = (city: string, region: string | null, countryCode: string) =>
    database.write(async () => {
        await database.get<any>('locations').create((l: any) => {
            l.city = city;
            l.region = region;
            l.countryCode = countryCode;
            l.role = 'home';
            l.weight = 1;
            l.pinnedForWeather = false;
            l.provenance = 'user';
            l.createdAt = new Date();
            l.updatedAt = new Date();
        });
    });
/** Every testID on screen. */
const testIds = () => JSON.stringify(screen.toJSON()).match(/"testID":"[^"]*"/g)?.join() ?? '';

it('switch off: stored towns change nothing and no place request goes out', async () => {
    mockOn = false;
    await addBrowsePlace(DEVENTER);
    await oldPlaceRow('Hilversum', 'North Holland', 'NL');
    await render(<WorldPages />);
    await waitFor(() => expect(labels()).toEqual(['World', 'Netherlands']));
    await openSheet();
    expect(screen.queryByText(/Deventer|Hilversum/)).toBeNull();
    await type('Deventer');
    await act(() => new Promise((r) => setTimeout(r, 450)));
    expect(screen.queryByTestId('sources-place-0')).toBeNull();
    expect(searches).toEqual([]);
});

it('a town added from search is a tab after Done and a restart; × and Undo', async () => {
    const undo = jest.spyOn(toastManager, 'showUndoToast').mockImplementation(() => {});
    const first = await render(<WorldPages />);
    await waitFor(() => expect(labels()).toEqual(['World', 'Netherlands']));
    await openSheet();
    await type('Deven');
    await waitFor(() => expect(screen.getByTestId('sources-place-0')).toBeTruthy());
    expect(screen.getByText(/Overijssel, Netherlands/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('sources-place-0-add'));
    // Already in the draft: not offered twice.
    await waitFor(() => expect(screen.queryByTestId('sources-place-0')).toBeNull());
    await done();
    await waitFor(() => expect(labels()).toEqual(['World', 'Netherlands', 'Deventer']));
    expect(mockPills[2]).toMatchObject({ id: 'place:NL|overijssel|deventer', icon: 'place' });
    expect(mockPlaceLists.Deventer.place).toEqual(DEVENTER);
    expect(await getBrowsePlaces()).toEqual([DEVENTER]);

    // Restart, with the order the reader set.
    usePageOrderStore.setState({ stored: ['place:NL|overijssel|deventer', 'world', 'country:NL'] });
    await settingService.setSetting('nav_order_world', JSON.stringify(usePageOrderStore.getState().stored));
    await first.unmount();
    resetPageOrders();
    await act(() => loadPageOrders());
    await render(<WorldPages />);
    await waitFor(() => expect(labels()).toEqual(['Deventer', 'World', 'Netherlands']));

    await act(async () => { void fireEvent.press(screen.getByTestId('remove-0')); });
    await waitFor(() => expect(labels()).toEqual(['World', 'Netherlands']));
    expect(await getBrowsePlaces()).toEqual([]);
    await act(async () => { await undo.mock.calls[0][0].onUndo(); });
    await waitFor(() => expect(labels()).toEqual(['Deventer', 'World', 'Netherlands']));
    expect(await getBrowsePlaces()).toEqual([DEVENTER]);
});

it('a stored order naming a town that is gone reads fine', async () => {
    usePageOrderStore.setState({ stored: ['place:NL||gone', 'country:NL', 'world'] });
    await render(<WorldPages />);
    await waitFor(() => expect(labels()).toEqual(['Netherlands', 'World']));
});

it('suggests the towns of Places, and sends one only when its + is tapped', async () => {
    await oldPlaceRow('Deventer', 'Overijssel', 'NL');
    await oldPlaceRow('Atlantis', null, 'NL');
    rows = [row('Deventer', 'Gelderland', 'NL'), row('Deventer', 'Overijssel', 'NL'), row('Atlantisville', null, 'NL')];
    await render(<WorldPages />);
    await openSheet();
    await waitFor(() => expect(screen.getByTestId('explore-setup-suggest-place-0')).toBeTruthy());
    expect(searches).toEqual([]);

    // No row of that name: the suggestion goes, with the "no results" text.
    await fireEvent.press(screen.getByTestId('explore-setup-suggest-place-1-add'));
    await waitFor(() => expect(screen.queryByText('Atlantis')).toBeNull());
    expect(screen.getByTestId('explore-setup-place-note')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('explore-setup-suggest-place-0-add'));
    await waitFor(() => expect(screen.queryByTestId('explore-setup-suggest-place-0')).toBeNull());
    expect(searches).toEqual(['Atlantis', 'Deventer']);
    await done();
    await waitFor(async () => expect(await getBrowsePlaces()).toEqual([DEVENTER]));
});

it('a country-sized town is offered as the country only', async () => {
    rows = [row('Luxembourg', null, 'LU')];
    await render(<WorldPages />);
    await openSheet();
    await type('Luxembourg');
    await waitFor(() => expect(searches).toEqual(['Luxembourg']));
    await waitFor(() => expect(screen.getByTestId('sources-country-LUX')).toBeTruthy());
    expect(screen.queryByTestId('sources-place-0')).toBeNull();
});

it('a failed place search leaves countries and publications showing', async () => {
    failSearch = true;
    server.use(
        graphql.query('SearchPublishers', () =>
            HttpResponse.json({
                data: {
                    searchPublishers: {
                        __typename: 'SearchPublishersResponse',
                        publishers: [{ __typename: 'PublisherSearchHit', _id: 'p1', name: 'Dutch Daily', country_code: 'NLD', subscription_uri: null }],
                        pageInfo: { __typename: 'CursorPageInfo', endCursor: null, hasNextPage: false, pageSize: 20 },
                    },
                },
            }),
        ),
    );
    await render(<WorldPages />);
    await openSheet();
    await type('Netherland');
    await waitFor(() => expect(screen.getByTestId('sources-hit-p1')).toBeTruthy());
    expect(searches).toEqual(['Netherland']);
    expect(screen.queryByTestId('sources-place-0')).toBeNull();
});

it('a town never reaches a log, a testID or the publication name lookup', async () => {
    const town = 'Zzmarkerton';
    rows = [row(town, null, 'NL')];
    const logs = (['debug', 'info', 'warn', 'error', 'captureException', 'captureMessage', 'addBreadcrumb'] as const)
        .filter((m) => typeof (logger as any)[m] === 'function')
        .map((m) => jest.spyOn(logger, m as 'info'));
    const names = jest.spyOn(usePublicationDisplayStore.getState(), 'request');
    const undo = jest.spyOn(toastManager, 'showUndoToast').mockImplementation(() => {});
    await render(<WorldPages />);
    await openSheet();
    await type(town);
    await waitFor(() => expect(screen.getByTestId('sources-place-0')).toBeTruthy());
    expect(testIds()).not.toMatch(/markerton/i);
    await fireEvent.press(screen.getByTestId('sources-place-0-add'));
    await type('');
    expect(testIds()).not.toMatch(/markerton/i);
    await done();
    await waitFor(() => expect(labels()).toContain(town));
    // A write that fails, with the town in the database's own words.
    const write = jest.spyOn(settingService, 'setSetting').mockRejectedValue(new Error(`cannot write ${town}`));
    await act(async () => { void fireEvent.press(screen.getByTestId('remove-2')); });
    await waitFor(() => expect(logs.some((s) => s.mock.calls.length > 0)).toBe(true));
    write.mockRestore();
    expect(undo).not.toHaveBeenCalled();
    const said = logs.flatMap((s) => s.mock.calls).map((args) => args.map((a: any) => `${a?.message ?? ''} ${JSON.stringify(a)}`).join(' '));
    expect(said.join('\n')).not.toMatch(/markerton/i);
    expect(names.mock.calls.flat().join()).not.toMatch(/markerton/i);
    logs.forEach((s) => s.mockRestore());
});
