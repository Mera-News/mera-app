// A reader with a long history goes through setup again and loses nothing. Every row of every table, every
// setting and the server's persona are compared whole, before and after: a row may be added, none may change
// or go. Real: the door into setup, the host, the card, the Explore pages, the sheets, the reminder screen,
// the background work, the database and its writers. Faked: the router, the requests (MSW), the model, the
// headlines, the news lists, the last page and the topic and place runs.
import React from 'react';
import { I18nManager } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Notifications from 'expo-notifications';
import { router, useSegments } from 'expo-router';
import { create } from 'zustand';

import NotificationSettingsScreen from '@/components/custom/config-mera/NotificationSettingsScreen';
import { isOnboardingDone } from '@/components/custom/onboarding/onboarding-done';
import { flushPendingNotificationHours, PENDING_HOURS_SETTING_KEY } from '@/components/custom/onboarding/pending-notification-hours';
import { beginSetupAgain } from '@/components/custom/setup/begin-setup-again';
import SetupHost, { TAP_LOCK_MS } from '@/components/custom/setup/SetupHost';
import AppSheetHost from '@/components/custom/sheets/AppSheetHost';
import { openAddFactSheet, openFollowSheet, useAppSheet } from '@/components/custom/sheets/sheet-store';
import { WorldPages } from '@/components/custom/world/WorldPages';
import database from '@/lib/database';
import appSchema from '@/lib/database/schema';
import { deleteSetting, getSetting } from '@/lib/database/services/setting-service';
import { upsertLocation } from '@/lib/database/services/location-service';
import { loadPageOrders, resetPageOrders } from '@/lib/navigation/page-order';
import { reportTabBarTop } from '@/lib/navigation/tab-bar';
import { AppScheduler } from '@/lib/scheduler/AppScheduler';
import { endSetup, isSetupOn, useSetupStep, type SetupStep } from '@/lib/setup/setup-store';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { useNetworkStore } from '@/lib/stores/network-store';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { markStartupGatePassed } from '@/lib/stores/pending-notification-route';
import { usePinStore } from '@/lib/stores/pin-store';
import { useUserStore } from '@/lib/stores/user-store';
import { startEntitlementWarmup } from '@/lib/subscription/onboarding-paywall';
import { fetchTrialOffer } from '@/lib/subscription/trial';
import { getMeraAi, hydrateMeraAi, resetMeraAi } from '@/lib/subscription/use-mera-ai';
import { toastManager } from '@/lib/toast-manager';
import { FIXTURE_ACCOUNT, graphql, HttpResponse, initI18nEn, server, signInFixtureAccount } from '@/test/helpers';
import { rawRows, seedFullReader, settingsMap } from '@/test/integration/data/backup/support';
import { settleWrites } from '@/test/integration/data/services/persona/support';
import { billingFor } from '@/test/mock-backend/fixtures/graphql/billing';
import { personaFor } from '@/test/mock-backend/fixtures/graphql/persona';

