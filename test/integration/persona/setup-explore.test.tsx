// Setup's two Explore questions (Places, Publications) through the real WorldPages, TabPages, add field, place and
// publication search and stored rows. Faked at the edges: the news lists, the requests (MSW), the feed sync a
// saved country starts, and Reanimated (shared values kept across renders).
import { MaterialIcons } from '@expo/vector-icons';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import React from 'react';
import { BackHandler, Dimensions, Keyboard, Platform, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { initialWindowMetrics } from 'react-native-safe-area-context';

import { consumePendingPage } from '@/components/custom/nav/navigate-to-page';
import type { ExplorePage } from '@/components/custom/explore/use-explore-pages';
import type { PageId } from '@/components/custom/nav/page-registry';
import { removeSetupPlace, saveSetupPlace } from '@/components/custom/onboarding/flow/setup-answers';
import { getAll as getAllLocations, upsertLocation } from '@/lib/database/services/location-service';
import { getPreferenceKind } from '@/lib/database/services/publication-preference-service';
import { setSourcePrefFromUi } from '@/lib/database/services/publication-pref-ui-actions';
import { addBrowseCountry } from '@/lib/explore/browse-countries';
import { explorePlaceId, type ExplorePlace } from '@/lib/explore/browse-places';
import { addPlacePage } from '@/lib/explore/place-pages';
import { getSuppressedScopeIds } from '@/lib/explore/suppressed-scopes';
import { addWorldCountry, removeWorldCountry } from '@/lib/explore/world-pages';
import logger from '@/lib/logger';
import { reportTabBarTop } from '@/lib/navigation/tab-bar';
import { resetPageOrders } from '@/lib/navigation/page-order';
import { beginSetup, endSetup, reportSetupCardHeight, setSetupStep, useSetupStep } from '@/lib/setup/setup-store';
import { useNetworkStore } from '@/lib/stores/network-store';
import { readHomeTown } from '@/lib/subscription/ensure-country-fact';
import { toastManager } from '@/lib/toast-manager';
import { graphql, HttpResponse, initI18nEn, server } from '@/test/helpers';
import { settleWrites } from '@/test/integration/data/services/persona/support';
import { Holes, lit, measureAt, seen } from './setup-holes';

/** A tab's own insets; the window's are `initialWindowMetrics`. */
let mockTabBottom = 0;
jest.mock('react-native-safe-area-context', () => ({
    ...require('react-native-safe-area-context/jest/mock').default,
    useSafeAreaInsets: () => ({ top: 0, bottom: mockTabBottom, left: 0, right: 0 }),
    initialWindowMetrics: { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, bottom: 0, left: 0, right: 0 } },
}));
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
    useFocusEffect: (cb: () => void) => jest.requireActual('react').useEffect(cb, [cb]),
    useIsFocused: () => true,
    useNavigation: () => ({ getParent: () => undefined, isFocused: () => true }),
    useRoute: () => ({ key: 'index' }),
}));
/** What the pages' scroll handler runs on each event. */
let mockOnScroll: ((y: number) => void) | undefined;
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
    return {
        useCollapsibleHeader: (onScroll?: (y: number) => void) => {
            mockOnScroll = onScroll;
            return header;
        },
    };
});
jest.mock('@/lib/haptics', () => ({ hapticLight: jest.fn(), hapticSelection: jest.fn() }));
jest.mock('@/lib/onboarding-data/background', () => ({ kickOnboardingFeedSync: jest.fn(), startOnboardingBackgroundWork: jest.fn() }));
jest.mock('@/components/custom/explore/ScopeArticleList', () => {
    const R = jest.requireActual('react');
    const { View } = jest.requireActual('react-native');
    const TapsOff = () => <View testID="scope-list" tapsOff={R.useContext(jest.requireActual('@/components/custom/nav/page-active').PageTapsOffContext)} />;
    return TapsOff;
});
jest.mock('@/components/custom/explore/PublicationArticleList', () => ({ __esModule: true, default: () => null, CountryLatestList: () => null }));
jest.mock('@/components/custom/explore/PlaceArticleList', () => ({ PlaceArticleList: jest.requireMock('@/components/custom/explore/ScopeArticleList') }));
jest.mock('@/components/custom/explore/PageSortChip', () => () => null);
jest.mock('@/components/custom/toast/IndeterminateBar', () => () => null);

