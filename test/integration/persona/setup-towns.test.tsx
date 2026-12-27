// Towns in setup: the real first question over the real setup tabs, Explore and the stored rows; the place search
// faked at GraphQL. The lists and the switch are faked.
import { act, fireEvent, render as bareRender, screen, waitFor } from '@testing-library/react-native';
import * as expoRouter from 'expo-router';
import React from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { useExplorePages } from '@/components/custom/explore/use-explore-pages';
import { createBackRegistry, OnboardingBackContext } from '@/components/custom/onboarding/flow/back';
import { ContinueContext } from '@/components/custom/onboarding/flow/continue';
import { useSetupTabs, type SetupTabs } from '@/components/custom/onboarding/flow/setup-tabs';
import SetupExplore from '@/components/custom/onboarding/parts/SetupExplore';
import PlaceStep from '@/components/custom/onboarding/steps/PlaceStep';
import { getAll as getAllLocations } from '@/lib/database/services/location-service';
import { addBrowseCountry } from '@/lib/explore/browse-countries';
import { addBrowsePlace, getBrowsePlaces } from '@/lib/explore/browse-places';
import * as settings from '@/lib/database/services/setting-service';
import { getSuppressedScopeIds } from '@/lib/explore/suppressed-scopes';
import { loadPageOrders, resetPageOrders, usePageOrderStore } from '@/lib/navigation/page-order';
import { useOnboardingCounts } from '@/lib/onboarding-data/progress';
import { toastManager } from '@/lib/toast-manager';
import { deleteFact, getFacts } from '@/lib/database/services/fact-service';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { ensureCountryFact, readHomeTown } from '@/lib/subscription/ensure-country-fact';
import { graphql, HttpResponse, initI18nEn, server } from '@/test/helpers';
import { quietLogger, settleWrites } from '@/test/integration/data/services/persona/support';

// The strip always holds a gesture detector, which needs a root, as the app gives it.
const render = (el: React.ReactElement) => bareRender(el, { wrapper: GestureHandlerRootView });

jest.mock('@/lib/onboarding-data/background', () => ({ kickOnboardingFeedSync: jest.fn(), startOnboardingBackgroundWork: jest.fn() }));
let mockOn = true;
jest.mock('@/lib/config/feature-gates', () => {
    const real = jest.requireActual('@/lib/config/feature-gates');
    return Object.defineProperty({ ...real }, 'PLACE_TABS_ENABLED', { get: () => mockOn, enumerable: true });
});
let mockFailHome = false;
jest.mock('@/components/custom/onboarding/flow/deps', () => {
    const real = jest.requireActual('@/components/custom/onboarding/flow/deps');
    return {
        ...real,
        saveOnboardingCountry: (code: string) => (mockFailHome ? Promise.reject(new Error('not saved')) : real.saveOnboardingCountry(code)),
    };
});
jest.mock('@/lib/chat-tools/tool-handlers', () => ({ ...jest.requireActual('@/lib/chat-tools/tool-handlers'), triggerTopicGeneration: jest.fn() }));
jest.mock('@/components/custom/explore/ScopeArticleList', () => () => null);
jest.mock('@/components/custom/explore/PublicationArticleList', () => () => null);
const mockPlaceLists: string[] = [];
jest.mock('@/components/custom/explore/PlaceArticleList', () => ({
    PlaceArticleList: (props: any) => {
        mockPlaceLists.push(props.place.city);
        return null;
    },
}));
jest.mock('@/components/custom/explore/PageSortChip', () => () => null);
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const { View } = jest.requireActual('react-native');
    return { __esModule: true, default: ({ visible, children }: any) => (visible ? <View>{children}</View> : null) };
});

