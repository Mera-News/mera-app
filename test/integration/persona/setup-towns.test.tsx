// Towns in setup: the real questions over the real setup tabs, Explore and the stored rows; the place search
// faked at GraphQL. The lists and the switch are faked.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as expoRouter from 'expo-router';
import React from 'react';

import { useExplorePages } from '@/components/custom/explore/use-explore-pages';
import { createBackRegistry, OnboardingBackContext } from '@/components/custom/onboarding/flow/back';
import { ContinueContext } from '@/components/custom/onboarding/flow/continue';
import { useSetupTabs, type SetupTabs } from '@/components/custom/onboarding/flow/setup-tabs';
import SetupExplore from '@/components/custom/onboarding/parts/SetupExplore';
import PlaceStep from '@/components/custom/onboarding/steps/PlaceStep';
import { getAll as getAllLocations } from '@/lib/database/services/location-service';
import { addBrowsePlace, getBrowsePlaces } from '@/lib/explore/browse-places';
import * as settings from '@/lib/database/services/setting-service';
import { getSuppressedScopeIds } from '@/lib/explore/suppressed-scopes';
import { loadPageOrders, resetPageOrders } from '@/lib/navigation/page-order';
import { useOnboardingCounts } from '@/lib/onboarding-data/progress';
import { toastManager } from '@/lib/toast-manager';
import { deleteFact, getFacts } from '@/lib/database/services/fact-service';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { ensureCountryFact } from '@/lib/subscription/ensure-country-fact';
import { graphql, HttpResponse, initI18nEn, server } from '@/test/helpers';
import { quietLogger, settleWrites } from '@/test/integration/data/services/persona/support';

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
const TOWNS = [row('Amsterdam', 'North Holland', 'NL'), row('Paris', 'Île-de-France', 'FR'), row('Paris', 'Texas', 'US'), row('Zzmarkerton', 'North Holland', 'NL'), row('Qqville', 'North Holland', 'NL'), row('Wwburg', 'Bavaria', 'DE'), row('Luxembourg', null, 'LU'), row('Como', 'Lombardy', 'IT'), ...[1, 2, 3, 4, 5, 6, 7].map((n) => row(`Vvtown${n}`, null, 'NL'))];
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

function Host({ kind }: { kind: 'live' | 'alsoRead' }) {
    const counts = useOnboardingCounts();
    const setup = useSetupTabs(counts?.country ?? null);
    const pages = useExplorePages().pages;
    React.useLayoutEffect(() => {
        tabs = setup;
        explore = pages.map((p) => p.id);
    });
    if (!counts) return null;
    return (
        <>
            <PlaceStep key={kind} kind={kind} tabs={setup} counts={counts} onDone={() => {}} newsSettled />
            <SetupExplore tabs={setup} page={false} bottomClearance={0} onSettled={() => {}} />
        </>
    );
}
const ui = (kind: 'live' | 'alsoRead') => (
    <ContinueContext.Provider value={continueRegistry}>
        <OnboardingBackContext.Provider value={registry}>
            <Host kind={kind} />
        </OnboardingBackContext.Provider>
    </ContinueContext.Provider>
);