import SetupFocus from '@/components/custom/setup/SetupFocus';
import { useSetupAdded } from '@/components/custom/setup/use-setup-added';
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
const TOWNS = [town('Zzmarkerton', 'Overijssel', 'NL'), town('Wwburg', 'Bavaria', 'DE')];
const publisher = (id: string, name: string) => ({
    __typename: 'NewsPublisher',
    _id: id,
    name,
    country_code: 'NLD',
    country_name: 'Netherlands',
    website_url: null,
    subscription_uri: null,
    // A star is written under every source name, so the list names them.
    publicationSources: [
        { __typename: 'PublicationSource', _id: `s-${id}`, publication_name: name, category: 'news', publication_type: null, categories: [], feed_language_code: 'en', detected_language_code: 'en' },
    ],
    matchingSources: [],
});
const PUBLISHERS = [publisher('a', 'Alpha'), publisher('b', 'Bravo')];
const pageInfo = { __typename: 'PageInfo', endCursor: null, hasNextPage: false, pageSize: 20 };

const hidden = { includeHiddenElements: true } as const;
const chips = () =>
    screen
        .queryAllByTestId(/^page-pill-.*-frame$/, hidden)
        .map((el) => String(el.props.testID).slice('page-pill-'.length, -'-frame'.length))
        .filter((id) => id !== 'held');
const press = (id: string) => act(async () => void fireEvent.press(screen.getByTestId(id, hidden)));
const field = () => screen.queryByTestId('explore-add-field');
const type = (text: string) => act(async () => void fireEvent.changeText(field()!, text));
const submit = () => act(async () => void fireEvent(field()!, 'submitEditing'));
const focus = () => act(async () => void fireEvent(field()!, 'focus'));
const done = () => screen.queryByTestId('explore-add-done');
const tip = () => screen.queryByTestId('setup-bubble');
const body = () => screen.getByTestId('world-pages-body', hidden).props;
/** The news answers a tap itself (it says it is locked), and nothing round it claims the touch: on iOS that would
 *  stop the list scrolling. */
const onlyScrolls = () => {
    expect(screen.getAllByTestId('scope-list', hidden)[0].props.tapsOff).toBe(false);
    expect(Object.keys(body()).filter((k) => k.includes('Responder'))).toEqual([]);
};
const step = (to: Parameters<typeof setSetupStep>[0]) => act(async () => setSetupStep(to));
const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)));
/** Every testID on screen. */
const testIds = () => JSON.stringify(screen.toJSON()).match(/"testID":"[^"]*"/g)?.join() ?? '';

/** As the host draws it over Explore. */
function Focus() {
    const step = useSetupStep();
    const added = useSetupAdded(step);
    return step ? <SetupFocus step={step} added={added} sheet={false} /> : null;
}
const open = async () => {
    const view = await render(
        <GestureHandlerRootView>
            <WorldPages />
            <Focus />
            <Holes />
        </GestureHandlerRootView>,
    );
    await fireEvent(screen.getByTestId('world-pages-pager', hidden), 'layout', { nativeEvent: { layout: { width: 390 } } });
    return view;
};

/** A pick, from the field as it stands or after a tap on the add button. */
async function pickTown(words: string) {
    if (!field()) await press('explore-add');
    await type(words);
    await screen.findByTestId('explore-add-town-0');
    await press('explore-add-town-0');
    await settleWrites();
}
async function pickCountry(words: string, code: string) {
    if (!field()) await press('explore-add');
    await type(words);
    await press(`explore-add-${code}`);
    await settleWrites();
}
/** × on a tab, with the field open. */
async function remove(position: string) {
    if (!field()) await press('explore-add');
    await press(`page-pill-${position}-remove`);
    await settleWrites();
}
const newsRows = async () => (await getAllLocations()).map((r) => r.countryCode).sort();
const homeTown = async () => (await readHomeTown())?.city ?? null;