const row = (city: string, region: string | null, countryCode: string) => ({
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
const TOWNS = [row('Amsterdam', 'North Holland', 'NL'), row('Paris', 'Île-de-France', 'FR'), row('Paris', 'Texas', 'US'), row('Zzmarkerton', 'North Holland', 'NL'), row('Qqville', 'North Holland', 'NL'), row('Wwburg', 'Bavaria', 'DE'), row('Luxembourg', null, 'LU'), row('Como', 'Lombardy', 'IT'), row('Romae', '07', 'IT'), row('Romae', 'Texas', 'US'), row('Twinby', '15', 'IT'), row('Twinby', '17', 'IT'), ...[1, 2, 3, 4, 5, 6, 7].map((n) => row(`Vvtown${n}`, null, 'NL'))];
/** A query's answer is held until its release is called. */
let held: Record<string, Promise<void>> = {};
const hold = (query: string) => {
    let release!: () => void;
    held[query] = new Promise<void>((resolve) => (release = resolve));
    return release;
};
const MARK = 'Zzmarkerton';

const useFocusEffect = expoRouter.useFocusEffect as unknown as jest.Mock;
let searches: string[] = [];
let failSearch = false;
let logs: ReturnType<typeof quietLogger>;
jest.setTimeout(30_000);
beforeAll(initI18nEn);
beforeEach(() => {
    mockOn = true;
    failSearch = false;
    mockFailHome = false;
    held = {};
    action = null;
    searches = [];
    mockPlaceLists.length = 0;
    useFocusEffect.mockImplementation((cb: () => void | (() => void)) => React.useEffect(cb, [cb]));
    logs = quietLogger();
    jest.spyOn(toastManager, 'showInfo').mockImplementation(() => {});
    server.use(
        graphql.query('PlaceSearch', async ({ variables }) => {
            searches.push(variables.query);
            await held[variables.query];
            if (failSearch) return HttpResponse.json({ errors: [{ message: 'boom' }] });
            const q = String(variables.query).toLowerCase();
            return HttpResponse.json({ data: { placeSearch: TOWNS.filter((t) => t.city.toLowerCase().startsWith(q)) } });
        }),
    );
});
afterEach(async () => {
    await settleWrites();
    logs.restore();
    resetPageOrders();
});
afterAll(() => useFocusEffect.mockReset());

let tabs: SetupTabs;
let explore: string[] = [];
const registry = createBackRegistry();
let action: unknown = null;
const continueRegistry = { set: (next: unknown) => { action = next; } };

function Host() {
    const counts = useOnboardingCounts();
    const setup = useSetupTabs(counts?.country);
    const pages = useExplorePages().pages;
    React.useLayoutEffect(() => {
        tabs = setup;
        explore = pages.map((p) => p.id);
    });
    if (!counts) return null;
    return (
        <>
            <PlaceStep tabs={setup} counts={counts} onDone={() => {}} newsSettled />
            <SetupExplore tabs={setup} page={false} bottomClearance={0} onSettled={() => {}} />
        </>
    );
}
const ui = () => (
    <ContinueContext.Provider value={continueRegistry}>
        <OnboardingBackContext.Provider value={registry}>
            <Host />
        </OnboardingBackContext.Provider>
    </ContinueContext.Provider>
);

const ids = () => tabs.pages.map((p) => p.id);
const expectIds = (want: string[]) => waitFor(() => expect(ids()).toEqual(want));
const wait = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const mount = async () => {
    const view = await render(ui());
    await waitFor(() => expect(screen.queryByTestId('setup-explore')).toBeTruthy());
    await waitFor(() => expect(tabs.loaded).toBe(true));
    await wait(20);
    return view;
};
const prefix = 'onboarding-country';
const type = async (text: string) => {
    const statement = screen.queryByTestId('onboarding-country-statement');
    if (statement) await fireEvent.press(statement);
    await fireEvent(screen.getByTestId(`${prefix}-question`), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 100 } } });
    await fireEvent(screen.getByTestId(`${prefix}-field-input`), 'focus');
    await fireEvent.changeText(screen.getByTestId(`${prefix}-field-input`), text);
};
/** Types a town and taps its row. */
const pickTown = async (town: string) => {
    await type(town);
    await waitFor(() => expect(screen.getByTestId(`${prefix}-town-0`)).toBeTruthy());
    await act(async () => { void fireEvent.press(screen.getByTestId(`${prefix}-town-0`)); });
    await settleWrites();
};
const pickCountry = async (text: string, code: string) => {
    await type(text);
    await act(async () => { void fireEvent.press(screen.getByTestId(`onboarding-country-${code}`)); });
    await settleWrites();
};
const remove = async (id: string) => {
    await act(async () => { void tabs.remove(id as never); });
    await settleWrites();
};
const statement = (name: string) => screen.queryByLabelText(new RegExp(`^Where do you want news from\\? (the )?${name}$`));
const relaunch = async (view: { unmount(): unknown }) => {
    await view.unmount();
    await settleWrites();
    resetPageOrders();
    await act(() => loadPageOrders());
    return mount();
};

const Z = 'place:NL|north holland|zzmarkerton';
const Q = 'place:NL|north holland|qqville';
const W = 'place:DE|bavaria|wwburg';
const NH = 'place:NL|north holland|';
const BAV = 'place:DE|bavaria|';
const homeCountries = async () => (await getAllLocations()).map((l) => l.countryCode);