const ids = () => tabs.pages.map((p) => p.id);
const expectIds = (want: string[]) => waitFor(() => expect(ids()).toEqual(want));
const wait = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
const mount = async (kind: 'live' | 'alsoRead' = 'live') => {
    const view = await render(ui(kind));
    await waitFor(() => expect(screen.queryByTestId('setup-explore')).toBeTruthy());
    await waitFor(() => expect(tabs.loaded).toBe(true));
    await wait(20);
    return view;
};
const PREFIX = { live: 'onboarding-country', alsoRead: 'onboarding-also' } as const;
const type = async (kind: 'live' | 'alsoRead', text: string) => {
    const prefix = PREFIX[kind];
    const statement = screen.queryByTestId('onboarding-country-statement');
    if (statement) await fireEvent.press(statement);
    await fireEvent(screen.getByTestId(`${prefix}-question`), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 100 } } });
    await fireEvent(screen.getByTestId(`${prefix}-field-input`), 'focus');
    await fireEvent.changeText(screen.getByTestId(`${prefix}-field-input`), text);
};
/** Types a town and taps its row. */
const pickTown = async (kind: 'live' | 'alsoRead', town: string) => {
    await type(kind, town);
    await waitFor(() => expect(screen.getByTestId(`${PREFIX[kind]}-town-0`)).toBeTruthy());
    await act(async () => { void fireEvent.press(screen.getByTestId(`${PREFIX[kind]}-town-0`)); });
    await settleWrites();
};
const pickCountry = async (text: string, code: string) => {
    await type('live', text);
    await act(async () => { void fireEvent.press(screen.getByTestId(`onboarding-country-${code}`)); });
    await settleWrites();
};
const remove = async (id: string) => {
    await act(async () => { void tabs.remove(id as never); });
    await settleWrites();
};
const statement = (name: string) => screen.queryByLabelText(new RegExp(`^I live in (the )?${name}$`));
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
const homeCountries = async () => (await getAllLocations()).map((l) => l.countryCode);

it('a town picked at home: town and country tabs, the town open and in the blank, also after a restart', async () => {
    const view = await mount();
    expect(searches).toEqual([]);
    await pickTown('live', 'Zzmarker');
    await expectIds([Z, 'country:NL', 'world']);
    expect(tabs.activeId).toBe(Z);
    await waitFor(() => expect(statement(MARK)).toBeTruthy());
    expect(mockPlaceLists).toContain(MARK);
    await waitFor(() => expect(explore).toEqual([Z, 'country:NL', 'world']));
    expect(await homeCountries()).toEqual(['NL']);
    searches = [];
    await relaunch(view);
    await expectIds([Z, 'country:NL', 'world']);
    await waitFor(() => expect(statement(MARK)).toBeTruthy());
    await wait(450);
    expect(searches).toEqual([]);
});

it('a country-sized town is the country only, and a failed search leaves the countries', async () => {
    await mount();
    await type('live', 'Luxembourg');
    await waitFor(() => expect(searches).toEqual(['Luxembourg']));
    await wait(20);
    expect(screen.queryByTestId('onboarding-country-town-0')).toBeNull();
    failSearch = true;
    await type('live', 'Neth');
    await waitFor(() => expect(searches).toEqual(['Luxembourg', 'Neth']));
    expect(screen.getByTestId('onboarding-country-NL')).toBeTruthy();
    await pickCountry('Luxem', 'LU');
    await expectIds(['country:LU', 'world']);
});

it('× on the town keeps the country', async () => {
    await mount();
    await pickTown('live', 'Zzmarker');
    await remove(Z);
    await expectIds(['country:NL', 'world']);
    await waitFor(() => expect(statement('Netherlands')).toBeTruthy());
    expect(await getBrowsePlaces()).toEqual([]);
    expect(await homeCountries()).toEqual(['NL']);
});

it('× on the country takes its tab only; × on the town then takes the answer back', async () => {
    await mount();
    await pickTown('live', 'Zzmarker');
    await remove('country:NL');
    await expectIds([Z, 'world']);
    expect(await homeCountries()).toEqual(['NL']);
    await waitFor(() => expect(statement(MARK)).toBeTruthy());
    await remove(Z);
    await expectIds(['world']);
    await waitFor(async () => expect(await homeCountries()).toEqual([]));
    expect(statement(MARK)).toBeNull();
    await pickCountry('Neth', 'NL');
    await expectIds(['country:NL', 'world']);
});

it('a changed answer replaces the old town and country', async () => {
    await mount();
    await pickTown('live', 'Zzmarker');
    await pickTown('live', 'Qqv');
    await expectIds([Q, 'country:NL', 'world']);
    await pickTown('live', 'Wwb');
    await expectIds([W, 'country:DE', 'world']);
    await waitFor(() => expect(statement('Wwburg')).toBeTruthy());
    await pickCountry('Germ', 'DE');
    await expectIds(['country:DE', 'world']);
    expect((await getBrowsePlaces()).map((p) => p.city)).toEqual([]);
});