/** A failing search: the pause while typing, then three retries with random waits, 4.5 s at the longest. */
const SEARCH_FAILS_MS = 6000;
let failSearch = false;
let regions: unknown[] = [];
jest.setTimeout(30_000);
beforeAll(initI18nEn);
beforeEach(() => {
    measureAt(14, 5, 374, 46);
    mockTabBottom = initialWindowMetrics!.insets.bottom = 0;
    failSearch = false;
    regions = [];
    resetPageOrders();
    consumePendingPage('world');
    useNetworkStore.setState({ isConnected: true, serverReachable: true } as never);
    endSetup();
    beginSetup('u1');
    setSetupStep('live');
    reportSetupCardHeight(180);
    server.use(
        graphql.operation(({ operationName, variables }) => {
            const q = String(variables.query ?? '').toLowerCase();
            if (operationName === 'PlaceSearch') {
                return HttpResponse.json({ data: { placeSearch: TOWNS.filter((p) => p.normalized.startsWith(q)) } });
            }
            if (operationName === 'GetNewsPublishers') {
                regions.push(variables);
                return HttpResponse.json({
                    data: { newsPublishers: { __typename: 'NewsPublishersResponse', newsPublishers: PUBLISHERS, publishers: PUBLISHERS, pageInfo, itemCursors: [] } },
                });
            }
            if (operationName === 'SearchPublishers') {
                if (failSearch) return HttpResponse.error();
                return HttpResponse.json({
                    data: { searchPublishers: { __typename: 'PublisherSearchResponse', publishers: PUBLISHERS.filter((p) => p.name.toLowerCase().includes(q)), pageInfo } },
                });
            }
            return undefined;
        }),
    );
});
afterEach(async () => {
    await settleWrites();
    jest.restoreAllMocks();
});
afterAll(endSetup);

it('Places opens on its field with the keyboard down, only that row and the news uncovered, and nothing else live', async () => {
    await open();
    await waitFor(() => expect(field()).toBeTruthy());
    expect(field()!.props).toMatchObject({ autoFocus: false, autoCorrect: false, spellCheck: false });
    expect(done()).toBeNull();
    expect(chips()).toEqual(['world']);
    // One thing is next; the news is open to read, under the header (150) down to the tab bar.
    await waitFor(() => expect(lit()).toEqual({ field: 'next', page: null }));
    expect(seen.holes.field).toMatchObject({ x: 14, y: 5, w: 374, h: 46, r: 23 });
    expect(seen.holes.page).toMatchObject({ x: 0, y: 150, r: 0 });
    // The World chip lies under the cover: off.
    expect(screen.getByTestId('page-strip-chips', hidden).props.pointerEvents).toBe('none');
    // A tap on an article opens nothing.
    onlyScrolls();
    expect(body().accessibilityElementsHidden).toBe(true);
    expect(body().importantForAccessibility).toBe('no-hide-descendants');
    await fireEvent(screen.getByTestId('world-pages-body', hidden), 'touchEnd');
    expect(field()).toBeTruthy();
    // Keyboard up: the check. Words: their rows are next, the news is covered, and an x empties them.
    await focus();
    expect(done()).toBeTruthy();
    await waitFor(() => expect(lit()).toEqual({ field: 'next', check: 'marked', page: null }));
    // Round, with 2 of room.
    expect(seen.holes.check).toMatchObject({ x: 12, y: 3, w: 378, h: 50, r: 25 });
    await type('zzm');
    await screen.findByTestId('explore-add-town-0');
    await waitFor(() => expect(lit()).toEqual({ field: 'marked', check: 'marked', list: 'next' }));
    // Under the cover it answers nothing.
    expect(screen.getAllByTestId('scope-list', hidden)[0].props.tapsOff).toBe(true);
    await press('explore-add-clear');
    expect(field()!.props.value).toBe('');
    await waitFor(() => expect(lit()).toEqual({ field: 'next', check: 'marked', page: null }));
});