it('the line under the question says what to type, before and after an answer', async () => {
    const hint = 'A city, town or village you live in or care about.';
    await mount();
    expect(screen.getByText(hint)).toBeTruthy();
    await pickTown('Zzmarker');
    await waitFor(() => expect(statement(MARK)).toBeTruthy());
    expect(screen.getByText(hint, { includeHiddenElements: true })).toBeTruthy();
});

it('a town picked: town and country tabs, the town open and in the blank, also after a restart', async () => {
    const view = await mount();
    expect(searches).toEqual([]);
    await pickTown('Zzmarker');
    await expectIds(['world', 'country:NL', NH, Z]);
    expect(tabs.activeId).toBe(Z);
    await waitFor(() => expect(statement(MARK)).toBeTruthy());
    expect(mockPlaceLists).toContain(MARK);
    await waitFor(() => expect(explore).toEqual(['world', 'country:NL', NH, Z]));
    expect(await homeCountries()).toEqual(['NL']);
    searches = [];
    await relaunch(view);
    await expectIds(['world', 'country:NL', NH, Z]);
    // The question is still on screen: its answer is open, not World.
    expect(tabs.activeId).toBe(Z);
    await waitFor(() => expect(statement(MARK)).toBeTruthy());
    await wait(450);
    expect(searches).toEqual([]);
});

it('a country-sized town is the country only, and a failed search leaves the countries', async () => {
    await mount();
    await type('Luxembourg');
    await waitFor(() => expect(searches).toEqual(['Luxembourg']));
    await wait(20);
    expect(screen.queryByTestId('onboarding-country-town-0')).toBeNull();
    failSearch = true;
    await type('Neth');
    await waitFor(() => expect(searches).toEqual(['Luxembourg', 'Neth']));
    expect(screen.getByTestId('onboarding-country-NL')).toBeTruthy();
    await pickCountry('Luxem', 'LU');
    await expectIds(['world', 'country:LU']);
});

it('× on the town keeps the country and region', async () => {
    await mount();
    await pickTown('Zzmarker');
    await remove(Z);
    await expectIds(['world', 'country:NL', NH]);
    await waitFor(() => expect(statement('Netherlands')).toBeTruthy());
    expect(await towns()).toEqual([]);
    expect(await homeCountries()).toEqual(['NL']);
    expect(await readHomeTown()).toBeNull();
});

it('× on the country takes its tab only; × on the town then takes the answer back', async () => {
    await mount();
    await pickTown('Zzmarker');
    await remove('country:NL');
    await expectIds(['world', NH, Z]);
    expect(await homeCountries()).toEqual(['NL']);
    await waitFor(() => expect(statement(MARK)).toBeTruthy());
    await remove(Z);
    await expectIds(['world', NH]);
    await waitFor(async () => expect(await homeCountries()).toEqual([]));
    expect(statement(MARK)).toBeNull();
    await pickCountry('Neth', 'NL');
    await expectIds(['world', 'country:NL']);
});

it('a changed answer replaces the old town and country', async () => {
    await mount();
    await pickTown('Zzmarker');
    await pickTown('Qqv');
    await expectIds(['world', 'country:NL', NH, Q]);
    await pickTown('Wwb');
    await expectIds(['world', 'country:DE', BAV, W]);
    await waitFor(() => expect(statement('Wwburg')).toBeTruthy());
    await pickCountry('Germ', 'DE');
    await expectIds(['world', 'country:DE']);
    expect(await getBrowsePlaces()).toEqual([]);
});

it('a changed answer keeps the place of the old one among other tabs', async () => {
    await addBrowseCountry('FR');
    await mount();
    await pickCountry('Germ', 'DE');
    await expectIds(['world', 'country:FR', 'country:DE']);
    usePageOrderStore.setState({ stored: ['world', 'country:DE', 'country:FR'] });
    await pickTown('Zzmarker');
    await expectIds(['world', 'country:NL', NH, Z, 'country:FR']);
    await pickTown('Qqv');
    await expectIds(['world', 'country:NL', NH, Q, 'country:FR']);
    await pickTown('Wwb');
    await expectIds(['world', 'country:DE', BAV, W, 'country:FR']);
    expect(tabs.activeId).toBe(W);
});

