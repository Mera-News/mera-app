// Town tabs in Explore, through WorldPages: the add field's search, × and Undo, and what must never carry a
// town (a request, a log, a testID). Real: WorldPages, the field and its matches, the place search, the stored
// rows, Apollo and MSW. Faked: the switch, the pager, the lists, the country pages.
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';
import { useFocusEffect } from 'expo-router';
import React from 'react';

import { useExplorePages } from '@/components/custom/explore/use-explore-pages';
import database from '@/lib/database';
import { ensureRegionTabs } from '@/lib/explore/place-pages';
import { peekPendingPage, resetPendingPage } from '@/components/custom/nav/navigate-to-page';
import { addBrowsePlace, explorePlaceId, getBrowsePlaces } from '@/lib/explore/browse-places';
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
let mockPills: { id: string; label: string; icon?: string }[] = [];
jest.mock('@/components/custom/nav/TabPages', () => {
    const R = jest.requireActual('react');
    const { View, Pressable } = jest.requireActual('react-native');
    return {
        __esModule: true,
        default: ({ pages, renderPage, onRemovePage, top, adding }: any) => {
            mockPills = pages;
            return R.createElement(
                View,
                null,
                top,
                adding?.list(0),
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
const openAdd = () => fireEvent.press(screen.getByTestId('explore-add'));
const type = (text: string) => act(async () => void fireEvent.changeText(screen.getByTestId('explore-add-field'), text));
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
    await openAdd();
    expect(screen.queryByText(/Deventer|Hilversum/)).toBeNull();
    await type('Deventer');
    await act(() => new Promise((r) => setTimeout(r, 450)));
    expect(screen.queryByTestId('explore-add-town-0')).toBeNull();
    expect(searches).toEqual([]);
});

it('a town added from search is a tab with its region, also after a restart; × and Undo', async () => {
    const undo = jest.spyOn(toastManager, 'showUndoToast').mockImplementation(() => {});
    const first = await render(<WorldPages />);
    await waitFor(() => expect(labels()).toEqual(['World', 'Netherlands']));
    await openAdd();
    await type('Deven');
    expect((await screen.findByTestId('explore-add-town-0')).props.accessibilityLabel).toBe('Deventer, Overijssel, Netherlands');
    await fireEvent.press(screen.getByTestId('explore-add-town-0'));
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

it('a country-sized town is offered as the country only', async () => {
    rows = [row('Luxembourg', null, 'LU')];
    await render(<WorldPages />);
    await openAdd();
    await type('Luxembourg');
    await waitFor(() => expect(searches).toEqual(['Luxembourg']));
    await waitFor(() => expect(screen.getByTestId('explore-add-LU')).toBeTruthy());
    expect(screen.queryByTestId('explore-add-town-0')).toBeNull();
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
    await openAdd();
    await type('Netherland');
    await waitFor(() => expect(screen.getByText('Search is unavailable right now')).toBeTruthy());
    expect(screen.getByTestId('explore-add-NL')).toBeTruthy();
    expect(searches).toEqual(['Netherland']);
    expect(screen.queryByTestId('explore-add-town-0')).toBeNull();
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
    await openAdd();
    await type(town);
    await waitFor(() => expect(screen.getByTestId('explore-add-town-0')).toBeTruthy());
    expect(testIds()).not.toMatch(/markerton/i);
    await fireEvent.press(screen.getByTestId('explore-add-town-0'));
    await waitFor(() => expect(labels()).toContain(town));
    expect(testIds()).not.toMatch(/markerton/i);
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

it('a failed town search says so, and old towns never show for a new query', async () => {
    await render(<WorldPages />);
    await openAdd();
    await type('Deven');
    await screen.findByTestId('explore-add-town-0');
    failSearch = true;
    await type('Qqqq');
    await waitFor(() => expect(screen.getByText('Search is unavailable right now')).toBeTruthy());
    expect(screen.queryByTestId('explore-add-town-0')).toBeNull();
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

it.each([
    ['its country and region too', ['Brooklyn', 'New York', 'US'], ['country:US', 'place:US|new york|', 'place:US|new york|brooklyn']],
    ['no region that is only a code', ['Leeds', 'ENG', 'GB'], ['country:GB', 'place:GB|eng|leeds']],
    ['no region that is its country', ['Jurong', 'Singapore', 'SG'], ['country:SG', 'place:SG|singapore|jurong']],
] as const)('a town brings %s, and is the one to open', async (_what, [city, region, code], want) => {
    rows = [row(city, region, code)];
    await render(<WorldPages />);
    await openAdd();
    await type(city);
    await fireEvent.press(await screen.findByTestId('explore-add-town-0'));
    expect(usePageOrderStore.getState().stored).toEqual(['world', 'country:NL', ...want]);
    expect(peekPendingPage('world')).toBe(want.at(-1));
    await waitFor(async () => expect((await getBrowsePlaces()).map(explorePlaceId)).toEqual(want.slice(1)));
});

it('two adds in a row are both kept', async () => {
    rows = [row('Deventer', 'Overijssel', 'NL'), row('Almelo', 'Overijssel', 'NL')];
    await render(<WorldPages />);
    for (const i of [0, 1]) {
        await openAdd();
        await type('Overijssel');
        await fireEvent.press(await screen.findByTestId(`explore-add-town-${i}`));
    }
    await waitFor(() => expect(labels()).toEqual(['World', 'Netherlands', 'Overijssel', 'Deventer', 'Almelo']));
});