it('a town of another country in question 2 stays when home changes', async () => {
    const view = await mount();
    await pickTown('live', 'Zzmarker');
    await view.rerender(ui('alsoRead'));
    await pickTown('alsoRead', 'Wwb');
    await expectIds([W, 'country:DE', Z, 'country:NL', 'world']);
    await view.rerender(ui('live'));
    await waitFor(() => expect(statement(MARK)).toBeTruthy());
    await pickTown('live', 'Qqv');
    await expectIds([Q, 'country:NL', W, 'country:DE', 'world']);
});

it('a town of the home country in question 2 is not taken for the home town', async () => {
    const view = await mount();
    await pickTown('live', 'Zzmarker');
    await view.rerender(ui('alsoRead'));
    await pickTown('alsoRead', 'Qqv');
    await view.rerender(ui('live'));
    await waitFor(() => expect(statement(MARK)).toBeTruthy());
    await pickTown('live', 'Wwb');
    await expectIds([W, 'country:DE', Q, 'country:NL', 'world']);
});

describe('switch off: question 1 still takes a town', () => {
    const AMS = 'Lives in Amsterdam, North Holland, Netherlands, EU';
    const sentences = async () => (await getFacts()).map((f) => f.statement);
    const home = () => waitFor(async () => expect(await sentences()).toEqual([AMS]));
    beforeEach(async () => {
        mockOn = false;
        useSubscriptionStore.setState({ serverTier: 'individual', serverPaid: true });
        for (const f of await getFacts()) await deleteFact(f.id);
    });
    afterEach(() => useSubscriptionStore.getState().reset());

    it('Amsterdam: the country tab only, the town in the blank and in the home fact, also after a restart', async () => {
        const view = await mount();
        await pickTown('live', 'Amsterdam');
        await expectIds(['country:NL', 'world']);
        await waitFor(() => expect(statement('Amsterdam')).toBeTruthy());
        await home();
        expect(await homeCountries()).toContain('NL');
        // Kept for the tab it gets once town tabs are on.
        expect(await towns()).toEqual(['Amsterdam']);
        expect(mockPlaceLists).toEqual([]);
        await relaunch(view);
        await expectIds(['country:NL', 'world']);
        await waitFor(() => expect(statement('Amsterdam')).toBeTruthy());
    });

    it('two towns of one name are told apart', async () => {
        await mount();
        await type('live', 'Paris');
        await waitFor(() => expect(screen.getByTestId('onboarding-country-town-1')).toBeTruthy());
        expect(drawn(/Île-de-France, France/)).toBeTruthy();
        expect(drawn(/Texas, United States/)).toBeTruthy();
    });

    it('question 2 stays countries only', async () => {
        await mount('alsoRead');
        await type('alsoRead', 'Amsterdam');
        await wait(450);
        expect(searches).toEqual([]);
        expect(screen.queryByTestId('onboarding-also-town-0')).toBeNull();
    });

    it('a trial started later writes the same home, and nothing before it', async () => {
        useSubscriptionStore.setState({ serverTier: 'none', serverPaid: false });
        await mount();
        await pickTown('live', 'Amsterdam');
        expect(await sentences()).toEqual([]);
        await act(() => ensureCountryFact());
        await home();
    });

    it("a changed answer moves the app's own town sentence, to a country and back", async () => {
        await mount();
        await pickTown('live', 'Amsterdam');
        await home();
        await pickCountry('Germ', 'DE');
        await waitFor(async () => expect(await sentences()).toEqual(['Lives in Germany']));
        await pickTown('live', 'Amsterdam');
        await home();
        await pickCountry('Neth', 'NL');
        await waitFor(async () => expect(await sentences()).toEqual(['Lives in the Netherlands']));
        expect(await towns()).toEqual([]);
    });

    it('× on the country takes the town home back with it', async () => {
        await mount();
        await pickTown('live', 'Amsterdam');
        await home();
        await remove('country:NL');
        await waitFor(async () => expect(await sentences()).toEqual([]));
        expect(await towns()).toEqual([]);
    });

    it('a Return with a slow town search still takes a country', async () => {
        await mount();
        const release = hold('Neth');
        await press('live', 'Neth');
        await expectIds(['country:NL', 'world']);
        await act(async () => release());
    });
});