describe('switch off: the town is kept for later, the country gets the tab', () => {
    beforeEach(async () => {
        mockOn = false;
        useSubscriptionStore.setState({ serverTier: 'individual', serverPaid: true });
        for (const f of await getFacts()) await deleteFact(f.id);
    });
    afterEach(() => useSubscriptionStore.getState().reset());

    it('Amsterdam: the country tab only, the town in the blank, also after a restart, and no home', async () => {
        const view = await mount();
        await pickTown('Amsterdam');
        await expectIds(['world', 'country:NL']);
        await waitFor(() => expect(statement('Amsterdam')).toBeTruthy());
        expect(await towns()).toEqual(['Amsterdam']);
        expect(mockPlaceLists).toEqual([]);
        await act(() => ensureCountryFact());
        expect(await getFacts()).toEqual([]);
        await relaunch(view);
        await expectIds(['world', 'country:NL']);
        await waitFor(() => expect(statement('Amsterdam')).toBeTruthy());
    });

    it('two towns of one name are told apart', async () => {
        await mount();
        await type('Paris');
        await waitFor(() => expect(screen.getByTestId('onboarding-country-town-1')).toBeTruthy());
        expect(drawn(/Île-de-France, France/)).toBeTruthy();
        expect(drawn(/Texas, United States/)).toBeTruthy();
    });

    it('a country picked after it forgets the town', async () => {
        await mount();
        await pickTown('Amsterdam');
        await pickCountry('Germ', 'DE');
        await expectIds(['world', 'country:DE']);
        expect(await towns()).toEqual([]);
    });

    it('× on the country takes the kept town with it', async () => {
        await mount();
        await pickTown('Amsterdam');
        await remove('country:NL');
        await expectIds(['world']);
        expect(await towns()).toEqual([]);
    });

    it('a Return with a slow town search still takes a country', async () => {
        await mount();
        const release = hold('Netherlands');
        await press('Netherlands');
        await expectIds(['world', 'country:NL']);
        await act(async () => release());
    });
});

