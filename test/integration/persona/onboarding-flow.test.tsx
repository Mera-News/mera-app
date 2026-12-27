// The setup at its seam: the real flow with its real pages, tabs, preview lists, counts and rows on the
// in-memory database; the server is the mock backend. Faked: the model, a follow's news (it would wait for a
// feed sync), and the reminder page (it has its own test).
import { rememberPublisherSourceNames } from '@/lib/database/services/publisher-source-names';
import { setPreferenceKind } from '@/lib/database/services/publication-preference-service';
import React from 'react';
import { BackHandler, Keyboard, StyleSheet } from 'react-native';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as expoRouter from 'expo-router';
import { http, HttpResponse } from 'msw';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { ensurePublicationTabs } from '@/lib/explore/publication-tabs';
import { dotCount, dotNumber, nextStep, ONBOARDING_STEPS, previousStep, stepOfRow } from '@/components/custom/onboarding/flow/onboarding-step';
import OnboardingFlow, { TAP_LOCK_MS } from '@/components/custom/onboarding/OnboardingFlow';
import { AccountService } from '@/lib/account-service';
import { __resetExploreWindowSupport, __resetWorldTopicsSupport } from '@/lib/article-service';
import { addFact, deleteFact, getFacts } from '@/lib/database/services/fact-service';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { getAll as getAllLocations } from '@/lib/database/services/location-service';
import { resetPublisherSourceNames } from '@/lib/database/services/publisher-source-names';
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import { flushTranslationCacheWrites } from '@/lib/database/services/translation-cache-service';
import { addBrowseCountry, getBrowseCountries } from '@/lib/explore/browse-countries';
import { OnboardingStage } from '@/lib/generated/graphql-types';
import { resetPageOrders } from '@/lib/navigation/page-order';
import * as notificationService from '@/lib/notification-service';
import { followOnboardingStory, saveOnboardingCountry } from '@/lib/onboarding-data/answers';
import { useNetworkStore } from '@/lib/stores/network-store';
import { getTranslationQueueStats } from '@/lib/translation-queue';
import { graphql, initI18nEn, mockGql, server } from '@/test/helpers';
import { settleWrites } from '@/test/integration/data/services/persona/support';