jest.mock('expo-router', () => ({
    ...jest.requireActual('expo-router/react-navigation'),
    router: { navigate: jest.fn(), replace: jest.fn(), push: jest.fn(), back: jest.fn(), canGoBack: () => false, canDismiss: () => false, dismissAll: jest.fn(), setParams: jest.fn() },
    useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
    useSegments: jest.fn(() => []),
    usePathname: () => '/',
    useLocalSearchParams: () => ({}),
    useGlobalSearchParams: () => ({}),
    useFocusEffect: (cb: () => void) => jest.requireActual('react').useEffect(cb, [cb]),
    useIsFocused: () => true,
    useNavigation: () => ({ getParent: () => undefined, isFocused: () => true }),
    useRoute: () => ({ key: 'index' }),
}));
jest.mock('@/components/custom/onboarding/mark/LoadingMark', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/custom/onboarding/steps/EndingStep', () => {
    const { Pressable } = jest.requireActual('react-native');
    return { __esModule: true, default: ({ onStart }: { onStart: () => void }) => <Pressable testID="fake-ending" onPress={onStart} /> };
});
const mockClean = jest.fn(async (): Promise<unknown> => null);
jest.mock('@/components/custom/onboarding/flow/deps', () => ({
    ...jest.requireActual('@/components/custom/onboarding/flow/deps'),
    warmOnboardingModels: jest.fn(),
    cleanFact: () => mockClean(),
    useOnboardingModelReach: () => 'cloud',
    warmWorldStories: () => undefined,
    suggestFollowIdeas: async () => ({ rows: [{ label: 'Strike at Rotterdam port', search: 'Strike at Rotterdam port' }], complete: true }),
}));
jest.mock('@/lib/onboarding-data/news-fetch', () => ({
    ...jest.requireActual('@/lib/onboarding-data/news-fetch'),
    useHeadlineGroup: () => ({ status: 'ready', articles: [{ _id: 'nl-1', title: 'Havenstaking Rotterdam' }], retry: () => undefined }),
}));
jest.mock('@/components/custom/onboarding/flow/hot-topics', () => ({
    ...jest.requireActual('@/components/custom/onboarding/flow/hot-topics'),
    useTrendingThisYear: () => [],
}));
jest.mock('@/lib/chat-tools/tool-handlers', () => ({
    ...jest.requireActual('@/lib/chat-tools/tool-handlers'),
    triggerTopicGeneration: jest.fn(),
}));
jest.mock('@/lib/database/services/geo-derivation-service', () => ({
    ...jest.requireActual('@/lib/database/services/geo-derivation-service'),
    runGeoDerivationSweep: jest.fn(async () => undefined),
}));
const mockRestart = jest.fn(async (_reason?: unknown) => undefined);
jest.mock('@/lib/app-restart', () => ({ ...jest.requireActual('@/lib/app-restart'), requestRestart: (reason: unknown) => mockRestart(reason) }));
jest.mock('@/components/ui/gluestack-ui-provider', () => ({ GluestackUIProvider: ({ children }: { children?: React.ReactNode }) => children }));
jest.mock('react-native-keyboard-controller', () => require('react-native-keyboard-controller/jest'));
jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/custom/floating-chat/ChatSample', () => ({ __esModule: true, default: () => null, lineMotion: () => ({}) }));
jest.mock('@/components/custom/TranslatableDynamic', () => {
    const { Text } = require('react-native');
    return { __esModule: true, default: ({ text }: { text: string }) => <Text>{text}</Text> };
});
// RN's Modal pulls an untransformed native spec; this one reports the dismissal as iOS does.
jest.mock('react-native/Libraries/Modal/Modal', () => {
    const R = jest.requireActual('react');
    const { View } = jest.requireActual('react-native');
    const MockModal = ({ visible, children, onDismiss }: { visible: boolean; children: React.ReactNode; onDismiss?: () => void }) => {
        const was = R.useRef(visible);
        R.useEffect(() => {
            if (was.current && !visible) onDismiss?.();
            was.current = visible;
        }, [visible, onDismiss]);
        return visible ? <View>{children}</View> : null;
    };
    return { __esModule: true, default: MockModal };
});
jest.mock('react-native-safe-area-context', () => ({
    ...require('react-native-safe-area-context/jest/mock').default,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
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
        useReducedMotion: () => false,
        useComposedEventHandler: () => () => {},
        useSharedValue: (v: unknown) => R.useRef(shared(v)).current,
        makeMutable: shared,
    };
});
jest.mock('@/lib/hooks/use-collapsible-header', () => {
    const header = { scrollHandler: () => {}, headerStyle: {}, onHeaderLayout: () => {}, headerHeight: 150, reveal: () => {}, resetScrollOrigin: () => {}, hidden: { value: 0 } };
    return { useCollapsibleHeader: () => header };
});
jest.mock('@/lib/haptics', () => ({ hapticLight: jest.fn(), hapticSelection: jest.fn() }));
jest.mock('@/components/custom/explore/ScopeArticleList', () => () => null);
jest.mock('@/components/custom/explore/PublicationArticleList', () => ({ __esModule: true, default: () => null, CountryLatestList: () => null }));
jest.mock('@/components/custom/explore/PlaceArticleList', () => ({ PlaceArticleList: () => null }));
jest.mock('@/components/custom/explore/PageSortChip', () => () => null);
jest.mock('@/components/custom/toast/IndeterminateBar', () => () => null);

const USER = FIXTURE_ACCOUNT.userId;
/** The one end of the free days, in every answer. */
const TRIAL_ENDS_AT = '2099-03-01T12:00:00.000Z';

// ---------------------------------------------------------------------------
// The server
// ---------------------------------------------------------------------------

type Persona = Record<string, any>;
let persona: Persona;
let offline = false;

const billing = () => ({
    ...billingFor('individual', Date.now()),
    entitlementExpiresAt: null,
    grantExpiresAt: null,
    hasEverSubscribed: false,
    trialOffer: { __typename: 'TrialOffer', eligible: false, days: 30, endsAt: TRIAL_ENDS_AT },
});

const town = { __typename: 'Place', _id: 'BE-Gent', city: 'Gent', region: 'East Flanders', countryCode: 'BE', displayName: 'Gent', normalized: 'gent', population: 1, search_keys: ['gent'] };
const bravo = {
    __typename: 'NewsPublisher',
    _id: 'b',
    name: 'Bravo',
    country_code: 'NLD',
    country_name: 'Netherlands',
    website_url: null,
    subscription_uri: null,
    publicationSources: [{ __typename: 'PublicationSource', _id: 's-b', publication_name: 'Bravo', category: 'news', publication_type: null, categories: [], feed_language_code: 'en', detected_language_code: 'en' }],
    matchingSources: [],
};
const pageInfo = { __typename: 'PageInfo', endCursor: null, hasNextPage: false, pageSize: 20 };