it('the first place writes the news country and town, and a second does not change them', async () => {
    await open();
    await waitFor(() => expect(field()).toBeTruthy());
    await pickTown('zzm');
    await waitFor(() => expect(chips()).toEqual(['world', 'country:NL', 'place-3', 'place-4']));
    expect(field()).toBeNull();
    // Each side has its own question: the switch does nothing.
    await press('page-pill-publications');
    expect(screen.getByTestId('explore-add').props.accessibilityLabel).toBe('Add a place');
    // News search is drawn only: it would lead out of the question.
    expect(screen.queryByTestId('page-strip-search')).toBeNull();
    await act(async () => void fireEvent.press(screen.getByTestId('page-strip-search', { includeHiddenElements: true })));
    expect(jest.requireMock('expo-router').router.push).not.toHaveBeenCalledWith('/logged-in/search');
    // The chips and the news, from under the header's first row; the bubble's button is next.
    await waitFor(() => expect(lit()).toEqual({ addTab: 'next', page: null }));
    expect(seen.holes.page.y).toBe(56);
    expect(screen.getByTestId('page-strip-chips', hidden).props.pointerEvents).toBe('box-none');
    await waitFor(async () => expect(await homeTown()).toBe('Zzmarkerton'));
    expect(await newsRows()).toEqual(['NL']);
    expect(screen.getByText('Tap here to add more places')).toBeTruthy();
    expect(screen.getByTestId('explore-add-rest')).toBeTruthy();
    // A tap on the news still opens nothing.
    onlyScrolls();
    await wait(600);
    expect(screen.queryByTestId('explore-add-rest')).toBeNull();

    await press('explore-add');
    expect(tip()).toBeNull();
    expect(field()!.props.autoFocus).toBe(true);
    await type('belgium');
    await submit();
    await settleWrites();
    await waitFor(() => expect(chips()).toContain('country:BE'));
    expect(await newsRows()).toEqual(['NL']);
    expect(await homeTown()).toBe('Zzmarkerton');
    expect(tip()).toBeNull();
});

it('a tooltip comes once per side, and a tap on a tab or Continue takes it away', async () => {
    await open();
    await waitFor(() => expect(field()).toBeTruthy());
    await pickCountry('belg', 'BE');
    await waitFor(() => expect(tip()).toBeTruthy());
    const chipGlow = () => screen.queryByTestId('setup-glow-chip-world-quiet', hidden);
    expect(chipGlow()).toBeNull();
    await press('page-pill-world');
    expect(tip()).toBeNull();
    expect(chipGlow()).toBeTruthy();
    expect(lit()).toEqual({ addTab: 'quiet', page: null });
    // Taken back and added again: not a second time.
    await remove('country:BE');
    await waitFor(() => expect(chips()).toEqual(['world']));
    await pickCountry('belg', 'BE');
    expect(tip()).toBeNull();

    await step('trust');
    await screen.findByText('Alpha');
    await press('explore-add-0');
    await waitFor(() => expect(screen.getByText('Tap here to add more publications')).toBeTruthy());
    await step('follow');
    expect(tip()).toBeNull();
});

it('a scroll of the news takes the tooltip away, a tap on it does not', async () => {
    await open();
    await waitFor(() => expect(field()).toBeTruthy());
    await pickCountry('belg', 'BE');
    await fireEvent(screen.getByTestId('world-pages-body', hidden), 'touchEnd');
    // The list at rest at its top.
    await act(async () => mockOnScroll?.(0));
    await waitFor(() => expect(tip()).toBeTruthy());
    await act(async () => mockOnScroll?.(40));
    expect(tip()).toBeNull();
});

it('a check or Return with nothing to add closes the field, offline too', async () => {
    await open();
    await waitFor(() => expect(field()).toBeTruthy());
    // Places with nothing added goes back to its first look: the field stays, the words go.
    await type('qqqq');
    await submit();
    await waitFor(() => expect(field()!.props.value).toBe(''));

    await step('trust');
    await screen.findByText('Alpha');
    await type('qqqq');
    await submit();
    await waitFor(() => expect(field()).toBeNull());

    failSearch = true;
    await press('explore-add');
    await type('qqqq');
    await press('explore-add-done');
    await waitFor(() => expect(field()).toBeNull(), { timeout: SEARCH_FAILS_MS });
});

it('after a restart there is no field for what was added, and no tooltip', async () => {
    await addBrowseCountry('BE');
    await open();
    await waitFor(() => expect(chips()).toEqual(['world', 'country:BE']));
    expect(field()).toBeNull();
    await waitFor(() => expect(lit()).toEqual({ addTab: 'quiet', page: null }));
    await pickCountry('germ', 'DE');
    expect(tip()).toBeNull();
});

it('× on the only place leaves nothing behind, with no Undo', async () => {
    const undo = jest.spyOn(toastManager, 'showUndoToast');
    await open();
    await waitFor(() => expect(field()).toBeTruthy());
    await pickCountry('belg', 'BE');
    await waitFor(async () => expect(await newsRows()).toEqual(['BE']));
    await remove('country:BE');
    await waitFor(() => expect(chips()).toEqual(['world']));
    await waitFor(async () => expect(await newsRows()).toEqual([]));
    expect(await homeTown()).toBeNull();
    expect(await getSuppressedScopeIds()).toEqual([]);
    expect(undo).not.toHaveBeenCalled();
    // The field stays, and is next again.
    expect(field()).toBeTruthy();
    await waitFor(() => expect(lit()).toMatchObject({ field: 'next', page: null }));
});