jest.mock('react-native-keyboard-controller', () => require('react-native-keyboard-controller/jest'));
jest.mock('react-native/Libraries/Modal/Modal', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/custom/auth/LaunchLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/custom/toast/IndeterminateBar', () => () => null);
jest.mock('expo-localization', () => ({
    ...jest.requireActual('expo-localization'),
    getLocales: () => [{ regionCode: 'NL', languageTag: 'en-NL', languageCode: 'en' }],
}));
jest.mock('@/lib/onboarding-data/background', () => ({
    startOnboardingBackgroundWork: jest.fn(),
    kickOnboardingFeedSync: jest.fn(),
    releaseCountryRowAfterSweep: jest.fn(async () => undefined),
}));
jest.mock('@/components/custom/onboarding/flow/deps', () => {
    const actual = jest.requireActual('@/components/custom/onboarding/flow/deps');
    return {
        ...actual,
        warmOnboardingModels: jest.fn(),
        warmWorldStories: jest.fn(),
        // No model: the vetted examples, and the reader's own words as the one match.
        useOnboardingSuggest: () => ({ data: null, loading: false, skipped: true }),
        useOnboardingNews: () => {
            const news = actual.useOnboardingNews();
            return { ...news, groups: news.groups.map((g: { kind: string }) => (g.kind === 'follow' ? { ...g, status: 'empty', cards: [] } : g)) };
        },
    };
});
jest.mock('@/components/custom/onboarding/steps/NotificationsStep', () => ({
    __esModule: true,
    default: ({ onFinish }: { onFinish: (h: number[]) => void }) => {
        const { useContinue: register } = jest.requireActual('@/components/custom/onboarding/flow/continue');
        const { Text: T } = jest.requireActual('react-native');
        register({ enabled: true, onPress: () => onFinish([8, 18]) });
        return <T testID="page-notifications">hours</T>;
    },
}));

// It has its own test (setup-facts.test.tsx); here it only stands for its place in the order.
jest.mock('@/components/custom/onboarding/steps/SetupFacts', () => ({
    __esModule: true,
    default: ({ onDone }: { onDone: () => void }) => {
        const { useContinue: register } = jest.requireActual('@/components/custom/onboarding/flow/continue');
        const { Text: T } = jest.requireActual('react-native');
        register({ enabled: true, onPress: onDone });
        return <T testID="page-facts">facts</T>;
    },
}));

// Its cards need the route's focus context; it has its own test (setup-profile-picture.test.tsx).
jest.mock('@/components/custom/onboarding/parts/ProfilePagePicture', () => ({ __esModule: true, default: () => null }));

/** A paid reader: Mera AI is on. */
const withAi = () => useSubscriptionStore.setState({ serverTier: 'individual', serverPaid: true });
const hidden = { includeHiddenElements: true };
/** What stands for each page on screen. */
const MARK: Record<(typeof ONBOARDING_STEPS)[number], string> = {
    live: 'onboarding-language',
    trust: 'onboarding-trust-question',
    explorePage: 'setup-tab-arrow-world',
    follow: 'onboarding-stories',
    storiesPage: 'setup-tab-arrow-stories',
    trial: 'onboarding-trial',
    facts: 'page-facts',
    profilePage: 'setup-tab-arrow-feed',
    notifications: 'page-notifications',
    ending: 'onboarding-ending',
};
type Step = keyof typeof MARK;
const onPage = (step: Step) => screen.findByTestId(MARK[step], hidden);
const dimmed = () => screen.queryByTestId('setup-real-page-dim', hidden) !== null;
const dots = () => screen.queryByTestId('onboarding-step-dots')?.props.accessibilityLabel ?? null;
const chips = () => screen.getAllByTestId(/^page-pill-(world|country:\w+|pub:p-alpha)$/, hidden).map((n) => (n.props.testID as string).slice('page-pill-'.length));
const openChip = () => chips().find((id) => screen.getByTestId(`page-pill-${id}`, hidden).props.accessibilityState.selected);
/** Past the lock that ignores a second tap right after a page change. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, TAP_LOCK_MS + 20)));
const press = async (id: string) => {
    await settle();
    const el = await screen.findByTestId(id);
    await act(async () => void fireEvent.press(el));
};
const next = () => press('onboarding-continue');
const skip = () => press('onboarding-skip');
const type = async (field: string, text: string) => {
    const question = screen.queryByTestId(field.replace('-field', '-question'));
    if (question) await fireEvent(question, 'layout', { nativeEvent: { layout: { x: 20, y: 0, width: 300, height: 100 } } });
    await fireEvent(await screen.findByTestId(`${field}-input`), 'focus');
    await fireEvent.changeText(screen.getByTestId(`${field}-input`), text);
};
const story = (label: string) => followOnboardingStory({ label, searchText: label });

type BackListener = Parameters<typeof BackHandler.addEventListener>[1];
let backHandlers: BackListener[] = [];
/** The phone's own Back: the only one on the two "lives here" pages. */
const back = async () => {
    await settle();
    await act(async () => void backHandlers[backHandlers.length - 1]?.({} as never));
};
/** A second tap right behind the first. */
const tapAgain = async (id: string) => {
    // The clock holds still, so a stall between the taps cannot outlast the lock.
    const still = jest.spyOn(Date, 'now').mockReturnValue(Date.now());
    await act(async () => void fireEvent.press(screen.getByTestId(id)));
    still.mockRestore();
};
/** Whether the setup is the screen on top; `blur` covers it with another. */
let focused = true;
const redraws = new Set<() => void>();
const blur = () => {
    focused = false;
    redraws.forEach((again) => again());
};

/** Every list request: operation and variables. */
let asked: string[] = [];
const push = expoRouter.router.push as jest.Mock;

const open = (onComplete = jest.fn()) =>
    render(
        <GestureHandlerRootView>
            <OnboardingFlow userId="user-1" onComplete={onComplete} />
        </GestureHandlerRootView>,
    );

const PUB = { publisherId: 'p-alpha', rawName: 'Alpha Post', countryCode: 'NLD' };
const source = { __typename: 'PublicationSource', _id: 's-alpha', publication_name: 'Alpha Post', category: 'news', publication_type: null, categories: [], feed_language_code: 'en', detected_language_code: 'en' };

jest.setTimeout(60000);
beforeAll(initI18nEn);
beforeEach(() => {
    focused = true;
    jest.mocked(expoRouter.useFocusEffect).mockImplementation((cb) => {
        const [, redraw] = React.useState(0);
        React.useEffect(() => {
            const again = () => redraw((n) => n + 1);
            redraws.add(again);
            return () => void redraws.delete(again);
        }, []);
        const on = focused;
        React.useEffect(() => (on ? cb() : undefined), [cb, on]);
    });
    __resetExploreWindowSupport();
    __resetWorldTopicsSupport();
    resetPublisherSourceNames();
    resetPageOrders();
    useNetworkStore.setState({ isConnected: true });
    asked = [];
    useSubscriptionStore.getState().reset();
    // A plan that has answered "no Mera AI"; an unread one is set by the tests about it.
    useSubscriptionStore.setState({ serverTier: 'none' });
    push.mockClear();
    server.use(
        graphql.operation(({ operationName, variables }) => {
            if (/Headlines|ArticlesForPublisher|ArticlesForCountry/.test(operationName)) asked.push(`${operationName} ${JSON.stringify(variables)}`);
            return undefined;
        }),
        mockGql('GetNewsPublishers', {
            newsPublishers: {
                __typename: 'NewsPublishersResponse',
                newsPublishers: [{ __typename: 'NewsPublisher', _id: 'p-alpha', name: 'Alpha Post', website_url: null, country_code: 'NLD', subscription_uri: null, publicationSources: [source] }],
                pageInfo: { __typename: 'CursorPageInfo', endCursor: null, hasNextPage: false, pageSize: 40 },
            },
        }),
        mockGql('PublicationSourcesForNewsPublisher', {
            publicationSourcesForNewsPublisher: { __typename: 'PublicationSourcesForPublisherResponse', publicationSources: [{ __typename: 'PublicationSource', _id: 's-alpha', publication_name: 'Alpha Post' }] },
        }),
    );
    backHandlers = [];
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
        backHandlers.push(handler);
        return { remove: () => void (backHandlers = backHandlers.filter((h) => h !== handler)) };
    });
    jest.spyOn(AccountService, 'advanceOnboardingStage').mockResolvedValue(undefined as never);
    jest.spyOn(notificationService, 'ensurePushTokenRegistered').mockResolvedValue(undefined as never);
});
afterEach(async () => {
    cleanup();
    await waitFor(() => {
        const q = getTranslationQueueStats();
        expect(q.pending + q.inFlight).toBe(0);
    });
    await act(async () => {});
    await flushTranslationCacheWrites();
    await settleWrites();
    await act(async () => {
        for (const f of await getFacts()) await deleteFact(f.id);
    });
    jest.restoreAllMocks();
});
afterAll(() => jest.mocked(expoRouter.useFocusEffect).mockReset());