function serve(): void {
    const writes = (name: string, field: string, patch: (v: any) => Persona) =>
        graphql.mutation(name, ({ variables }) => {
            persona = { ...persona, ...patch(variables) };
            return HttpResponse.json({ data: { [field]: persona } });
        });
    server.use(
        graphql.operation(() => (offline ? HttpResponse.error() : undefined)),
        graphql.query('GetUserPersona', () => HttpResponse.json({ data: { userPersonaByUserId: persona } })),
        writes('UpdateNotificationsEnabled', 'updateNotificationsEnabled', (v) => ({ notificationsEnabled: v.input.enabled })),
        writes('UpdateNotificationWindow', 'updateNotificationWindow', (v) => ({ preferredNotificationWindow: v.input.preferredNotificationWindow })),
        writes('UpdateExpoPushToken', 'updateExpoPushToken', (v) => ({ expoPushToken: v.input.expoPushToken })),
        writes('DeleteExpoPushToken', 'deleteExpoPushToken', () => ({ expoPushToken: null })),
        writes('AdvanceOnboardingStage', 'advanceOnboardingStage', (v) => ({ onboardingStage: v.stage })),
        writes('UpdateProcessingMode', 'updateProcessingMode', (v) => ({ processingMode: v.input.mode })),
        writes('UpdateUserConfig', 'updateUserConfig', (v) => ({ language_codes: v.input.language_codes })),
        graphql.query(/^(GetUserBilling|GetUserBillingLapseState|GetUserReading|GetTrialOffer)$/, () => HttpResponse.json({ data: { userBilling: billing() } })),
        graphql.query('GetPlanPromo', () => HttpResponse.json({ data: { userBilling: { ...billing(), planPromo: null } } })),
        graphql.operation(({ operationName }) => {
            if (operationName === 'PlaceSearch') return HttpResponse.json({ data: { placeSearch: [town] } });
            if (operationName === 'GetNewsPublishers')
                return HttpResponse.json({ data: { newsPublishers: { __typename: 'NewsPublishersResponse', newsPublishers: [bravo], publishers: [bravo], pageInfo, itemCursors: [] } } });
            if (operationName === 'SearchPublishers')
                return HttpResponse.json({ data: { searchPublishers: { __typename: 'PublisherSearchResponse', publishers: [bravo], pageInfo } } });
            return undefined;
        }),
    );
}

// ---------------------------------------------------------------------------
// Before and after
// ---------------------------------------------------------------------------

type Row = Record<string, unknown>;
interface Snap {
    tables: Record<string, Record<string, Row>>;
    settings: Record<string, string>;
    server: Persona;
}

async function snapshot(): Promise<Snap> {
    await settleWrites();
    const tables: Snap['tables'] = {};
    for (const table of Object.keys(appSchema.tables)) {
        if (table === 'settings') continue;
        const rows = await rawRows(table);
        // The persona row is the server's mirror, written anew on every read: its content is what counts.
        tables[table] = Object.fromEntries(
            rows.map(({ $loki, ...raw }, n) => {
                if (table !== 'user_personas') return [String(raw.id), raw];
                const { id: _i, _status, _changed, created_at: _c, updated_at: _u, ...content } = raw;
                return [String(n), content];
            }),
        );
    }
    const { updatedAt: _at, ...server } = persona;
    return { tables, settings: await settingsMap(), server };
}

/** Settings that hold a list a pick may append to. */
const LISTS = ['nav_order_world', 'explore_browse_countries', 'explore_browse_places', 'explore_publications'];
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** The day's reading state stamps itself on every billing read; the rest of the row counts. */
const settled = (key: string, value: string) => (key === 'read_hold' ? value.replace(/,"updatedAt":\d+/, '') : value);

/** Every old entry still there, in its old order. */
function appendedOnly(before: string, after: string): boolean {
    const old = (JSON.parse(before) as unknown[]).map((e) => JSON.stringify(e));
    const kept = (JSON.parse(after) as unknown[]).map((e) => JSON.stringify(e)).filter((e) => old.includes(e));
    return same(kept, old);
}