it('a town is in no log, breadcrumb, error or testID', async () => {
    await mount();
    await pickTown('Zzmarker');
    await remove('country:NL');
    await remove(Z);
    await pickTown('Zzmarker');
    expect(JSON.stringify(screen.toJSON()).match(/"testID":"[^"]*"/g)?.join()).not.toMatch(/zzmarker/i);
    expect(JSON.stringify([...logs.captureException.mock.calls, ...logs.addBreadcrumb.mock.calls])).not.toMatch(/zzmarker/i);
});

const towns = async () => (await getBrowsePlaces()).flatMap((p) => p.city || []).sort();
/** A town row's name is drawn under its label, hidden from screen readers. */
const drawn = (text: string | RegExp) => screen.queryByText(text, { includeHiddenElements: true });
const field = () => screen.getByTestId(`${prefix}-field-input`);
const press = async (text: string) => {
    await type(text);
    await act(async () => { void fireEvent(field(), 'submitEditing'); });
    // Picked at once, the field has already given way to the answer.
    if (screen.queryByTestId(`${prefix}-field-input`)) await act(async () => { void fireEvent(field(), 'blur'); });
};

it('after a relaunch, a changed answer still replaces the town', async () => {
    const view = await mount();
    await pickTown('Zzmarker');
    await relaunch(view);
    await waitFor(() => expect(statement(MARK)).toBeTruthy());
    await pickTown('Wwb');
    await expectIds(['world', 'country:DE', BAV, W]);
});

it('a failed town save leaves the old town and country', async () => {
    await mount();
    await pickTown('Zzmarker');
    const real = settings.setSetting;
    const spy = jest.spyOn(settings, 'setSetting').mockImplementation((key, value) =>
        value.includes('Wwburg') ? Promise.reject(new Error('not saved')) : real(key, value),
    );
    await pickTown('Wwb');
    spy.mockRestore();
    // The words stay after a failed save; leaving the field gives them up.
    await fireEvent(field(), 'focus');
    await act(async () => { void fireEvent(field(), 'blur'); });
    await expectIds(['world', 'country:NL', NH, Z]);
    expect(await homeCountries()).toEqual(['NL']);
    expect(await towns()).toEqual([MARK]);
    await waitFor(() => expect(statement(MARK)).toBeTruthy());
});

it('a country that fails to save takes the new town out again', async () => {
    await mount();
    await pickTown('Zzmarker');
    mockFailHome = true;
    await pickTown('Wwb');
    // The words stay after a failed save; leaving the field gives them up.
    await fireEvent(field(), 'focus');
    await act(async () => { void fireEvent(field(), 'blur'); });
    await expectIds(['world', 'country:NL', NH, Z]);
    expect(await towns()).toEqual([MARK]);
    await waitFor(() => expect(statement(MARK)).toBeTruthy());
});

it('× on the home country, then a home elsewhere: the first is not left hidden', async () => {
    await mount();
    await pickTown('Zzmarker');
    await remove('country:NL');
    await pickCountry('Germ', 'DE');
    await expectIds(['world', 'country:DE']);
    expect(await getSuppressedScopeIds()).toEqual([]);
});

it('the search waits 300 ms after the last letter', async () => {
    await mount();
    await type('Zzm');
    await wait(150);
    await fireEvent.changeText(field(), 'Zzma');
    await wait(200);
    expect(searches).toEqual([]);
    await waitFor(() => expect(searches).toEqual(['Zzma']));
});

it('the last rows stay while they fit, never one that does not, and a late answer is dropped', async () => {
    await mount();
    await type('Zz');
    await waitFor(() => expect(drawn(MARK)).toBeTruthy());
    const late = hold('Zzm');
    await fireEvent.changeText(field(), 'Zzm');
    expect(drawn(MARK)).toBeTruthy();
    await waitFor(() => expect(searches).toContain('Zzm'));
    await fireEvent.changeText(field(), 'Wwb');
    expect(drawn(MARK)).toBeNull();
    await waitFor(() => expect(drawn('Wwburg')).toBeTruthy());
    await act(async () => late());
    await wait(100);
    expect(drawn('Wwburg')).toBeTruthy();
    expect(drawn(MARK)).toBeNull();
});

it('while a search runs there is no Continue, and "No place found" only after a second', async () => {
    await mount();
    const release = hold('qqzz');
    await type('qqzz');
    await act(async () => { void fireEvent(field(), 'blur'); });
    expect(action).toBeNull();
    await fireEvent(field(), 'focus');
    await wait(600);
    expect(screen.queryByText('No place found')).toBeNull();
    await act(async () => release());
    await waitFor(() => expect(screen.getByText('No place found')).toBeTruthy());
});

it('Return on a name two towns share keeps the list and picks neither; the province code tells them apart', async () => {
    await mount();
    await type('Romae');
    await waitFor(() => expect(screen.getByTestId('onboarding-country-town-1')).toBeTruthy());
    await act(async () => { void fireEvent(field(), 'submitEditing'); });
    await wait(50);
    expect(ids()).toEqual(['world']);
    expect(screen.getByTestId('onboarding-country-town-1')).toBeTruthy();
    expect(field().props.value).toBe('Romae');
    expect(drawn(/Texas, United States/)).toBeTruthy();
    // A bare code is no province's name, and the other Romae is in another country anyway.
    expect(drawn(/07, Italy/)).toBeNull();
    expect(drawn(/^\S+ Italy$/)).toBeTruthy();
});

it('at most five towns, and their text stops growing where the country rows do', async () => {
    await mount();
    await type('Vvt');
    await waitFor(() => expect(screen.getByTestId('onboarding-country-town-4')).toBeTruthy());
    expect(screen.queryByTestId('onboarding-country-town-5')).toBeNull();
    expect(drawn('Vvtown1')!.props.maxFontSizeMultiplier).toBe(1.4);
    expect(screen.getByTestId('onboarding-country-town-0-country', { includeHiddenElements: true }).props.maxFontSizeMultiplier).toBe(1.4);
});

it('Return before the towns arrive waits, and a town named in full beats a country that starts that way', async () => {
    await mount();
    await press('Como');
    expect(ids()).toEqual(['world']);
    await expectIds(['world', 'country:IT', 'place:IT|lombardy|', 'place:IT|lombardy|como']);
});

it('Return with no town found takes the country', async () => {
    failSearch = true;
    await mount();
    await press('Netherlands');
    await expectIds(['world', 'country:NL']);
});

it('a failed town search online shows the countries and no network message', async () => {
    const toast = jest.spyOn(toastManager, 'showNetworkError').mockImplementation(() => {});
    server.use(graphql.query('PlaceSearch', () => HttpResponse.error()));
    await mount();
    await type('Nether');
    await waitFor(() => expect(logs.captureException).toHaveBeenCalled(), { timeout: 4000 });
    await wait(50);
    expect(screen.getByTestId('onboarding-country-NL')).toBeTruthy();
    expect(toast).not.toHaveBeenCalled();
    toast.mockRestore();
});

it('two towns only a code tells apart show their codes', async () => {
    await mount();
    await type('Twinby');
    await waitFor(() => expect(screen.getByTestId('onboarding-country-town-1')).toBeTruthy());
    expect(drawn(/15, Italy/)).toBeTruthy();
    expect(drawn(/17, Italy/)).toBeTruthy();
});