describe('the step rules', () => {
    const way = (c: { follows: number; trial: boolean; ai: boolean; hasFacts: boolean }) => {
        const on = ['live'];
        for (let at = nextStep('live', c); at; at = nextStep(at, c)) on.push(at);
        const back = ['ending'];
        for (let at = previousStep('ending', c); at; at = previousStep(at, c)) back.unshift(at);
        expect(back).toEqual(on);
        return on;
    };
    const head = ['live', 'trust', 'explorePage', 'follow'];

    it('the order for each reader: a trial or none, Mera AI or none', () => {
        expect(way({ follows: 0, trial: false, ai: false, hasFacts: false })).toEqual([...head, 'notifications', 'ending']);
        expect(way({ follows: 1, trial: true, ai: false, hasFacts: true })).toEqual([...head, 'storiesPage', 'trial', 'notifications', 'ending']);
        expect(way({ follows: 1, trial: false, ai: true, hasFacts: true })).toEqual([...head, 'storiesPage', 'facts', 'profilePage', 'notifications', 'ending']);
        expect(way({ follows: 0, trial: true, ai: true, hasFacts: false })).toEqual([...head, 'trial', 'facts', 'notifications', 'ending']);
    });

    it('five dots with Mera AI, four without; none on the trial, the revealed pages or the ending', () => {
        expect(ONBOARDING_STEPS.map((s) => dotNumber(s, true))).toEqual([1, 2, null, 3, null, null, 4, null, 5, null]);
        expect(ONBOARDING_STEPS.map((s) => dotNumber(s, false))).toEqual([1, 2, null, 3, null, null, null, null, 4, null]);
        expect([dotCount(true), dotCount(false)]).toEqual([5, 4]);
    });

    it.each([
        ['world', 'live'], ['country', 'live'], ['sources', 'trust'], ['alsoRead', 'trust'],
        ['followIntro', 'follow'], ['follow1', 'follow'], ['follow2', 'follow'],
        ['notifications', 'notifications'], ['recap', 'live'], ['constructor', 'live'], [null, 'live'],
    ])('a stored %s opens %s', (row, step) => {
        expect(stepOfRow(row)).toBe(step);
    });
});