/** `lost`: anything that changed or went. `added`: what is new, by table and key. */
function diff(before: Snap, after: Snap): { lost: string[]; added: string[] } {
    const lost: string[] = [];
    const added: string[] = [];
    for (const [table, rows] of Object.entries(before.tables)) {
        const now = after.tables[table] ?? {};
        for (const [id, row] of Object.entries(rows)) {
            if (!now[id]) lost.push(`${table} ${id}: row gone`);
            else
                for (const column of Object.keys(row))
                    if (!same(row[column], now[id][column])) lost.push(`${table} ${id}.${column}: ${row[column]} -> ${now[id][column]}`);
        }
        const extra = Object.keys(now).filter((id) => !rows[id]).length;
        if (extra) added.push(`${table}+${extra}`);
    }
    for (const [key, value] of Object.entries(before.settings)) {
        const now = after.settings[key];
        if (now !== undefined && settled(key, now) === settled(key, value)) continue;
        if (now !== undefined && LISTS.includes(key) && appendedOnly(value, now)) added.push(`settings ${key} appended`);
        else lost.push(`settings ${key}: ${value} -> ${now ?? 'gone'}`);
    }
    // The year's stories, fetched for the follow question's rows: a cache.
    for (const key of Object.keys(after.settings)) if (!(key in before.settings) && key !== 'trending_this_year') added.push(`settings ${key}`);
    for (const [field, value] of Object.entries(before.server)) {
        // A device that had no push token may register one.
        if (field === 'expoPushToken' && value === null && after.server[field]) continue;
        if (!same(value, after.server[field])) lost.push(`server ${field}: ${JSON.stringify(value)} -> ${JSON.stringify(after.server[field])}`);
    }
    return { lost, added: added.sort() };
}

// ---------------------------------------------------------------------------
// The app
// ---------------------------------------------------------------------------

const mockRoute = create(() => ({ segments: [] as string[] }));
const go = (href: unknown) => {
    const path = typeof href === 'string' ? href : (href as { pathname: string }).pathname;
    mockRoute.setState({ segments: path.split('/').filter(Boolean) });
};

const at: { step: SetupStep | null } = { step: null };
function StepProbe() {
    at.step = useSetupStep();
    return null;
}

function App() {
    const segments = mockRoute((s) => s.segments);
    return (
        <GestureHandlerRootView>
            {segments[2] === 'world' ? <WorldPages /> : null}
            {segments[3] === 'notifications' ? <NotificationSettingsScreen onBack={() => {}} /> : null}
            <SetupHost />
            <AppSheetHost />
            <StepProbe />
        </GestureHandlerRootView>
    );
}

const hidden = { includeHiddenElements: true } as const;
const WAIT = { timeout: 8000 };
const pause = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const find = (id: string) => screen.findByTestId(id, hidden, WAIT);
/** The last of that name: a sheet draws its own card over the host's. */
const press = async (id: string) => {
    const nodes = await screen.findAllByTestId(id, hidden, WAIT);
    await act(async () => void fireEvent.press(nodes.at(-1)!));
};
const type = async (id: string, text: string) => {
    const node = await find(id);
    await act(async () => void fireEvent.changeText(node, text));
};
const sheetGone = () => waitFor(() => expect(useAppSheet.getState().sheet).toBeNull(), WAIT);

async function arrive(step: SetupStep): Promise<void> {
    await waitFor(() => expect(at.step).toBe(step), WAIT);
    if (step === 'live' || step === 'trust') {
        const pager = await find('world-pages-pager');
        await act(async () => void fireEvent(pager, 'layout', { nativeEvent: { layout: { width: 390 } } }));
    }
    if (step === 'notifications') await find('hour-picker-wheel');
    await pause(TAP_LOCK_MS + 20);
}

async function open(): Promise<void> {
    go('/logged-in/app_container/feed');
    await render(<App />);
    let began = false;
    await act(async () => void (began = await beginSetupAgain()));
    expect(began).toBe(true);
    await arrive('live');
}

const ONWARD: Partial<Record<SetupStep, string>> = { trial: 'setup-trial-continue', ending: 'fake-ending' };

/** Continue from where setup stands, to `until` or out of it. Answers the questions passed, in order. */
async function walk(until?: SetupStep): Promise<SetupStep[]> {
    const passed: SetupStep[] = [];
    while (at.step && at.step !== until) {
        const step: SetupStep = at.step;
        passed.push(step);
        await press(ONWARD[step] ?? 'setup-continue');
        await waitFor(() => expect(at.step).not.toBe(step), WAIT);
        if (at.step) await arrive(at.step);
    }
    if (!until) await over();
    return passed;
}

/** Setup off, and what the finish sends behind it done. */
async function over(): Promise<void> {
    await waitFor(() => expect(isSetupOn()).toBe(false), WAIT);
    await pause(300);
}

/** The app is gone: everything in memory with it. */
async function kill(): Promise<void> {
    await act(async () => endSetup());
    await cleanup();
    useAppSheet.setState({ sheet: null, closing: false });
    await settleWrites();
}