it('× on the answered place hands the answer to the next one', async () => {
    await open();
    await waitFor(() => expect(field()).toBeTruthy());
    await pickCountry('belg', 'BE');
    await pickTown('wwb');
    await waitFor(() => expect(chips()).toHaveLength(5));
    await remove('country:BE');
    await waitFor(async () => expect(await newsRows()).toEqual(['DE']));
    expect(await homeTown()).toBe('Wwburg');
});

describe('a returning reader', () => {
    const goThroughAgain = () => {
        endSetup();
        beginSetup('u1', true);
        setSetupStep('live');
    };

    it('any place on file is the answer already: nothing is written over it', async () => {
        // A home an older build wrote, and no news row.
        await upsertLocation({ countryCode: 'DE', role: 'home', provenance: 'user' });
        goThroughAgain();
        await saveSetupPlace('BE', place('Gent', 'Flanders', 'BE'));
        expect(await newsRows()).toEqual(['DE']);
        expect(await readHomeTown()).toBeNull();
        // A first run still takes it.
        endSetup();
        beginSetup('u1');
        await saveSetupPlace('BE');
        expect(await newsRows()).toEqual(['BE', 'DE']);
    });

    it('× is the usual one: the tab goes with an Undo, and the answer and the star stay', async () => {
        const undo = jest.spyOn(toastManager, 'showUndoToast').mockImplementation(() => undefined as never);
        goThroughAgain();
        await open();
        await waitFor(() => expect(field()).toBeTruthy());
        await pickCountry('belg', 'BE');
        await waitFor(async () => expect(await newsRows()).toEqual(['BE']));
        await remove('country:BE');
        await waitFor(() => expect(chips()).toEqual(['world']));
        await waitFor(() => expect(undo).toHaveBeenCalledTimes(1));
        expect(await newsRows()).toEqual(['BE']);
        await act(async () => void (await undo.mock.calls[0][0].onUndo()));
        await waitFor(() => expect(chips()).toEqual(['world', 'country:BE']));

        await step('trust');
        await screen.findByText('Alpha');
        await press('explore-add-1');
        await settleWrites();
        await waitFor(async () => expect(await getPreferenceKind('Bravo')).toBe('boost'));
        await remove('pub:b');
        await waitFor(() => expect(undo).toHaveBeenCalledTimes(2));
        await waitFor(() => expect(chips()).toEqual([]));
        expect(await getPreferenceKind('Bravo')).toBe('boost');
        await act(async () => void (await undo.mock.calls[1][0].onUndo()));
        await waitFor(() => expect(chips()).toEqual(['pub:b']));
    });

    it.each([
        ['a second run', 'mute', true],
        ['a first run', 'boost', false],
    ] as const)('on %s a Not preferred publication picked by name ends as %s', async (_run, kind, again) => {
        jest.spyOn(toastManager, 'showUndoToast').mockImplementation(() => undefined as never);
        await setSourcePrefFromUi({ kind: 'publisher', names: ['Bravo'] }, 'muted');
        endSetup();
        beginSetup('u1', again);
        await step('trust');
        await open();
        await screen.findByText('Alpha');
        await type('bravo');
        await screen.findByText('Bravo');
        await press('explore-add-0');
        await settleWrites();
        await waitFor(() => expect(chips()).toEqual(['pub:b']));
        expect(await getPreferenceKind('Bravo')).toBe(kind);
        if (!again) return;
        // × takes the tab alone.
        await remove('pub:b');
        await waitFor(() => expect(chips()).toEqual([]));
        expect(await getPreferenceKind('Bravo')).toBe('mute');
    });
});

const place = (city: string, region: string, countryCode: string) =>
    ({ city, region, countryCode, normalized: city.toLowerCase(), displayName: city }) as unknown as ExplorePlace;
const countryPage = (code: string) => ({ kind: 'country', id: `country:${code}` }) as unknown as ExplorePage;
const placePage = (p: ExplorePlace) => ({ kind: 'place', id: explorePlaceId(p), place: p }) as unknown as ExplorePage;