describe('the whole way', () => {
    it('with answers: each one is a tab, the preview becomes the page without loading again, a story, then done', async () => {
        const sendHours = jest.spyOn(AccountService, 'updateNotificationPreferences').mockResolvedValue(undefined as never);
        const onComplete = jest.fn();
        await open(onComplete);

        // World alone from the start, before any answer; no Continue yet.
        await onPage('live');
        await screen.findAllByTestId(/^card-/);
        expect(chips()).toEqual(['world']);
        expect(dots()).toBe('Step 1 of 4');
        expect(screen.queryByTestId('onboarding-continue')).toBeNull();
        await type('onboarding-country-field', 'neth');
        await press('onboarding-country-NL');
        await screen.findByLabelText('Where do you want news from? the Netherlands');
        await screen.findByTestId('onboarding-continue');
        expect(chips()).toEqual(['world', 'country:NL']);
        expect(openChip()).toBe('country:NL');

        await settleWrites();
        const requests = asked.length;
        const list = screen.getByTestId('explore-list');
        await next();
        await onPage('trust');
        expect(dots()).toBe('Step 2 of 4');
        expect(screen.getByTestId('explore-list')).toBe(list);
        await next();
        await onPage('explorePage');
        expect(dots()).toBeNull();
        expect(screen.getByText("You'll find your Explore here")).toBeTruthy();
        expect(dimmed()).toBe(true);
        expect(screen.getAllByTestId('explore-list', hidden)).toContain(list);
        expect(asked).toHaveLength(requests);
        // Behind the panel nothing is read out, on either phone.
        expect(screen.getByTestId('onboarding-page', hidden).props).toMatchObject({ accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' });
        expect(screen.getAllByRole('button').map((n) => n.props.testID)).toEqual(['onboarding-continue']);

        // Back to add a publication.
        await back();
        await onPage('trust');
        await screen.findByTestId('onboarding-trust-hint', hidden);
        await type('onboarding-trust-field', 'a');
        await press('onboarding-trust-0');
        await waitFor(() => expect(chips()).toEqual(['world', 'country:NL', 'pub:p-alpha']));
        expect(openChip()).toBe('pub:p-alpha');
        await next();
        await onPage('explorePage');
        await next();

        await onPage('follow');
        expect(dimmed()).toBe(false);
        expect(dots()).toBe('Step 3 of 4');
        expect(screen.queryByTestId('onboarding-continue')).toBeNull();
        await type('onboarding-follow-field', 'Chess club');
        await press('onboarding-follow-pick-own');
        await screen.findByTestId('onboarding-news-follow');
        await next();
        await screen.findByTestId('onboarding-follow-field-input');
        await next();
        await onPage('storiesPage');
        expect(screen.getByText('Your followed stories live here')).toBeTruthy();
        expect(dimmed()).toBe(true);
        expect(dots()).toBeNull();
        await next();
        await onPage('notifications');
        expect(dots()).toBe('Step 4 of 4');
        expect(await getSetting('onboarding_step')).toBe('notifications');
        expect(await getSetting('onboarding_done')).toBe('false');
        await next();

        await onPage('ending');
        expect(dots()).toBeNull();
        expect(await getSetting('onboarding_done')).toBe('false');
        await next();

        await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
        expect(await getSetting('onboarding_done')).toBe('true');
        expect(await getSetting('onboarding_step')).toBeNull();
        expect((await getAllLocations()).map((l) => l.countryCode)).toEqual(['NL']);
        expect(await getBrowseCountries()).toEqual([]);
        expect(JSON.parse((await getSetting('nav_order_world'))!)).toEqual(['world', 'country:NL', 'pub:p-alpha']);
        expect(await getFacts()).toHaveLength(0);
        await waitFor(() => expect(sendHours).toHaveBeenCalledWith('user-1', expect.arrayContaining([expect.any(Number)])));
        expect(sendHours.mock.calls[0][1]).toHaveLength(2);
        await waitFor(() => expect(AccountService.advanceOnboardingStage).toHaveBeenCalledWith('user-1', OnboardingStage.Finished));
    });

    it('Skip has no fixed height, so the largest text is not clipped', async () => {
        await open(jest.fn());
        await onPage('live');
        const style = StyleSheet.flatten(screen.getByTestId('onboarding-skip').props.style);
        expect(style.height).toBeUndefined();
        expect(style.minHeight).toBe(44);
    });

    it('Skip everywhere: World alone, no Stories page, nothing saved, and it ends', async () => {
        const onComplete = jest.fn();
        await open(onComplete);
        await onPage('live');
        await skip();
        await onPage('trust');
        await skip();
        await onPage('explorePage');
        expect(chips()).toEqual(['world']);
        expect(screen.queryByTestId('onboarding-skip')).toBeNull();
        await next();
        await onPage('follow');
        // No country: no story stands behind a row, so none is offered; typed words still are.
        await waitFor(() => expect(screen.queryByTestId('onboarding-follow-hot-loading')).toBeNull());
        expect(screen.queryAllByTestId(/^onboarding-follow-hot-\d/)).toHaveLength(0);
        await type('onboarding-follow-field', 'Chess club');
        expect(screen.getByTestId('onboarding-follow-pick-own')).toBeTruthy();
        await skip();
        await onPage('notifications');
        await skip();
        await onPage('ending');
        await next();
        await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
        expect(await getSetting('onboarding_done')).toBe('true');
        expect(await getSetting('onboarding_step')).toBeNull();
        expect(await getAllLocations()).toEqual([]);
        expect(await getBrowseCountries()).toEqual([]);
        expect(await getSetting('nav_order_world')).toBeNull();
        expect(await getSetting('pending_notification_hours')).toBeNull();
    });

    it('Skip on the story page with a story goes to the Stories page', async () => {
        await story('Chess club');
        await setSetting('onboarding_step', 'follow');
        await open();
        await onPage('follow');
        await screen.findByTestId('onboarding-continue');
        await skip();
        await onPage('storiesPage');
    });
});

describe('with Mera AI', () => {
    it('facts, About you, the reminder and the ending, five dots', async () => {
        withAi();
        await addFact('I keep bees');
        await setSetting('onboarding_step', 'follow');
        await open();
        await onPage('follow');
        await skip();
        // A reader with a plan sees the Mera AI page first: no dot, and its button leads to the facts.
        await onPage('trial');
        expect(dots()).toBeNull();
        await press('setup-trial-profile');
        await onPage('facts');
        expect(dots()).toBe('Step 4 of 5');
        await next();
        await onPage('profilePage');
        expect(screen.getByText('Your profile lives here')).toBeTruthy();
        expect(dimmed()).toBe(true);
        expect(dots()).toBeNull();
        await next();
        await onPage('notifications');
        expect(dots()).toBe('Step 5 of 5');
        expect(dimmed()).toBe(false);
        await back();
        await onPage('profilePage');
    });

    it('with no fact, About you is passed over', async () => {
        withAi();
        await setSetting('onboarding_step', 'facts');
        await open();
        await onPage('facts');
        await skip();
        await onPage('notifications');
    });

    it('a plan that flickers off while the facts are open leaves the reader there', async () => {
        withAi();
        await setSetting('onboarding_step', 'facts');
        await open();
        await onPage('facts');
        await act(async () => useSubscriptionStore.setState({ serverTier: 'none', serverPaid: false }));
        await settle();
        expect(screen.getByTestId('page-facts')).toBeTruthy();
    });

    it('a relaunch on the facts waits for the plan, then gives up', async () => {
        useSubscriptionStore.setState({ serverTier: null });
        await setSetting('onboarding_step', 'facts');
        await open();
        await settle();
        expect(screen.queryByTestId('page-facts')).toBeNull();
        expect(await screen.findByTestId('page-notifications', {}, { timeout: 7000 })).toBeTruthy();
    });

    it.each(['facts', 'profilePage'] as const)('a relaunch on %s without Mera AI goes on to the reminder', async (step) => {
        useSubscriptionStore.setState({ serverTier: 'none' });
        await addFact('I keep bees');
        await setSetting('onboarding_step', step);
        await open();
        await onPage('notifications');
    });
});

describe('the ending', () => {
    it('keeps the chosen hours across a relaunch, ignores Back and finishes once', async () => {
        const sendHours = jest.spyOn(AccountService, 'updateNotificationPreferences').mockResolvedValue(undefined as never);
        const onComplete = jest.fn();
        await setSetting('onboarding_facts', JSON.stringify({ homeShown: true, open: null }));
        await setSetting('onboarding_step', 'notifications');
        await open();
        await onPage('notifications');
        await next();
        await onPage('ending');
        await waitFor(async () => expect(await getSetting('onboarding_step')).toBe('ending'));
        await settleWrites();
        await cleanup();
        await open(onComplete);
        await onPage('ending');
        await back();
        await onPage('ending');
        expect(push).not.toHaveBeenCalled();
        await next();
        await act(async () => void fireEvent.press(screen.getByTestId('onboarding-continue')));
        await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
        await act(() => new Promise<void>((resolve) => setTimeout(resolve, 100)));
        expect(onComplete).toHaveBeenCalledTimes(1);
        expect(await getSetting('onboarding_facts')).toBeNull();
        await waitFor(() => expect(sendHours).toHaveBeenCalledWith('user-1', expect.any(Array)));
        expect(sendHours.mock.calls[0][1]).toHaveLength(2);
    });
});

describe('the first page', () => {
    it('the chips sit 16 under the input, with nothing between', async () => {
        await open();
        const question = await screen.findByTestId('onboarding-country-question');
        const preview = screen.getByTestId('onboarding-preview');
        const siblings = question.parent!.children;
        expect(siblings.indexOf(preview)).toBe(siblings.indexOf(question) + 1);
        const flat = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style) ?? {};
        expect(flat('onboarding-country-question').paddingBottom).toBeUndefined();
        expect(flat('setup-explore-strip').paddingTop).toBeUndefined();
        expect(flat('onboarding-preview').marginTop + flat('page-pill-world-frame').paddingVertical).toBe(16);
    });

    it('offline: the answer is kept and Continue still comes', async () => {
        useNetworkStore.setState({ isConnected: false });
        server.use(http.post('*/graphql', () => HttpResponse.error()));
        await open();
        await onPage('live');
        await type('onboarding-country-field', 'neth');
        await press('onboarding-country-NL');
        await screen.findByTestId('onboarding-continue', undefined, { timeout: 20000 });
        await next();
        await onPage('trust');
    });

    it('Back opens the language screen on top, never replacing the setup', async () => {
        await open();
        await onPage('live');
        await press('onboarding-language');
        expect(push).toHaveBeenCalledWith('/logged-in/preferences/language');
        await onPage('live');
    });
});

describe('a quick double tap', () => {
    it('on Continue, Skip or Back moves one page only', async () => {
        await open();
        await onPage('live');
        await skip();
        await tapAgain('onboarding-skip');
        await onPage('trust');
        await press('onboarding-continue');
        await tapAgain('onboarding-continue');
        await onPage('explorePage');
        await back();
        await act(async () => void backHandlers[backHandlers.length - 1]?.({} as never));
        await onPage('trust');
    });

    it('the lock counts from the drawn page, so a slow redraw does not let the second tap through', async () => {
        await open();
        await onPage('live');
        await settle();
        let now = Date.now();
        const clock = jest.spyOn(Date, 'now').mockImplementation(() => now);
        await act(async () => {
            void fireEvent.press(screen.getByTestId('onboarding-skip'));
            now += 400; // the redraw takes this long
        });
        await onPage('trust');
        now += 10;
        await act(async () => void fireEvent.press(screen.getByTestId('onboarding-skip')));
        clock.mockRestore();
        await onPage('trust');
    });

    it('holds within one page too: a slow redraw of the story news does not skip the question', async () => {
        await setSetting('onboarding_step', 'follow');
        await open();
        await onPage('follow');
        await type('onboarding-follow-field', 'Chess club');
        await press('onboarding-follow-pick-own');
        await screen.findByTestId('onboarding-news-follow');
        await settle();
        let now = Date.now();
        const clock = jest.spyOn(Date, 'now').mockImplementation(() => now);
        await act(async () => {
            void fireEvent.press(screen.getByTestId('onboarding-continue'));
            now += 400;
        });
        await screen.findByTestId('onboarding-follow-field-input');
        now += 10;
        await act(async () => void fireEvent.press(screen.getByTestId('onboarding-continue')));
        clock.mockRestore();
        expect(await getSetting('onboarding_step')).toBe('follow');
        expect(screen.getByTestId('onboarding-follow-field-input')).toBeTruthy();
    });

    it('on the story news moves back to the question, not past it', async () => {
        await setSetting('onboarding_step', 'follow');
        await open();
        await onPage('follow');
        await type('onboarding-follow-field', 'Chess club');
        await press('onboarding-follow-pick-own');
        await screen.findByTestId('onboarding-news-follow');
        await next();
        await tapAgain('onboarding-continue');
        await screen.findByTestId('onboarding-follow-field-input');
        expect(await getSetting('onboarding_step')).toBe('follow');
    });
});

describe('each tab', () => {
    it('loads once: the home country does not start twice, and going back to a tab asks nothing', async () => {
        await open();
        await onPage('live');
        await screen.findAllByTestId(/^card-/);
        await type('onboarding-country-field', 'neth');
        await press('onboarding-country-NL');
        await screen.findByTestId('onboarding-continue');
        await settleWrites();
        await act(() => new Promise<void>((resolve) => setTimeout(resolve, 300)));
        const requests = asked.length;
        expect(asked.filter((a) => a.includes('NLD') && a.includes('"first":10'))).toHaveLength(1);
        await press('page-pill-world');
        await press('page-pill-country:NL');
        await act(() => new Promise<void>((resolve) => setTimeout(resolve, 300)));
        expect(asked).toHaveLength(requests);
    });
});

describe('the Android Back on a screen over the setup', () => {
    it('is not the setup\'s', async () => {
        await open();
        await onPage('live');
        expect(backHandlers).toHaveLength(1);
        await act(async () => blur());
        expect(backHandlers).toHaveLength(0);
    });
});

describe('Back', () => {
    it.each([
        ['with a story', ['notifications', 'storiesPage', 'follow', 'explorePage', 'trust', 'live']],
        ['with no story', ['notifications', 'follow', 'explorePage', 'trust', 'live']],
    ] as [string, Step[]][])('%s: one page at a time, and the answers stay', async (_n, way) => {
        await saveOnboardingCountry('NL');
        if (way.includes('storiesPage')) await story('Chess club');
        await setSetting('onboarding_step', 'notifications');
        await open();
        await onPage(way[0]);
        for (const step of way.slice(1)) {
            await back();
            await onPage(step);
            await waitFor(async () => expect(await getSetting('onboarding_step')).toBe(step));
        }
        expect(await screen.findByLabelText('Where do you want news from? the Netherlands')).toBeTruthy();
        // The home tab was not opened by a tap here: Continue comes with the open tab's news.
        await screen.findByTestId('onboarding-continue');
    });

    it('closes an open list first, then leaves, the keyboard going on the first tap', async () => {
        await saveOnboardingCountry('NL');
        await setSetting('onboarding_step', 'trust');
        await open();
        await onPage('trust');
        await screen.findByTestId('onboarding-trust-hint', hidden);
        await type('onboarding-trust-field', 'al');
        const dismiss = jest.spyOn(Keyboard, 'dismiss');
        await press('onboarding-back');
        expect(dismiss).toHaveBeenCalled();
        expect(screen.queryByTestId('onboarding-trust-list')).toBeNull();
        expect(screen.getByTestId('onboarding-trust-field-input').props.value).toBe('al');
        await press('onboarding-back');
        await onPage('live');
    });

    it('a touch on the news under the publications question puts the keyboard away', async () => {
        await setSetting('onboarding_step', 'trust');
        await open();
        await onPage('trust');
        const dismiss = jest.spyOn(Keyboard, 'dismiss');
        await fireEvent(screen.getByTestId('onboarding-preview'), 'touchStart');
        expect(dismiss).toHaveBeenCalled();
    });
});

describe('a tab has its cross only on the page that added it', () => {
    const cross = (id: string) => screen.queryByTestId(`page-pill-${id}-remove`, hidden);
    const actions = (id: string) => screen.getByTestId(`page-pill-${id}`, hidden).props.accessibilityActions;

    it('the country on page one, a publication on the publications page, and again after Back', async () => {
        await open();
        await onPage('live');
        await type('onboarding-country-field', 'neth');
        await press('onboarding-country-NL');
        await screen.findByTestId('onboarding-continue');
        expect(cross('country:NL')).toBeTruthy();
        expect(cross('world')).toBeNull();
        await next();
        await onPage('trust');
        expect(cross('country:NL')).toBeNull();
        expect(actions('country:NL')).toBeUndefined();
        await screen.findByTestId('onboarding-trust-hint', hidden);
        await type('onboarding-trust-field', 'a');
        await press('onboarding-trust-0');
        await waitFor(() => expect(cross('pub:p-alpha')).toBeTruthy());
        expect(cross('country:NL')).toBeNull();
        expect(cross('world')).toBeNull();
        await press('page-pill-country:NL');
        expect(openChip()).toBe('country:NL');
        await back();
        await onPage('live');
        expect(cross('country:NL')).toBeTruthy();
        expect(cross('pub:p-alpha')).toBeNull();
        expect(actions('pub:p-alpha')).toBeUndefined();
    });

    it('a relaunch on the publications page keeps the rule', async () => {
        await saveOnboardingCountry('NL');
        await setSetting('onboarding_step', 'trust');
        await open();
        await onPage('trust');
        await waitFor(() => expect(chips()).toEqual(['world', 'country:NL']));
        expect(cross('country:NL')).toBeNull();
    });
});

describe('a relaunch', () => {
    // The trial page opens only for a reader who can have it: setup-trial.test.tsx.
    it.each(ONBOARDING_STEPS.filter((s) => s !== 'trial'))('at %s opens there, with its tabs in their stored order, the answer open at its question, else the first one', async (step) => {
        if (step === 'facts' || step === 'profilePage') {
            withAi();
            await addFact('I keep bees');
        }
        await saveOnboardingCountry('NL');
        await addBrowseCountry('DE');
        await story('Chess club');
        await setSetting('nav_order_world', JSON.stringify(['country:DE', 'country:NL', 'world']));
        await setSetting('onboarding_step', step);
        await open();
        await onPage(step);
        if (['live', 'trust', 'explorePage'].includes(step)) {
            await waitFor(() => expect(chips()).toEqual(['country:DE', 'country:NL', 'world']));
            await waitFor(() => expect(openChip()).toBe(step === 'live' ? 'country:NL' : 'country:DE'));
        }
        // Never a dead end: each page can be continued from where it opened.
        await screen.findByTestId('onboarding-continue');
        expect(JSON.parse((await getSetting('nav_order_world'))!)).toEqual(['country:DE', 'country:NL', 'world']);
    });

    it.each([
        ['world', 'live'], ['country', 'live'], ['sources', 'trust'], ['alsoRead', 'trust'],
        ['followIntro', 'follow'], ['follow1', 'follow'], ['follow2', 'follow'], ['notifications', 'notifications'],
    ] as [string, Step][])('in the middle of the old setup, at %s, goes on at %s with its answers', async (row, step) => {
        await saveOnboardingCountry('NL');
        // The old setup wrote a star only; the launch's fill makes the tab.
        rememberPublisherSourceNames(PUB.publisherId, [PUB.rawName]);
        await setPreferenceKind(PUB.rawName, 'boost', 'user');
        await ensurePublicationTabs();
        await story('Chess club');
        await setSetting('onboarding_step', row);
        await open();
        await onPage(step);
        await screen.findByTestId('onboarding-continue');
        if (step === 'live' || step === 'trust') await waitFor(() => expect(chips()).toEqual(['world', 'country:NL', 'pub:p-alpha']));
    });

    it('the answer opened at its question stays open on the next page, as without a relaunch', async () => {
        await saveOnboardingCountry('NL');
        await setSetting('onboarding_step', 'live');
        await open();
        await onPage('live');
        await waitFor(() => expect(openChip()).toBe('country:NL'));
        await next();
        await onPage('trust');
        expect(openChip()).toBe('country:NL');
    });

    it('back at the question from a relaunch further on, the answer opens', async () => {
        await saveOnboardingCountry('NL');
        await setSetting('onboarding_step', 'trust');
        await open();
        await onPage('trust');
        await waitFor(() => expect(chips()).toEqual(['world', 'country:NL']));
        expect(openChip()).toBe('world');
        await back();
        await onPage('live');
        await waitFor(() => expect(openChip()).toBe('country:NL'));
    });

    it.each([null, 'recap'])('with row %s opens the first page', async (row) => {
        await saveOnboardingCountry('NL');
        if (row) await setSetting('onboarding_step', row);
        await open();
        await onPage('live');
        await screen.findByLabelText('Where do you want news from? the Netherlands');
    });

    it('at the Stories page with no story left opens the story page', async () => {
        await setSetting('onboarding_step', 'storiesPage');
        await open();
        await onPage('follow');
        expect(screen.queryByTestId('onboarding-continue')).toBeNull();
    });
});