const chips = () =>
    screen
        .queryAllByTestId(/^page-pill-.*-frame$/, hidden)
        .map((el) => String(el.props.testID).slice('page-pill-'.length, -'-frame'.length))
        .filter((id) => id !== 'held');

const openExploreField = async () => {
    if (!screen.queryByTestId('explore-add-field', hidden)) await press('explore-add');
    await find('explore-add-field');
};

/** Picks an hour on the reminder question; the row holds it until the finish. */
async function pickHour(local: number): Promise<number> {
    await press(`hour-picker-wheel-${local}`);
    await press('hour-picker-save');
    await waitFor(async () => expect(await getSetting(PENDING_HOURS_SETTING_KEY)).not.toBeNull(), WAIT);
    const utc = new Date();
    utc.setHours(local, 0, 0, 0);
    return utc.getUTCHours();
}

/** The next launch reads the persona again, so the phone's mirror of it is the server's. */
const nextLaunch = () => act(async () => void (await useUserStore.getState().fetchUserPersona(USER, true)));

/** What a reminder hour the reader picked may change, here and on the server. */
const REMINDER = /^(server|user_personas 0\.)\s?(preferred_?notification_?window|notifications_?enabled)/i;

const addFactThroughSheet = async (words: string, reading: string, skillId: string) => {
    mockClean.mockResolvedValue([{ statement: reading, same: true, skillId }]);
    await act(async () => openAddFactSheet());
    await type('setup-facts-field-input', words);
    await press('setup-facts-field-check');
};

// ---------------------------------------------------------------------------

jest.spyOn(AppScheduler, 'trigger').mockResolvedValue(undefined as never);

jest.setTimeout(60_000);
beforeAll(initI18nEn);

beforeEach(async () => {
    offline = false;
    mockClean.mockReset().mockResolvedValue(null);
    mockRestart.mockClear();
    let permission = 'undetermined';
    jest.mocked(Notifications.getPermissionsAsync).mockImplementation((async () => ({ status: permission })) as never);
    jest.mocked(Notifications.requestPermissionsAsync).mockImplementation((async () => ({ status: (permission = 'granted') })) as never);
    jest.mocked(useSegments).mockImplementation((() => mockRoute((s) => s.segments)) as never);
    jest.mocked(router.navigate).mockImplementation(go);
    jest.mocked(router.replace).mockImplementation(go);
    jest.mocked(router.push).mockImplementation(go);
    useAppSheet.setState({ sheet: null, closing: false });
    useUserStore.setState({ userId: null, userPersona: null, isLoading: false, lastFetchedAt: null });
    useSubscriptionStore.setState({ serverTier: null, lastKnownTier: null, tier: null, serverPaid: null, trialOffer: null, trialEndsAt: null, trialUsedAt: null, aiOff: false });
    useAppLanguageStore.setState({ appLanguage: 'en' });
    useNetworkStore.setState({ isConnected: true, serverReachable: true });
    usePinStore.setState({ locked: false });
    resetPageOrders();
    reportTabBarTop(83, 1334);

    persona = personaFor(Date.now(), {
        userId: USER,
        onboardingStage: 'FINISHED' as never,
        notificationsEnabled: false,
        preferredNotificationWindow: [6, 17],
        // The token this phone registered long ago.
        expoPushToken: 'ExponentPushToken[test-token]',
        language_codes: ['en', 'nl'],
    }) as Persona;
    serve();
    await signInFixtureAccount();
    useUserStore.getState().adoptLocalUserId(USER);
    markStartupGatePassed();
    await seedFullReader(USER);
});

afterEach(async () => {
    await kill();
    // The far end of the free days arms a timer that would keep the run alive.
    resetMeraAi();
});

/** The reads every launch makes, so their mirrors are in place before the first picture. */
async function launched(): Promise<Snap> {
    await act(async () => {
        await useUserStore.getState().fetchUserPersona(USER);
        await startEntitlementWarmup(USER);
        await fetchTrialOffer();
        await hydrateMeraAi();
    });
    await pause(50);
    expect(getMeraAi()).toBe('on');
    return snapshot();
}

const ALL: SetupStep[] = ['live', 'trust', 'follow', 'trial', 'facts', 'feed', 'notifications', 'ending'];

it('the seeded reader has something in every table', async () => {
    const before = await launched();
    const empty = Object.entries(before.tables).filter(([, rows]) => Object.keys(rows).length === 0);
    expect(empty.map(([table]) => table)).toEqual([]);
    expect(Object.keys(before.settings).length).toBeGreaterThan(10);
});

