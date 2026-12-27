// Town tabs in Explore, through WorldPages: the sheet's search and suggestions, Done, × and Undo, and what
// must never carry a town (a request, a log, a testID). Real: WorldPages, the sheet, the place search, the
// stored rows, Apollo and MSW. Faked: the switch, the pager, the lists, the country pages, gestures' sheet.
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';
import { useFocusEffect } from 'expo-router';
import React from 'react';

import { useExplorePages } from '@/components/custom/explore/use-explore-pages';
import database from '@/lib/database';
import { ensureRegionTabs, findTown } from '@/lib/explore/place-pages';
import { peekPendingPage, resetPendingPage } from '@/components/custom/nav/navigate-to-page';
import { addBrowsePlace, getBrowsePlaces } from '@/lib/explore/browse-places';
import logger from '@/lib/logger';
import { loadPageOrders, resetPageOrders, setWorldPageOrder, usePageOrderStore } from '@/lib/navigation/page-order';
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
        mockPlaceLists[props.place.city || props.place.region] = props;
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
const OVERIJSSEL = { countryCode: 'NL', region: 'Overijssel', city: '', normalized: '' };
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
    resetPendingPage();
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

it('a town added from search is a tab with its region after Done and a restart; × and Undo', async () => {
    const undo = jest.spyOn(toastManager, 'showUndoToast').mockImplementation(() => {});
    const first = await render(<WorldPages />);
    await waitFor(() => expect(labels()).toEqual(['World', 'Netherlands']));
    await openSheet();
    await type('Deven');
    await waitFor(() => expect(screen.getByTestId('sources-place-0')).toBeTruthy());
    expect(screen.getByText(/Overijssel, Netherlands/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('sources-place-0-add'));
    // Added: it stays in its place with the minus, never offered twice.
    await waitFor(() => expect(screen.getByTestId('sources-place-0-remove')).toBeTruthy());
    expect(screen.queryByTestId('sources-place-0-add')).toBeNull();
    await done();
    await waitFor(() => expect(labels()).toEqual(['World', 'Netherlands', 'Overijssel', 'Deventer']));
    expect(mockPills[2]).toMatchObject({ id: 'place:NL|overijssel|', icon: 'place' });
    expect(mockPills[3]).toMatchObject({ id: 'place:NL|overijssel|deventer', icon: 'place' });
    expect(mockPlaceLists.Deventer.place).toEqual(DEVENTER);
    expect(mockPlaceLists.Overijssel.place).toEqual(OVERIJSSEL);
    expect(await getBrowsePlaces()).toEqual([OVERIJSSEL, DEVENTER]);
    // The town opens.
    await waitFor(() => expect(peekPendingPage('world')).toBe('place:NL|overijssel|deventer'));

    // Restart, with the order the reader set.
    usePageOrderStore.setState({ stored: ['place:NL|overijssel|deventer', 'world', 'country:NL', 'place:NL|overijssel|'] });
    await settingService.setSetting('nav_order_world', JSON.stringify(usePageOrderStore.getState().stored));
    await first.unmount();
    resetPageOrders();
    await act(() => loadPageOrders());
    await render(<WorldPages />);
    await waitFor(() => expect(labels()).toEqual(['Deventer', 'World', 'Netherlands', 'Overijssel']));

    await act(async () => { void fireEvent.press(screen.getByTestId('remove-0')); });
    await waitFor(() => expect(labels()).toEqual(['World', 'Netherlands', 'Overijssel']));
    expect(await getBrowsePlaces()).toEqual([OVERIJSSEL]);
    await act(async () => { await undo.mock.calls[0][0].onUndo(); });
    await waitFor(() => expect(labels()).toEqual(['Deventer', 'World', 'Netherlands', 'Overijssel']));
    expect(await getBrowsePlaces()).toEqual([OVERIJSSEL, DEVENTER]);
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
    await waitFor(async () => expect(await getBrowsePlaces()).toEqual([OVERIJSSEL, DEVENTER]));
});

it('a town and a country added from search keep their rows, and the minus takes them off again', async () => {
    rows = [row('Utrecht', 'Utrecht', 'NL'), row('Amersfoort', 'Utrecht', 'NL')];
    await render(<WorldPages />);
    await openSheet();
    await type('Utrecht');
    await waitFor(() => expect(screen.getByTestId('sources-place-1')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('sources-place-0-add'));
    // The rows keep their places under the finger.
    expect(screen.getByTestId('sources-place-0').props.accessibilityLabel).toContain('Utrecht, ');
    expect(screen.getByTestId('sources-place-1').props.accessibilityLabel).toContain('Amersfoort');
    expect(screen.getByTestId('sources-place-0-remove').props.accessibilityLabel).toContain('Utrecht');
    expect(screen.getByTestId('sources-place-1-add')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('sources-place-0-remove'));
    expect(screen.getByTestId('sources-place-0-add')).toBeTruthy();

    rows = [];
    // Already a tab when the sheet opened.
    await type('Netherlands');
    await waitFor(() => expect(screen.getByTestId('sources-country-NLD-remove')).toBeTruthy());
    await type('Belgium');
    await waitFor(() => expect(screen.getByTestId('sources-country-BEL-add')).toBeTruthy());
    await fireEvent.press(screen.getByTestId('sources-country-BEL-add'));
    expect(screen.queryByTestId('sources-country-BEL-add')).toBeNull();
    await fireEvent.press(screen.getByTestId('sources-country-BEL-remove'));
    expect(screen.getByTestId('sources-country-BEL-add')).toBeTruthy();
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

it('a failed place search leaves the countries showing, and Places never asks for a publication', async () => {
    failSearch = true;
    const publishers = jest.fn();
    server.use(
        graphql.query('SearchPublishers', () => {
            publishers();
            return undefined;
        }),
    );
    await render(<WorldPages />);
    await openSheet();
    await type('Netherland');
    await waitFor(() => expect(screen.getByText('Search is unavailable right now')).toBeTruthy());
    expect(screen.getByTestId('sources-country-NLD')).toBeTruthy();
    expect(searches).toEqual(['Netherland']);
    expect(screen.queryByTestId('sources-place-0')).toBeNull();
    expect(publishers).not.toHaveBeenCalled();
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

const tabOf = async (...places: (typeof DEVENTER)[]) => {
    for (const place of places) await addBrowsePlace(place);
    await render(<WorldPages />);
};
/** A search that answers only when released. */
const heldSearch = () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    server.use(
        graphql.query('PlaceSearch', async () => {
            await gate;
            return HttpResponse.json({ data: { placeSearch: rows } });
        }),
    );
    return () => release();
};
const homeFact = (statement: string) =>
    database.write(async () => {
        await database.get<any>('facts').create((f: any) => {
            f.statement = statement;
            f.createdAt = new Date();
            f.updatedAt = new Date();
        });
    });

it('a town taken off with its minus is gone after Done', async () => {
    await tabOf(DEVENTER);
    await waitFor(() => expect(labels()).toContain('Deventer'));
    await openSheet();
    await fireEvent.press(screen.getByTestId('explore-setup-page-place-3-remove'));
    await done();
    await waitFor(async () => expect(await getBrowsePlaces()).toEqual([]));
});

it('Done waits for a tapped town that is still being looked up', async () => {
    await oldPlaceRow('Deventer', 'Overijssel', 'NL');
    const release = heldSearch();
    await render(<WorldPages />);
    await openSheet();
    await fireEvent.press(await screen.findByTestId('explore-setup-suggest-place-0-add'));
    await done();
    expect(screen.getByTestId('explore-setup-sheet')).toBeTruthy();
    await act(async () => release());
    await waitFor(() => expect(screen.queryByTestId('explore-setup-suggest-place-0')).toBeNull());
    await done();
    await waitFor(async () => expect(await getBrowsePlaces()).toEqual([OVERIJSSEL, DEVENTER]));
});

it('switch off: Done in the sheet keeps where the towns were', async () => {
    mockOn = false;
    await addBrowsePlace(DEVENTER);
    const stored = ['place:NL|overijssel|deventer', 'world', 'country:NL'];
    await settingService.setSetting('nav_order_world', JSON.stringify(stored));
    await act(() => loadPageOrders());
    await render(<WorldPages />);
    await openSheet();
    await done();
    expect(usePageOrderStore.getState().stored).toEqual(stored);
});

it('a failed town search says so, and old towns never show for a new query', async () => {
    await render(<WorldPages />);
    await openSheet();
    await type('Deven');
    await screen.findByTestId('sources-place-0');
    failSearch = true;
    await type('Qqqq');
    await waitFor(() => expect(screen.getByText('Search is unavailable right now')).toBeTruthy());
    expect(screen.queryByTestId('sources-place-0')).toBeNull();
    expect(screen.queryByText('No place found')).toBeNull();
});

it('a region named like its town says so on its tab; one twinned across a border reads with its country', async () => {
    const at = (countryCode: string, region: string, city = '') => ({ countryCode, region, city, normalized: city.toLowerCase() });
    await tabOf(at('NL', 'Utrecht'), at('NL', 'Utrecht', 'Utrecht'), at('NL', 'Limburg'), at('BE', 'Limburg'));
    await waitFor(() => expect(labels().sort()).toEqual(['Limburg', 'Limburg', 'Netherlands', 'Utrecht', 'Utrecht region', 'World']));
    expect(mockPills.flatMap((p: any) => p.a11yLabel ?? []).sort()).toEqual(['Limburg, Belgium', 'Limburg, Netherlands']);
});

it('town tabs from before regions get their region once', async () => {
    await addBrowsePlace(DEVENTER);
    await addBrowsePlace({ countryCode: 'GB', region: 'England', city: 'Leeds', normalized: 'leeds' });
    await ensureRegionTabs();
    expect((await getBrowsePlaces()).filter((p) => !p.city)).toEqual([OVERIJSSEL]);
    await render(<WorldPages />);
    await waitFor(() => expect(labels().slice(0, 4)).toEqual(['World', 'Netherlands', 'Overijssel', 'Deventer']));
    // Taken off, it stays off.
    jest.spyOn(toastManager, 'showUndoToast').mockImplementation(() => {});
    await act(async () => { void fireEvent.press(screen.getByTestId('remove-2')); });
    await waitFor(() => expect(labels()).not.toContain('Overijssel'));
    await ensureRegionTabs();
    expect((await getBrowsePlaces()).filter((p) => !p.city)).toEqual([]);
});

it('England has no news of its own to ask for: no tab, and one kept by an earlier build is gone', async () => {
    const at = (region: string) => ({ countryCode: 'GB', region, city: '', normalized: '' });
    await addBrowsePlace(at('England'));
    await addBrowsePlace(at('ENG1'));
    await addBrowsePlace(at('Scotland'));
    await render(<WorldPages />);
    await waitFor(() => expect(labels()).toContain('Scotland'));
    expect(labels()).not.toEqual(expect.arrayContaining(['England']));
    expect(labels()).not.toEqual(expect.arrayContaining(['ENG1']));
});

it('two towns of one name are told apart by province', async () => {
    const other = { ...DEVENTER, region: 'Gelderland' };
    const undo = jest.spyOn(toastManager, 'showUndoToast').mockImplementation(() => {});
    await tabOf(DEVENTER, other);
    await waitFor(() => expect(labels()).toEqual(['World', 'Netherlands', 'Deventer', 'Deventer']));
    expect(mockPills.map((p: any) => p.a11yLabel)).toEqual([undefined, undefined, 'Deventer, Overijssel', 'Deventer, Gelderland']);
    await act(async () => { void fireEvent.press(screen.getByTestId('remove-2')); });
    await waitFor(() => expect(undo).toHaveBeenCalled());
    expect(undo.mock.calls[0][0].title).toContain('Deventer, Overijssel');
});

it('a town tab whose twin has a name shows the country for its bare code', async () => {
    await tabOf({ ...DEVENTER, region: '15' }, { ...DEVENTER, region: 'Gelderland' });
    await waitFor(() => expect(labels()).toEqual(['World', 'Netherlands', 'Deventer', 'Deventer']));
    expect(mockPills.map((p: any) => p.a11yLabel)).toEqual([undefined, undefined, 'Deventer, Netherlands', 'Deventer, Gelderland']);
});

it('suggests two towns of one name, each with its province in the + label', async () => {
    await oldPlaceRow('Deventer', 'Overijssel', 'NL');
    await oldPlaceRow('Deventer', 'Gelderland', 'NL');
    rows = [row('Deventer', 'Overijssel', 'NL'), row('Deventer', 'Gelderland', 'NL')];
    await render(<WorldPages />);
    await openSheet();
    const add = await screen.findByTestId('explore-setup-suggest-place-1-add');
    expect(screen.getByTestId('explore-setup-suggest-place-0-add').props.accessibilityLabel).toContain('Overijssel');
    expect(add.props.accessibilityLabel).toContain('Gelderland');
    await fireEvent.press(screen.getByTestId('explore-setup-suggest-place-0-add'));
    await waitFor(() => expect(screen.queryByTestId('explore-setup-suggest-place-1')).toBeNull());
    expect(screen.getByTestId('explore-setup-suggest-place-0-add').props.accessibilityLabel).toContain('Gelderland');
});

it('suggests the towns of the home and second-home facts, sending nothing', async () => {
    await homeFact('Lives in Jordaan, Amsterdam, North Holland, Netherlands, EU');
    await homeFact('Has a second home in Deventer, Netherlands');
    await homeFact('Lives in the Netherlands');
    await homeFact('Works in Rotterdam, Netherlands');
    await render(<WorldPages />);
    await openSheet();
    await screen.findByTestId('explore-setup-suggest-place-1');
    expect(screen.getByText('Amsterdam')).toBeTruthy();
    expect(screen.getByText('Deventer')).toBeTruthy();
    expect(screen.queryByTestId('explore-setup-suggest-place-2')).toBeNull();
    expect(screen.queryByText(/Jordaan|Rotterdam/)).toBeNull();
    expect(searches).toEqual([]);
});

it('findTown takes the named town only, in its own country', async () => {
    const seattle = { ...row('Seattle', 'Washington', 'US'), search_keys: ['seattle', 'washington'] };
    rows = [seattle];
    expect(await findTown({ countryCode: 'US', region: null, city: 'Washington' })).toBe('none');
    // A second name of a town, not its province's, still counts.
    rows = [{ ...row('Den Haag', 'South Holland', 'NL'), search_keys: ['den haag', 'the hague'] }];
    expect(await findTown({ countryCode: 'NL', region: null, city: 'The Hague' })).toMatchObject({ city: 'Den Haag' });
    // The town's own name wins over another town's second name.
    rows = [seattle, row('Washington', 'Utah', 'US')];
    expect(await findTown({ countryCode: 'US', region: null, city: 'Washington' })).toMatchObject({ region: 'Utah' });
    rows = [row('Deventer', 'Overijssel', 'BE')];
    expect(await findTown({ countryCode: 'NL', region: null, city: 'Deventer' })).toBe('none');
});

it('the tabs are not loaded before the town list is read', async () => {
    const real = settingService.getSetting;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const read = jest.spyOn(settingService, 'getSetting').mockImplementation(async (key) => {
        if (key === 'explore_browse_places') await gate;
        return real(key);
    });
    const { result } = await renderHook(() => useExplorePages());
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(result.current.loaded).toBe(false);
    await act(async () => release());
    await waitFor(() => expect(result.current.loaded).toBe(true));
    read.mockRestore();
});

it('a failed order write reports no town id', async () => {
    const report = jest.spyOn(logger, 'captureException').mockImplementation(() => '');
    const write = jest.spyOn(settingService, 'setSetting').mockRejectedValue(new Error('cannot write place:NL|overijssel|deventer'));
    await act(async () => setWorldPageOrder(['place:NL|overijssel|deventer']));
    await waitFor(() => expect(report).toHaveBeenCalled());
    expect(String((report.mock.calls[0][0] as Error).message)).not.toMatch(/deventer/i);
    write.mockRestore();
    report.mockRestore();
});
