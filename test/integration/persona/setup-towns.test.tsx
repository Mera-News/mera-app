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
import { loadPageOrders, resetPageOrders } from '@/lib/navigation/page-order';
import { useOnboardingCounts } from '@/lib/onboarding-data/progress';
import { toastManager } from '@/lib/toast-manager';
import { graphql, HttpResponse, initI18nEn, server } from '@/test/helpers';
import { quietLogger, settleWrites } from '@/test/integration/data/services/persona/support';

jest.mock('@/lib/onboarding-data/background', () => ({ kickOnboardingFeedSync: jest.fn(), startOnboardingBackgroundWork: jest.fn() }));
let mockOn = true;
jest.mock('@/lib/config/feature-gates', () => {
    const real = jest.requireActual('@/lib/config/feature-gates');
    return Object.defineProperty({ ...real }, 'PLACE_TABS_ENABLED', { get: () => mockOn, enumerable: true });
});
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
const TOWNS = [row('Zzmarkerton', 'North Holland', 'NL'), row('Qqville', 'North Holland', 'NL'), row('Wwburg', 'Bavaria', 'DE'), row('Luxembourg', null, 'LU')];
const MARK = 'Zzmarkerton';

const useFocusEffect = expoRouter.useFocusEffect as unknown as jest.Mock;
let searches: string[] = [];
let failSearch = false;
let logs: ReturnType<typeof quietLogger>;
beforeAll(initI18nEn);
beforeEach(() => {
    mockOn = true;
    failSearch = false;
    searches = [];
    mockPlaceLists.length = 0;
    useFocusEffect.mockImplementation((cb: () => void | (() => void)) => React.useEffect(cb, [cb]));
    logs = quietLogger();
    jest.spyOn(toastManager, 'showInfo').mockImplementation(() => {});
    server.use(
        graphql.query('PlaceSearch', ({ variables }) => {
            searches.push(variables.query);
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
const continueRegistry = { set: () => {} };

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
const statement = (name: string) => screen.queryByLabelText(`I live in ${name}`);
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
    await waitFor(() => expect(statement('the Netherlands') ?? statement('Netherlands')).toBeTruthy());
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

it('switch off: stored towns show nowhere and no place request goes out', async () => {
    mockOn = false;
    await addBrowsePlace({ countryCode: 'NL', region: 'North Holland', city: MARK, normalized: 'zzmarkerton' });
    await mount();
    await type('live', 'Zzmarker');
    await wait(450);
    expect(screen.queryByTestId('onboarding-country-town-0')).toBeNull();
    await pickCountry('Neth', 'NL');
    await expectIds(['country:NL', 'world']);
    expect(JSON.stringify(screen.toJSON())).not.toContain(MARK);
    expect(searches).toEqual([]);
    expect(mockPlaceLists).toEqual([]);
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