it('catches a row changed or removed by hand in every table, setting and server field', async () => {
    let before = await launched();
    const touched: string[] = [];
    const caught = async (where: string, what = '') => {
        const after = await snapshot();
        const { lost } = diff(before, after);
        if (lost.some((l) => l.startsWith(where) && l.includes(what))) touched.push(where.trim());
        before = after;
    };
    const tables = Object.keys(appSchema.tables).filter((t) => t !== 'settings');
    for (const table of tables) {
        const [row] = await database.get(table as never).query().fetch();
        if (!row) throw new Error(`no row to change in ${table}`);
        const [column] = Object.values(appSchema.tables[table].columns) as { name: string; type: string }[];
        await database.write(async () => {
            await (row as any).update((r: any) => {
                const old = r._getRaw(column.name);
                r._setRaw(column.name, column.type === 'string' ? `${old}!` : column.type === 'number' ? old + 1 : !old);
            });
        });
        await caught(`${table} `, `.${column.name}: `);
        await database.write(async () => (row as any).destroyPermanently());
        await caught(`${table} `, ': row gone');
    }
    const settings = await database.get('settings').query().fetch();
    const row = (key: string) => settings.find((s: any) => s.key === key) as any;
    await database.write(async () => row('startup_tab').update((r: any) => r._setRaw('value', 'feed')));
    await caught('settings startup_tab');
    await database.write(async () => row('onboarding_home_town').destroyPermanently());
    await caught('settings onboarding_home_town');
    await database.write(async () => row('nav_order_world').update((r: any) => r._setRaw('value', '["country:FR","country:DE"]')));
    await caught('settings nav_order_world');
    persona = { ...persona, notificationsEnabled: true };
    await caught('server notificationsEnabled');
    persona = { ...persona, preferredNotificationWindow: [6] };
    await caught('server preferredNotificationWindow');

    expect(touched).toEqual([
        ...tables.flatMap((t) => [t, t]),
        'settings startup_tab',
        'settings onboarding_home_town',
        'settings nav_order_world',
        'server notificationsEnabled',
        'server preferredNotificationWindow',
    ]);
});

it('Continue on every question changes nothing', async () => {
    const before = await launched();
    await open();
    expect(await walk()).toEqual(ALL);
    expect(diff(before, await snapshot())).toEqual({ lost: [], added: ['settings fresh_start'] });
});

it('with the reminder already on, it is not asked and stays', async () => {
    persona.notificationsEnabled = true;
    const before = await launched();
    await open();
    expect(await walk()).toEqual(ALL.filter((s) => s !== 'notifications'));
    expect(diff(before, await snapshot())).toEqual({ lost: [], added: ['settings fresh_start'] });
});

it('one more town is only added', async () => {
    const before = await launched();
    await open();
    await openExploreField();
    await type('explore-add-field', 'Gent');
    await press('explore-add-town-0');
    await waitFor(async () => expect(await getSetting('explore_browse_places')).toContain('Gent'), WAIT);
    await walk();
    expect(diff(before, await snapshot())).toEqual({
        lost: [],
        // A town in a new country brings that country's page.
        added: ['settings explore_browse_countries appended', 'settings explore_browse_places appended', 'settings fresh_start', 'settings nav_order_world appended'],
    });
});

it('one more publication is only added', async () => {
    const before = await launched();
    await open();
    await walk('trust');
    await openExploreField();
    await type('explore-add-field', 'Bravo');
    await press('explore-add-0');
    await waitFor(async () => expect(await getSetting('explore_publications')).toContain('Bravo'), WAIT);
    await walk();
    expect(diff(before, await snapshot())).toEqual({
        lost: [],
        // The star, and its line in the change log.
        added: ['persona_change_log+1', 'publication_preferences+1', 'settings explore_publications appended', 'settings fresh_start', 'settings nav_order_world appended'],
    });
});

it('one more followed story is only added', async () => {
    const before = await launched();
    await open();
    await walk('follow');
    await act(async () => openFollowSheet());
    await press('onboarding-follow-hot-0');
    await sheetGone();
    await walk();
    expect(diff(before, await snapshot())).toEqual({ lost: [], added: ['settings fresh_start', 'topics+1', 'tracked_stories+1'] });
});

it('one more fact is only added', async () => {
    const before = await launched();
    await open();
    await walk('facts');
    await addFactThroughSheet('I keep bees', 'Keeps bees', 'topics/hobby');
    await sheetGone();
    await walk();
    expect(diff(before, await snapshot())).toEqual({ lost: [], added: ['facts+1', 'settings fresh_start'] });
});

it('a typed home asks first, and Keep both keeps the old one', async () => {
    const before = await launched();
    await open();
    await walk('facts');
    await addFactThroughSheet('I live in Utrecht', 'Lives in Utrecht', 'topics/residence');
    await find('fact-choice-keep-both-0');
    expect(diff(before, await snapshot()).lost).toEqual([]);
    await press('fact-choice-keep-both-0');
    await sheetGone();
    await walk();
    expect(diff(before, await snapshot())).toEqual({ lost: [], added: ['facts+1', 'settings fresh_start'] });
});