describe('the answer behind a place', () => {
    it('a country hidden by its × is not left hidden', async () => {
        await addWorldCountry('BE');
        await saveSetupPlace('BE');
        await removeWorldCountry('BE');
        await removeSetupPlace('country:BE' as PageId, []);
        expect(await newsRows()).toEqual([]);
        expect(await getSuppressedScopeIds()).toEqual([]);
    });

    it('nor when the country tab went first and the town second', async () => {
        const berlin = place('Berlin', 'Berlin', 'DE');
        await addWorldCountry('DE');
        await addPlacePage(berlin);
        await saveSetupPlace('DE', berlin);
        await removeWorldCountry('DE');
        await removeSetupPlace('country:DE' as PageId, [placePage(berlin)]);
        await removeSetupPlace(explorePlaceId(berlin) as PageId, []);
        expect(await newsRows()).toEqual([]);
        expect(await getSuppressedScopeIds()).toEqual([]);
    });

    it('the next country keeps its town, though the country tab comes first', async () => {
        const berlin = place('Berlin', 'Berlin', 'DE');
        await saveSetupPlace('BE');
        await removeSetupPlace('country:BE' as PageId, [countryPage('DE'), placePage(berlin)]);
        expect(await newsRows()).toEqual(['DE']);
        expect(await homeTown()).toBe('Berlin');
    });

    it('a region alone is no home town', async () => {
        await saveSetupPlace('BE');
        await removeSetupPlace('country:BE' as PageId, [placePage(place('', 'Bavaria', 'DE'))]);
        expect(await newsRows()).toEqual(['DE']);
        expect(await readHomeTown()).toBeNull();
    });
});

it('Publications opens with its list and no keyboard; a pick stars, and × takes the star too', async () => {
    await step('trust');
    await open();
    await screen.findByText('Alpha');
    expect(field()!.props.autoFocus).toBe(false);
    expect(done()).toBeNull();
    // No country yet: the phone's region.
    expect(JSON.stringify(regions)).toContain('US');
    // The list is next, the field also works, and the page behind is covered.
    await waitFor(() => expect(lit()).toEqual({ field: 'marked', list: 'next' }));
    expect(seen.holes.list.r).toBe(12);

    await press('explore-add-1');
    await settleWrites();
    await waitFor(() => expect(chips()).toEqual(['pub:b']));
    await waitFor(async () => expect(await getPreferenceKind('Bravo')).toBe('boost'));
    expect(field()).toBeNull();
    await waitFor(() => expect(lit()).toEqual({ addTab: 'next', page: null }));

    // With the field open again the chips stay open, for their ×.
    await press('explore-add');
    await waitFor(() => expect(lit()).toEqual({ field: 'marked', check: 'marked', list: 'next', page: null }));
    expect(seen.holes.page).toMatchObject({ y: 56, h: 150 - 56 });
    await remove('pub:b');
    await waitFor(() => expect(chips()).toEqual([]));
    await waitFor(async () => expect(await getPreferenceKind('Bravo')).toBe('none'));
});

it('the check with nothing added: Places keeps its field, Publications closes to "No publication selected"', async () => {
    let back: (() => boolean | null | undefined) | undefined;
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
        back = handler as () => boolean;
        return { remove: () => {} };
    });
    const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
    await open();
    await waitFor(() => expect(field()).toBeTruthy());
    await focus();
    await press('explore-add-done');
    expect(dismiss).toHaveBeenCalled();
    expect(field()).toBeTruthy();
    // Nothing here to close: Back goes to setup.
    expect(back!()).toBe(false);
    expect(field()).toBeTruthy();

    await step('trust');
    await screen.findByText('Alpha');
    await focus();
    await submit();
    expect(field()).toBeNull();
    expect(await getPreferenceKind('Alpha')).toBe('none');
    expect(screen.getByText('No publication selected', hidden)).toBeTruthy();
    expect(screen.getByTestId('explore-empty-mark', hidden)).toBeTruthy();
    expect(screen.queryByTestId('explore-find-publication')).toBeNull();
    // The button that adds one is next, and the words are open to read.
    await waitFor(() => expect(lit()).toEqual({ addTab: 'next', page: null }));
});