it('a town is in no log, breadcrumb, error or testID', async () => {
    await mount();
    await pickTown('live', 'Zzmarker');
    await remove('country:NL');
    await remove(Z);
    await pickTown('live', 'Zzmarker');
    expect(JSON.stringify(screen.toJSON()).match(/"testID":"[^"]*"/g)?.join()).not.toMatch(/zzmarker/i);
    expect(JSON.stringify([...logs.captureException.mock.calls, ...logs.addBreadcrumb.mock.calls])).not.toMatch(/zzmarker/i);
});

/** A Dutch town from question 2, then a relaunch back on question 1. */
const q2ThenRelaunch = async (view: Awaited<ReturnType<typeof mount>>) => {
    await view.rerender(ui('alsoRead'));
    await pickTown('alsoRead', 'Qqv');
    return relaunch(view);
};
const towns = async () => (await getBrowsePlaces()).map((p) => p.city).sort();
/** A town row's name is drawn under its label, hidden from screen readers. */
const drawn = (text: string | RegExp) => screen.queryByText(text, { includeHiddenElements: true });
const field = (kind: 'live' | 'alsoRead' = 'live') => screen.getByTestId(`${PREFIX[kind]}-field-input`);
const press = async (kind: 'live' | 'alsoRead', text: string) => {
    await type(kind, text);
    await act(async () => { void fireEvent(field(kind), 'submitEditing'); });
    await act(async () => { void fireEvent(field(kind), 'blur'); });
};

it('after a relaunch, a home answered with a country keeps question 2’s town', async () => {
    const view = await mount();
    await pickCountry('Neth', 'NL');
    await q2ThenRelaunch(view);
    await waitFor(() => expect(statement('Netherlands')).toBeTruthy());
    expect(statement('Qqville')).toBeNull();
    await pickCountry('Germ', 'DE');
    await expectIds(['country:DE', Q, 'country:NL', 'world']);
    expect(await towns()).toEqual(['Qqville']);
});

it('after a relaunch, a home town and a question 2 town of one country are both kept', async () => {
    const view = await mount();
    await pickTown('live', 'Zzmarker');
    await q2ThenRelaunch(view);
    await waitFor(() => expect(statement('Netherlands')).toBeTruthy());
    await pickTown('live', 'Wwb');
    await waitFor(async () => expect(await towns()).toEqual(['Qqville', 'Wwburg', MARK]));
});

it('a town that also answers question 2 stays when home changes, also after a restart', async () => {
    const view = await mount();
    await pickTown('live', 'Zzmarker');
    await view.rerender(ui('alsoRead'));
    await pickTown('alsoRead', 'Zzmarker');
    await view.rerender(ui('live'));
    await waitFor(() => expect(statement(MARK)).toBeTruthy());
    await pickTown('live', 'Wwb');
    expect(await towns()).toEqual(['Wwburg', MARK]);
    await relaunch(view);
    await pickTown('live', 'Qqv');
    expect(await towns()).toContain(MARK);
});

it('after a relaunch with question 2 unanswered, a changed home still replaces the town', async () => {
    const view = await mount();
    await pickTown('live', 'Zzmarker');
    await relaunch(view);
    await waitFor(() => expect(statement(MARK)).toBeTruthy());
    await pickTown('live', 'Wwb');
    await expectIds([W, 'country:DE', 'world']);
});

it('a failed town save leaves the old town and country', async () => {
    await mount();
    await pickTown('live', 'Zzmarker');
    const real = settings.setSetting;
    const spy = jest.spyOn(settings, 'setSetting').mockImplementation((key, value) =>
        value.includes('Wwburg') ? Promise.reject(new Error('not saved')) : real(key, value),
    );
    await pickTown('live', 'Wwb');
    spy.mockRestore();
    // The words stay after a failed save; leaving the field gives them up.
    await fireEvent(field(), 'focus');
    await act(async () => { void fireEvent(field(), 'blur'); });
    await expectIds([Z, 'country:NL', 'world']);
    expect(await homeCountries()).toEqual(['NL']);
    expect(await towns()).toEqual([MARK]);
    await waitFor(() => expect(statement(MARK)).toBeTruthy());
});

it('a country that fails to save takes the new town out again', async () => {
    await mount();
    await pickTown('live', 'Zzmarker');
    mockFailHome = true;
    await pickTown('live', 'Wwb');
    // The words stay after a failed save; leaving the field gives them up.
    await fireEvent(field(), 'focus');
    await act(async () => { void fireEvent(field(), 'blur'); });
    await expectIds([Z, 'country:NL', 'world']);
    expect(await towns()).toEqual([MARK]);
    await waitFor(() => expect(statement(MARK)).toBeTruthy());
});

it('× on the home country, then a home elsewhere: the first is not left hidden', async () => {
    await mount();
    await pickTown('live', 'Zzmarker');
    await remove('country:NL');
    await pickCountry('Germ', 'DE');
    await expectIds(['country:DE', 'world']);
    expect(await getSuppressedScopeIds()).toEqual([]);
});

it('the search waits 300 ms after the last letter', async () => {
    await mount();
    await type('live', 'Zzm');
    await wait(150);
    await fireEvent.changeText(field(), 'Zzma');
    await wait(200);
    expect(searches).toEqual([]);
    await waitFor(() => expect(searches).toEqual(['Zzma']));
});

it('the last rows stay while they fit, never one that does not, and a late answer is dropped', async () => {
    await mount();
    await type('live', 'Zz');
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

it('while a search runs there is no Continue, and "No country found" only after a second', async () => {
    await mount('alsoRead');
    const release = hold('qqzz');
    await type('alsoRead', 'qqzz');
    await act(async () => { void fireEvent(field('alsoRead'), 'blur'); });
    expect(action).toBeNull();
    await fireEvent(field('alsoRead'), 'focus');
    await wait(600);
    expect(screen.queryByText('No country found')).toBeNull();
    await waitFor(() => expect(screen.getByText('No country found')).toBeTruthy(), { timeout: 1500 });
    await act(async () => { void fireEvent(field('alsoRead'), 'blur'); });
    expect(action).toBeNull();
    await act(async () => release());
    await waitFor(() => expect(action).not.toBeNull());
});

it('at most five towns, and their text stops growing where the country rows do', async () => {
    await mount();
    await type('live', 'Vvt');
    await waitFor(() => expect(screen.getByTestId('onboarding-country-town-4')).toBeTruthy());
    expect(screen.queryByTestId('onboarding-country-town-5')).toBeNull();
    expect(drawn('Vvtown1')!.props.maxFontSizeMultiplier).toBe(1.4);
    expect(screen.getByTestId('onboarding-country-town-0-country', { includeHiddenElements: true }).props.maxFontSizeMultiplier).toBe(1.4);
});

it('Return before the towns arrive waits, and a town named in full beats a country that starts that way', async () => {
    await mount();
    await press('live', 'Como');
    expect(ids()).toEqual(['world']);
    await expectIds(['place:IT|lombardy|como', 'country:IT', 'world']);
});

it('Return with no town found takes the country', async () => {
    failSearch = true;
    await mount();
    await press('live', 'Neth');
    await expectIds(['country:NL', 'world']);
});

it('a failed town search online shows the countries and no network message', async () => {
    const toast = jest.spyOn(toastManager, 'showNetworkError').mockImplementation(() => {});
    server.use(graphql.query('PlaceSearch', () => HttpResponse.error()));
    await mount();
    await type('live', 'Neth');
    await waitFor(() => expect(logs.captureException).toHaveBeenCalled(), { timeout: 4000 });
    await wait(50);
    expect(screen.getByTestId('onboarding-country-NL')).toBeTruthy();
    expect(toast).not.toHaveBeenCalled();
    toast.mockRestore();
});