it('a sheet closed while Mera reads a home keeps both', async () => {
    const before = await launched();
    await open();
    await walk('facts');
    mockClean.mockImplementation(() => new Promise(() => undefined));
    await act(async () => openAddFactSheet());
    await type('setup-facts-field-input', 'I live in Utrecht');
    await press('setup-facts-field-check');
    await press('sheet-fact-scrim');
    await sheetGone();
    await walk();
    expect(diff(before, await snapshot())).toEqual({ lost: [], added: ['facts+1', 'settings fresh_start'] });
});

it('a picked hour is added to the hours on the server', async () => {
    const before = await launched();
    await open();
    await walk('notifications');
    const hour = await pickHour(9);
    await walk();
    await waitFor(async () => expect(await getSetting(PENDING_HOURS_SETTING_KEY)).toBeNull(), WAIT);
    await nextLaunch();
    const after = await snapshot();
    expect(persona.preferredNotificationWindow).toEqual([...new Set([6, 17, hour])].sort((a, b) => a - b));
    expect(persona.notificationsEnabled).toBe(true);
    const { lost, added } = diff(before, after);
    expect(lost.filter((l) => !REMINDER.test(l))).toEqual([]);
    expect(added).toEqual(['settings fresh_start']);
});

it('left by the x at the first question, nothing changes', async () => {
    const before = await launched();
    await open();
    await press('setup-leave');
    await over();
    expect(diff(before, await snapshot())).toEqual({ lost: [], added: [] });
});

it('left by the x on a sheet, nothing changes', async () => {
    const before = await launched();
    await open();
    await walk('facts');
    await act(async () => openAddFactSheet());
    await find('setup-facts-field-input');
    await pause(TAP_LOCK_MS + 20);
    await press('setup-leave');
    await over();
    await sheetGone();
    expect(diff(before, await snapshot())).toEqual({ lost: [], added: [] });
});

it('killed half way, relaunched and run again: nothing changes', async () => {
    const before = await launched();
    await open();
    await walk('follow');
    await kill();
    expect(await isOnboardingDone()).toBe(true);
    expect(diff(before, await snapshot())).toEqual({ lost: [], added: ['settings onboarding_step'] });
    await flushPendingNotificationHours(USER);
    await open();
    expect(await walk()).toEqual(ALL);
    expect(diff(before, await snapshot())).toEqual({ lost: [], added: ['settings fresh_start'] });
});

it('killed right after picking an hour, the next launch adds it', async () => {
    const before = await launched();
    await open();
    await walk('notifications');
    const hour = await pickHour(9);
    await kill();
    // The launch gate.
    expect(await isOnboardingDone()).toBe(true);
    await flushPendingNotificationHours(USER);
    await nextLaunch();
    const after = await snapshot();
    expect(persona.preferredNotificationWindow).toEqual([...new Set([6, 17, hour])].sort((a, b) => a - b));
    const { lost, added } = diff(before, after);
    expect(lost.filter((l) => !REMINDER.test(l))).toEqual([]);
    expect(added).toEqual(['settings onboarding_step']);
});

it('offline: nothing changes, and a picked hour waits for the network', async () => {
    const before = await launched();
    offline = true;
    useNetworkStore.setState({ isConnected: false, serverReachable: false });
    await open();
    await walk('notifications');
    const hour = await pickHour(9);
    await walk();
    const away = diff(before, await snapshot());
    expect(away.lost.filter((l) => !REMINDER.test(l))).toEqual([]);
    expect(away.added).toEqual(['settings fresh_start', `settings ${PENDING_HOURS_SETTING_KEY}`]);
    expect(persona.preferredNotificationWindow).toEqual([6, 17]);

    offline = false;
    useNetworkStore.setState({ isConnected: true, serverReachable: true });
    await flushPendingNotificationHours(USER);
    expect(persona.preferredNotificationWindow).toEqual([...new Set([6, 17, hour])].sort((a, b) => a - b));
    expect(await getSetting(PENDING_HOURS_SETTING_KEY)).toBeNull();
});

it('right to left: no restart, and nothing changes', async () => {
    const was = Object.getOwnPropertyDescriptor(I18nManager, 'isRTL')!;
    Object.defineProperty(I18nManager, 'isRTL', { configurable: true, value: true });
    try {
        useAppLanguageStore.setState({ appLanguage: 'ar' });
        persona.language_codes = ['ar', 'nl'];
        const before = await launched();
        await open();
        expect(await walk()).toEqual(ALL);
        expect(mockRestart).not.toHaveBeenCalled();
        expect(diff(before, await snapshot())).toEqual({ lost: [], added: ['settings fresh_start'] });
    } finally {
        Object.defineProperty(I18nManager, 'isRTL', was);
    }
});