it("Android: the keyboard going away never takes the field while nothing is added", async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const hides = new Set<() => void>();
    jest.spyOn(Keyboard, 'addListener').mockImplementation((event, handler) => {
        if (event === 'keyboardDidHide') hides.add(handler as () => void);
        return { remove: () => hides.delete(handler as () => void) } as never;
    });
    jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
    const hide = () => act(async () => hides.forEach((h) => h()));
    await step('trust');
    await open();
    await screen.findByText('Alpha');
    await hide();
    expect(field()).toBeTruthy();
    // With something added it closes the field, as outside setup.
    await press('explore-add-0');
    await settleWrites();
    await press('explore-add');
    await hide();
    expect(field()).toBeNull();
});

it('a failed search offers Try again, and what was typed is never logged or an id', async () => {
    const logs = (['warn', 'error', 'info', 'debug', 'captureException', 'addBreadcrumb'] as const)
        .filter((m) => typeof (logger as unknown as Record<string, unknown>)[m] === 'function')
        .map((m) => jest.spyOn(logger, m as 'warn').mockImplementation(() => undefined));
    await step('trust');
    await open();
    await screen.findByText('Alpha');
    failSearch = true;
    await type('Qqmarker');
    await screen.findByText('Search is unavailable right now', undefined, { timeout: SEARCH_FAILS_MS });
    failSearch = false;
    await press('explore-add-retry');
    await screen.findByText("We don't have this publisher yet", undefined, { timeout: 5000 });
    expect(JSON.stringify(logs.flatMap((l) => l.mock.calls))).not.toContain('Qqmarker');
    expect(testIds()).not.toContain('Qqmarker');
});

const styleOf = (id: string) => StyleSheet.flatten(screen.getByTestId(id, hidden).props.style);
const ADD = String.fromCodePoint(MaterialIcons.glyphMap.add as number);

describe('as drawn', () => {
    it('the list shows eight rows, each with a + and a line, and nothing of the empty page is behind it', async () => {
        const ten = Array.from({ length: 10 }, (_, i) => publisher(`p${i}`, `Paper ${i}`));
        server.use(
            graphql.query('GetNewsPublishers', () =>
                HttpResponse.json({ data: { newsPublishers: { __typename: 'NewsPublishersResponse', newsPublishers: ten, publishers: ten, pageInfo, itemCursors: [] } } }),
            ),
        );
        await step('trust');
        await open();
        await screen.findByText('Paper 0');
        expect(screen.queryByText('No publication selected', hidden)).toBeNull();
        expect(screen.queryByTestId('explore-empty-mark', hidden)).toBeNull();
        expect(styleOf('explore-add-list-scroll').maxHeight).toBe(8 * 46);
        expect(within(screen.getByTestId('explore-add-list')).getAllByText(ADD, hidden)).toHaveLength(10);
        expect(styleOf('explore-add-0')).toMatchObject({ minHeight: 46, marginHorizontal: 12, borderBottomWidth: StyleSheet.hairlineWidth });
    });

    it('the list takes the height down to the card, and never goes under it', async () => {
        const ten = Array.from({ length: 10 }, (_, i) => publisher(`p${i}`, `Paper ${i}`));
        server.use(
            graphql.query('GetNewsPublishers', () =>
                HttpResponse.json({ data: { newsPublishers: { __typename: 'NewsPublishersResponse', newsPublishers: ten, publishers: ten, pageInfo, itemCursors: [] } } }),
            ),
        );
        const before = Dimensions.get('window');
        const tall = (height: number) => act(() => Dimensions.set({ window: { ...before, width: 402, height } }));
        const rows = () => styleOf('explore-add-list-scroll').maxHeight as number;
        try {
            mockTabBottom = 83;
            await tall(874);
            reportTabBarTop(83, 874);
            reportSetupCardHeight(200);
            await step('trust');
            await open();
            await screen.findByText('Paper 0');
            expect(rows()).toBe(8 * 46);
            const matches = () => StyleSheet.flatten(screen.getByTestId('explore-add-matches', hidden).props.style);
            expect(matches().marginTop).toBe(5);
            // Small phones: fewer whole rows, and the last one ends above the card. Android's clearance is
            // 0 while its window still holds the bar.
            for (const os of ['ios', 'android'] as const) {
                const replaced = jest.replaceProperty(Platform, 'OS', os);
                await tall(668);
                await tall(667);
                expect(rows()).toBeGreaterThan(0);
                expect(rows() % 46).toBe(0);
                expect((matches().top as number) + 5 + rows()).toBeLessThanOrEqual(667 - 83 - 12 - 200);
                replaced.restore();
            }
        } finally {
            await tall(before.height);
        }
    });

    it('a town row has a + too', async () => {
        await open();
        await waitFor(() => expect(field()).toBeTruthy());
        await type('zzm');
        await screen.findByTestId('explore-add-town-0');
        expect(within(screen.getByTestId('explore-add-list')).getAllByText(ADD, hidden)).toHaveLength(1);
    });

    it('the field is in 16 regular, and the chips sit 5 under it', async () => {
        await open();
        await waitFor(() => expect(field()).toBeTruthy());
        expect(StyleSheet.flatten(field()!.props.style)).toMatchObject({ fontSize: 16, fontWeight: '400', lineHeight: 23 });
        expect(StyleSheet.flatten(screen.getByTestId('page-strip-scroll', hidden).parent!.props.style)).toMatchObject({ marginTop: 5, marginBottom: -5 });
    });

    it('while the tooltip shows, the chip row keeps its width free at the end', async () => {
        await open();
        await waitFor(() => expect(field()).toBeTruthy());
        await pickCountry('belg', 'BE');
        await waitFor(() => expect(styleOf('page-strip-pills').paddingEnd).toBe(14 + 162 + 14));
        await press('page-pill-world');
        expect(styleOf('page-strip-pills').paddingEnd).toBeUndefined();
    });

    it('with the field open a chip has its × inside, after the name', async () => {
        await open();
        await waitFor(() => expect(field()).toBeTruthy());
        await pickCountry('belg', 'BE');
        await press('explore-add');
        expect(styleOf('page-pill-country:BE-remove')).toMatchObject({ width: 36, end: 0, top: 0, bottom: 0 });
        expect(within(screen.getByTestId('page-pill-country:BE-chip', hidden)).getByText(String.fromCodePoint(MaterialIcons.glyphMap.close as number), hidden)).toBeTruthy();
    });

    it('the news is uncovered down to the tab bar, never under it', async () => {
        mockTabBottom = 83;
        initialWindowMetrics!.insets.bottom = 34;
        const { width, height } = Dimensions.get('window');
        reportTabBarTop(83, height);
        await open();
        await waitFor(() => expect(seen.holes.page).toEqual({ x: 0, y: 150, w: width, h: height - 83 - 150, r: 0, level: null }));
    });
});

it('offline, then online: the names still come', async () => {
    useNetworkStore.setState({ isConnected: false } as never);
    let offline = true;
    server.use(graphql.query('GetNewsPublishers', () => (offline ? HttpResponse.error() : undefined)));
    await step('trust');
    await open();
    await screen.findByTestId('explore-add-retry', undefined, { timeout: 5000 });
    offline = false;
    await act(async () => useNetworkStore.setState({ isConnected: true } as never));
    await screen.findByText('Alpha', undefined, { timeout: 5000 });
});

it('a late answer to older words is ignored', async () => {
    let release = () => {};
    const gate = new Promise<void>((r) => (release = r));
    let asked = false;
    server.use(
        graphql.query('SearchPublishers', async ({ variables }) => {
            if (variables.query !== 'qq') return undefined;
            asked = true;
            await gate;
            return undefined;
        }),
    );
    await step('trust');
    await open();
    await screen.findByText('Alpha');
    await type('qq');
    await waitFor(() => expect(asked).toBe(true));
    await type('qqz');
    await screen.findByText("We don't have this publisher yet", undefined, { timeout: 5000 });
    await act(async () => release());
    await wait(100);
    expect(screen.getByText("We don't have this publisher yet")).toBeTruthy();
});

it('with setup off the same picks write tabs only', async () => {
    endSetup();
    await open();
    await press('explore-add');
    await pickTown('zzm');
    await waitFor(() => expect(chips()).toContain('place-4'));
    await press('page-pill-publications');
    await press('explore-add');
    await screen.findByText('Alpha');
    await press('explore-add-0');
    await settleWrites();
    await waitFor(() => expect(chips()).toEqual(['pub:a']));
    expect(await newsRows()).toEqual([]);
    expect(await homeTown()).toBeNull();
    expect(await getPreferenceKind('Alpha')).toBe('none');
    expect(tip()).toBeNull();
});