it.each([
    ['a country from the reader', 'country:FR'],
    ['the country an older build called home', 'country:DE'],
    ['a town', 'place-'],
])('x on %s, then Undo, puts everything back', async (_name, prefix) => {
    // A news row, as a run of this build's own setup leaves: a first run's x deletes it for good.
    await upsertLocation({ countryCode: 'FR', role: 'news', provenance: 'user' });
    const undo = jest.spyOn(toastManager, 'showUndoToast').mockImplementation(() => undefined as never);
    const before = await launched();
    await open();
    await openExploreField();
    await waitFor(() => expect(chips()).toContain('world'), WAIT);
    await waitFor(() => expect(chips().some((c) => c.startsWith(prefix))).toBe(true), WAIT);
    await pause(100);
    // A town's chip is numbered, so no place name reaches a test id.
    const id = chips().find((c) => c.startsWith(prefix))!;
    const shown = chips();
    await press(`page-pill-${id}-remove`);
    await waitFor(() => expect(undo).toHaveBeenCalled(), WAIT);
    await waitFor(() => expect(chips()).not.toContain(id), WAIT);
    await act(async () => void (await undo.mock.calls.at(-1)![0].onUndo()));
    await waitFor(() => expect(chips()).toEqual(shown), WAIT);
    await walk();
    const { lost, added } = diff(before, await snapshot());
    expect(lost).toEqual([]);
    // Undo writes the order of every page shown, and files a country that has a place of its own under
    // the browsed countries too.
    const order = ['settings explore_browse_countries appended', 'settings nav_order_world appended'];
    expect(added.filter((a) => !order.includes(a))).toEqual(['settings fresh_start']);
});

it.each([
    ['tabs they arranged', true],
    ['tabs never arranged', false],
])('x on a publication, then Undo, puts everything back, with %s', async (_name, arranged) => {
    if (!arranged) await deleteSetting('nav_order_world');
    const undo = jest.spyOn(toastManager, 'showUndoToast').mockImplementation(() => undefined as never);
    const before = await launched();
    await open();
    await walk('trust');
    await openExploreField();
    await waitFor(() => expect(chips()).toContain('pub:a'), WAIT);
    const shown = chips();
    await press('page-pill-pub:a-remove');
    await waitFor(() => expect(undo).toHaveBeenCalled(), WAIT);
    await waitFor(() => expect(chips()).not.toContain('pub:a'), WAIT);
    await act(async () => void (await undo.mock.calls.at(-1)![0].onUndo()));
    await waitFor(() => expect(chips()).toEqual(shown), WAIT);
    await walk();
    const after = await snapshot();
    // The list of publication tabs is rewritten with this one last; the order on screen is its own row.
    const tabs = (snap: Snap) => (JSON.parse(snap.settings.explore_publications) as unknown[]).map((t) => JSON.stringify(t)).sort();
    expect(tabs(after)).toEqual(tabs(before));
    after.settings.explore_publications = before.settings.explore_publications;
    expect(diff(before, after)).toEqual({ lost: [], added: ['settings fresh_start', ...(arranged ? [] : ['settings nav_order_world'])] });

    // ... and that row holds: the tabs stand in the same order after a restart.
    await kill();
    resetPageOrders();
    await loadPageOrders();
    await open();
    await walk('trust');
    await openExploreField();
    await waitFor(() => expect(chips()).toEqual(shown), WAIT);
});

it('Mera AI off and on again on its page changes nothing', async () => {
    const before = await launched();
    await open();
    await walk('trial');
    await press('setup-trial-switch');
    await waitFor(async () => expect(await getSetting('mera_ai_off')).toBe('1'), WAIT);
    await press('setup-trial-switch');
    await waitFor(async () => expect(await getSetting('mera_ai_off')).toBeNull(), WAIT);
    expect(await walk()).toEqual(['trial', 'facts', 'feed', 'notifications', 'ending']);
    const after = await snapshot();
    // A topic's idle time counts from when Mera AI came back: that marker moves on.
    expect(Number(after.settings.topic_signal_since)).toBeGreaterThan(Number(before.settings.topic_signal_since));
    after.settings.topic_signal_since = before.settings.topic_signal_since;
    expect(diff(before, after)).toEqual({ lost: [], added: ['settings fresh_start'] });
});

it('Mera AI left off adds only that choice', async () => {
    const before = await launched();
    await open();
    await walk('trial');
    await press('setup-trial-switch');
    await waitFor(async () => expect(await getSetting('mera_ai_off')).toBe('1'), WAIT);
    await pause(TAP_LOCK_MS + 20);
    expect(await walk()).toEqual(['trial', 'notifications', 'ending']);
    expect(diff(before, await snapshot())).toEqual({ lost: [], added: ['settings fresh_start', 'settings mera_ai_off'] });
});
