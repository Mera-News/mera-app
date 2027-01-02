// Setup's host over the real app: which question, on and back, the finish. Real: the host, the card, the
// sheet and setup stores, the navigation helpers, the plan and the database. Faked: the router (a segments
// store), the two full pages (their props are the contract), the model and the background work.
import React from 'react';
import { BackHandler } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router, useFocusEffect, useSegments } from 'expo-router';
import i18next from 'i18next';
import { create } from 'zustand';

import type { FollowablePublication } from '@/components/custom/publication-preferences/follow-publication';
import * as navigation from '@/components/custom/nav/navigate-to-page';
import { isOnboardingDone } from '@/components/custom/onboarding/onboarding-done';
import { flushPendingNotificationHours, savePendingNotificationHours } from '@/components/custom/onboarding/pending-notification-hours';
import * as consent from '@/components/custom/feedback-request/feedback-request-consent';
import WhatsNewHost, { __resetWhatsNewHostForTests } from '@/components/custom/notifications/WhatsNewHost';
import SetupHost, { TAP_LOCK_MS } from '@/components/custom/setup/SetupHost';
import { clearAppSheet, closeAppSheetThen, useAppSheet } from '@/components/custom/sheets/sheet-store';
import { activeHolds } from '@/lib/app-restart';
import { authClient } from '@/lib/auth-client';
import { addFact } from '@/lib/database/services/fact-service';
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import { trackStory } from '@/lib/database/services/tracked-story-service';
import { addPlacePage } from '@/lib/explore/place-pages';
import { addPublicationTab } from '@/lib/explore/publication-tabs';
import logger from '@/lib/logger';
import { setCurrentPathname } from '@/lib/nav-state';
import { reportTabBarTop } from '@/lib/navigation/tab-bar';
import { saveOnboardingCountry } from '@/lib/onboarding-data/answers';
import { writeHomeTown } from '@/lib/subscription/ensure-country-fact';
import { useOpenUpdateNotes } from '@/lib/ota-notice';
import { platform } from '@/lib/platform';
import { AppScheduler } from '@/lib/scheduler/AppScheduler';
import { beginSetup, endSetup, isSetupOn } from '@/lib/setup/setup-store';
import { writeTrialStartedHere } from '@/components/custom/setup/trial-mark';
import {
    __resetPendingNotificationRouteForTests,
    isStartupGatePassed,
    markStartupGatePassed,
    stashPendingNotificationRoute,
} from '@/lib/stores/pending-notification-route';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { useUserStore } from '@/lib/stores/user-store';
import { startOnboardingBackgroundWork } from '@/lib/onboarding-data/background';
import { initI18nEn, mockGql, server, setAppState, signInFixtureAccount, useFakeClock } from '@/test/helpers';
import { settleWrites } from '@/test/integration/data/services/persona/support';
import { personaFor } from '@/test/mock-backend/fixtures/graphql/persona';

jest.mock('@/components/custom/onboarding/mark/LoadingMark', () => {
    const { View } = jest.requireActual('react-native');
    return { __esModule: true, default: () => <View testID="setup-loading" /> };
});
const mockTrialDone: { current: (() => void) | null } = { current: null };
type MockTrialProps = { onDone: () => void; onBack: () => void; onLeave?: () => void; onStarted: () => void; tapped: () => boolean };
jest.mock('@/components/custom/onboarding/steps/TrialStep', () => {
    const R = jest.requireActual('react');
    const { Pressable, View } = jest.requireActual('react-native');
    return {
        __esModule: true,
        default: function TrialStep({ onDone, onBack, onLeave, onStarted, tapped }: MockTrialProps) {
            // The one it opened with: a second call can come from before the page redrew.
            R.useState(() => (mockTrialDone.current = onDone));
            return (
                <View testID="fake-trial">
                    <Pressable testID="fake-trial-continue" onPress={() => tapped() && onDone()} />
                    <Pressable testID="fake-trial-back" onPress={onBack} />
                    <Pressable testID="fake-trial-try" onPress={onStarted} />
                    {onLeave ? <Pressable testID="fake-trial-leave" onPress={onLeave} /> : null}
                </View>
            );
        },
    };
});
jest.mock('@/components/custom/onboarding/steps/EndingStep', () => {
    const { Pressable } = jest.requireActual('react-native');
    return { __esModule: true, default: ({ onStart }: { onStart: () => void }) => <Pressable testID="fake-ending" onPress={onStart} /> };
});
jest.mock('@/components/custom/onboarding/flow/hot-topics', () => ({ useAppHotTopics: jest.fn(() => ({ rows: [], loading: false })) }));
jest.mock('@/components/custom/onboarding/flow/deps', () => ({
    ...jest.requireActual('@/components/custom/onboarding/flow/deps'),
    warmOnboardingModels: jest.fn(),
}));
jest.mock('@/lib/onboarding-data/background', () => ({
    startOnboardingBackgroundWork: jest.fn(),
    kickOnboardingFeedSync: jest.fn(),
    releaseCountryRowAfterSweep: jest.fn(async () => undefined),
}));
jest.mock('@/components/custom/onboarding/pending-notification-hours', () => ({
    ...jest.requireActual('@/components/custom/onboarding/pending-notification-hours'),
    flushPendingNotificationHours: jest.fn(async () => undefined),
}));
jest.mock('react-native-keyboard-controller', () => require('react-native-keyboard-controller/jest'));

const mockRoute = create(() => ({ segments: [] as string[] }));
const go = (href: unknown) => {
    const path = typeof href === 'string' ? href : (href as { pathname: string }).pathname;
    mockRoute.setState({ segments: path.split('/').filter(Boolean) });
};
const tab = () => mockRoute.getState().segments.slice(2).join('/');
const sheet = () => useAppSheet.getState().sheet?.kind ?? null;

const backs: Parameters<typeof BackHandler.addEventListener>[1][] = [];
jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, listener) => {
    backs.push(listener);
    return { remove: () => void backs.splice(backs.indexOf(listener), 1) };
});

const ASK = {
    live: 'onboarding.v2.country.newsSentence',
    trust: 'onboarding.v2.sources.sentence',
    follow: 'onboarding.v2.card.stories',
    facts: 'onboarding.v2.card.profile',
    feed: 'onboarding.v2.card.feed',
    notifications: 'onboarding.v2.notify.sentence',
} as const;
type Asked = keyof typeof ASK;

const words = (key: string, options?: object) => String(i18next.t(key as never, options as never)).replace('{blank}', '').trim();
const line = () => screen.queryByTestId('setup-card-line')?.props.children as string | undefined;
const on = (step: Asked) => waitFor(() => expect(line()).toBe(words(ASK[step])));
const dots = (current: number, total: number) => screen.getByLabelText(words('onboarding.v2.top.step', { current, total }));

const wait = (ms: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));
const settle = () => wait(TAP_LOCK_MS + 20);
/** The sheet host is not mounted: a sheet told to close is gone at once. */
const sheetGone = async () => {
    if (useAppSheet.getState().closing) await act(async () => clearAppSheet());
};
const press = async (id = 'setup-continue') => {
    await settle();
    await fireEvent.press(screen.getByTestId(id));
    await sheetGone();
};
/** Continue twice: it asks once with nothing added. */
const pass = async () => {
    await press();
    await press();
};
const back = async () => {
    await settle();
    let handled: boolean | null | undefined;
    await act(async () => {
        handled = backs.at(-1)?.({} as never);
    });
    await sheetGone();
    return handled;
};

const offer = (eligible: boolean) =>
    mockGql('GetTrialOffer', {
        userBilling: {
            __typename: 'UserBilling',
            entitlementExpiresAt: null,
            trialOffer: { __typename: 'TrialOffer', eligible, days: 30, endsAt: null },
        },
    });
const plan = (tier: 'individual' | 'free' | null) =>
    useSubscriptionStore.setState({ serverTier: tier, lastKnownTier: null, tier: null, serverPaid: null, trialOffer: null, trialEndsAt: null, trialUsedAt: null, aiOff: false });

async function open(row?: string, again = false) {
    if (row) await setSetting('onboarding_step', row);
    beginSetup('user-1', again);
    await render(
        <GestureHandlerRootView>
            <SetupHost />
        </GestureHandlerRootView>,
    );
}

/** The onboarding stages the server was told. */
const stages: unknown[] = [];

jest.spyOn(AppScheduler, 'trigger').mockResolvedValue(undefined as never);

jest.setTimeout(30_000);
beforeAll(initI18nEn);
beforeEach(() => {
    reportTabBarTop(83, 1334);
    go('/logged-in/app_container/world');
    jest.mocked(useSegments).mockImplementation((() => mockRoute((s) => s.segments)) as never);
    jest.mocked(useFocusEffect).mockImplementation((effect) => React.useEffect(effect, [effect]));
    jest.mocked(router.navigate).mockImplementation(go);
    jest.mocked(router.replace).mockImplementation(go);
    jest.mocked(router.push).mockReset().mockImplementation(go);
    __resetPendingNotificationRouteForTests();
    jest.mocked(flushPendingNotificationHours).mockClear();
    useAppSheet.setState({ sheet: null, closing: false });
    useUserStore.setState({ userId: null, userPersona: null, isLoading: false, lastFetchedAt: null });
    jest.mocked(startOnboardingBackgroundWork).mockClear();
    plan('individual');
    stages.length = 0;
    server.use(
        offer(true),
        mockGql('AdvanceOnboardingStage', (v) => {
            stages.push(v.stage);
            return { advanceOnboardingStage: { ...personaFor(Date.now(), { userId: 'user-1' }), onboardingStage: v.stage } };
        }),
    );
});
afterEach(async () => {
    await act(async () => endSetup());
    await cleanup();
    await settleWrites();
    backs.length = 0;
});

it('with Mera AI: each question in order, each opening its screen and sheet', async () => {
    await open();
    await on('live');
    expect(tab()).toBe('world');
    dots(1, 6);
    await pass();
    await on('trust');
    expect(tab()).toBe('world');
    await pass();
    await on('follow');
    await waitFor(() => expect(sheet()).toBe('follow'));
    expect(tab()).toBe('stories');
    await pass();
    await screen.findByTestId('fake-trial');
    await press('fake-trial-continue');
    await on('facts');
    await waitFor(() => expect(sheet()).toBe('fact'));
    expect(tab()).toBe('feed');
    dots(4, 6);
    await pass();
    await on('notifications');
    await waitFor(() => expect(tab()).toBe('you/notifications'));
    dots(6, 6);
    const pop = jest.spyOn(navigation, 'popTab');
    await pass();
    await screen.findByTestId('fake-ending');
    expect(pop).toHaveBeenCalledWith('you');
    pop.mockRestore();
    // One handler for the whole run, so a later handler always answers first.
    expect(backs).toHaveLength(1);
});

it.each([true, false])('without Mera AI (free days on offer: %s): the Mera AI page still shows, then no facts, four dots', async (eligible) => {
    plan('free');
    server.use(offer(eligible));
    await open('follow');
    await on('follow');
    dots(3, eligible ? 6 : 4);
    await pass();
    await screen.findByTestId('fake-trial');
    await press('fake-trial-continue');
    await on('notifications');
    dots(4, 4);
    await pass();
    await screen.findByTestId('fake-ending');
});

it('Continue asks once, an add changes the words, one and more, then Continue goes on at once', async () => {
    await open('follow');
    await on('follow');
    await waitFor(() => expect(sheet()).toBe('follow'));
    await press();
    expect(line()).toBe(words('onboarding.v2.card.skipStories'));
    await act(async () => void (await trackStory({ articleId: 'a1', title: 'Port strike', originSurface: 'chat', topicText: 'Port strike' })));
    await waitFor(() => expect(line()).toBe(words('onboarding.v2.card.storiesFollowed', { count: 1 })));
    await act(async () => void (await trackStory({ articleId: 'a2', title: 'Ferry fire', originSurface: 'chat', topicText: 'Ferry fire' })));
    await waitFor(() => expect(line()).toBe(words('onboarding.v2.card.storiesFollowed', { count: 2 })));
    await press();
    await screen.findByTestId('fake-trial');
});

it('coming back to a question starts at the question, and Back goes one at a time to the language screen', async () => {
    await open('follow');
    await on('follow');
    await press();
    expect(await back()).toBe(true);
    await on('trust');
    await press();
    expect(await back()).toBe(true);
    await on('live');
    await pass();
    await on('trust');
    expect(await back()).toBe(true);
    await on('live');
    expect(await back()).toBe(true);
    expect(router.push).toHaveBeenLastCalledWith('/logged-in/preferences/language');
    // Over the language screen nothing is drawn, and its own Back answers.
    expect(screen.queryByTestId('setup-card')).toBeNull();
    expect(await back()).toBe(false);
});

it('holds no restart over the language screen, so its Restart is not dropped', async () => {
    await open('live');
    await on('live');
    await waitFor(() => expect(activeHolds()).toContain('setup'));
    await back();
    expect(activeHolds()).not.toContain('setup');
    await act(async () => go('/logged-in/app_container/world'));
    expect(activeHolds()).toContain('setup');
});

it('goes on when a closing sheet never reports that it is gone', async () => {
    await open('follow');
    await waitFor(() => expect(sheet()).toBe('follow'));
    for (const _ of [1, 2]) {
        await settle();
        await fireEvent.press(screen.getByTestId('setup-continue'));
    }
    await screen.findByTestId('fake-trial', {}, { timeout: 5000 });
    expect(sheet()).toBeNull();
});

it('an accepted Try leads to Profile even while the plan still reads Free', async () => {
    plan('free');
    await open('trial');
    await screen.findByTestId('fake-trial');
    await press('fake-trial-try');
    // Starting does not move the page on.
    expect(screen.getByTestId('fake-trial')).toBeTruthy();
    await press('fake-trial-continue');
    await on('facts');
    await settle();
    expect(line()).toBe(words(ASK.facts));
});

it('Mera AI switched off passes the facts, even after a start on that page', async () => {
    await open('trial');
    await screen.findByTestId('fake-trial');
    await press('fake-trial-try');
    await act(async () => useSubscriptionStore.setState({ aiOff: true }));
    await press('fake-trial-continue');
    await on('notifications');
});

it('a reader who started the free days there still sees the Mera AI page', async () => {
    await writeTrialStartedHere();
    await open('follow');
    await on('follow');
    await pass();
    await screen.findByTestId('fake-trial');
});

it('the Mera AI page saying twice that it is done goes on by one question', async () => {
    plan('individual');
    await open('trial');
    await screen.findByTestId('fake-trial');
    const done = mockTrialDone.current!;
    await act(async () => done());
    await on('facts');
    await settle();
    await act(async () => done());
    await sheetGone();
    await settle();
    expect(line()).toBe(words(ASK.facts));
});

it.each([
    ['Continue, with Mera AI', 'individual', 'fake-trial-continue', 'fact', 'feed'],
    ['Continue without Mera AI', 'free', 'fake-trial-continue', null, 'you/notifications'],
    ['Back', 'individual', 'fake-trial-back', 'follow', 'stories'],
] as const)('%s: the Mera AI page stays up until the next screen and its sheet are there', async (_what, tier, button, opens, under) => {
    plan(tier);
    await open('trial');
    await screen.findByTestId('fake-trial');
    await press(button);
    expect(screen.getByTestId('fake-trial')).toBeTruthy();
    expect(screen.queryByTestId('setup-card')).toBeNull();
    await waitFor(() => expect(tab()).toBe(under));
    await waitFor(() => expect(sheet()).toBe(opens));
    expect(screen.getByTestId('fake-trial')).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId('fake-trial')).toBeNull(), { timeout: 3000 });
});

it('Back on the trial page and an edge swipe go one question back', async () => {
    await open('trial');
    await screen.findByTestId('fake-trial');
    await press('fake-trial-back');
    await on('follow');
    await settle();
    await act(async () => fireGestureHandler(getByGestureTestId('setup-edge-swipe'), [{ translationX: 0 }, { translationX: 100 }]));
    await sheetGone();
    await on('trust');
});

describe('the card’s Back', () => {
    const card = () => screen.queryByTestId('setup-back');

    it('is on every question but the first, and one press moves one question, even tapped twice', async () => {
        await open('notifications');
        await on('notifications');
        expect(card()).toBeTruthy();
        await press('setup-back');
        await on('facts');
        await press('setup-back');
        // Mera AI's page has its own.
        await screen.findByTestId('fake-trial');
        expect(card()).toBeNull();
        await press('fake-trial-back');
        await on('follow');
        await settle();
        await fireEvent.press(card()!);
        await fireEvent.press(card()!);
        await sheetGone();
        await on('trust');
        await press('setup-back');
        await on('live');
        expect(card()).toBeNull();
        expect(router.push).not.toHaveBeenCalledWith('/logged-in/preferences/language');
    });

    it('closes the sheet first, and works at "are you sure"', async () => {
        await open('follow');
        await waitFor(() => expect(sheet()).toBe('follow'));
        await press();
        expect(line()).toBe(words('onboarding.v2.card.skipStories'));
        await settle();
        await fireEvent.press(card()!);
        expect(useAppSheet.getState().closing).toBe(true);
        expect(line()).toBe(words('onboarding.v2.card.skipStories'));
        await sheetGone();
        await on('trust');
    });

    it('keeps what was added: the card is green with its count, Continue goes on at once, and no bubble', async () => {
        await trackStory({ articleId: 'a1', title: 'Port strike', originSurface: 'chat', topicText: 'Port strike' });
        await open('notifications');
        await on('notifications');
        await press('setup-back');
        await on('facts');
        await press('setup-back');
        await screen.findByTestId('fake-trial');
        await press('fake-trial-back');
        await waitFor(() => expect(line()).toBe(words('onboarding.v2.card.storiesFollowed', { count: 1 })));
        expect(screen.getByTestId('setup-card-check', { includeHiddenElements: true })).toBeTruthy();
        expect(sheet()).toBeNull();
        expect(screen.queryByTestId('setup-bubble', { includeHiddenElements: true })).toBeNull();
        await press();
        await screen.findByTestId('fake-trial');
    });
});

it('a double tap moves one question', async () => {
    await open('live');
    await on('live');
    await press();
    await settle();
    await fireEvent.press(screen.getByTestId('setup-continue'));
    await fireEvent.press(screen.getByTestId('setup-continue'));
    await on('trust');
});

it.each([
    ['no row', undefined, 'live'],
    ['an unknown row', 'junk', 'live'],
    ['the old stories page', 'explorePage', 'follow'],
    ['the old reminder lead-in', 'profilePage', 'notifications'],
] as const)('%s opens %s on the right question', async (_what, row, step) => {
    await open(row);
    await on(step);
});

it('writes the question on every move', async () => {
    await open();
    await on('live');
    await pass();
    await on('trust');
    await waitFor(async () => expect(await getSetting('onboarding_step')).toBe('trust'));
});

it('shows the mark and no card until the tab bar has reported its place, or a second has passed', async () => {
    reportTabBarTop(0, 1);
    await open();
    expect(screen.getByTestId('setup-loading')).toBeTruthy();
    expect(screen.queryByTestId('setup-card')).toBeNull();
    await on('live');
    expect(screen.queryByTestId('setup-loading')).toBeNull();
});

it('a plan not read for 5 s passes the facts', async () => {
    plan(null);
    server.use(mockGql('GetTrialOffer', { userBilling: null }));
    await open('facts');
    await on('facts');
    expect(sheet()).toBeNull();
    await waitFor(() => expect(line()).toBe(words(ASK.notifications)), { timeout: 8000 });
});

it('a sheet pulled down stays down', async () => {
    await open('follow');
    await waitFor(() => expect(sheet()).toBe('follow'));
    await act(async () => clearAppSheet());
    await settle();
    expect(sheet()).toBeNull();
});

it.each([
    ['individual', 'feed'],
    ['free', 'world'],
] as const)('the finish on %s: done, the row gone, the hours sent, on %s, setup off', async (tier, where) => {
    plan(tier);
    server.use(offer(false));
    await savePendingNotificationHours([8]);
    await open('ending');
    await screen.findByTestId('fake-ending');
    expect(await back()).toBe(true);
    expect(screen.getByTestId('fake-ending')).toBeTruthy();
    await press('fake-ending');
    await waitFor(() => expect(isSetupOn()).toBe(false), { timeout: 8000 });
    expect(await isOnboardingDone()).toBe(true);
    expect(await getSetting('onboarding_step')).toBeNull();
    // New to the app, so What's new has nothing to tell them.
    expect(await getSetting('whats_new_seen')).toBe('1.5.3');
    // Seen through, so the tour is not offered again.
    expect(await getSetting('fresh_start')).toBe('done');
    await waitFor(() => expect(flushPendingNotificationHours).toHaveBeenCalledWith(expect.any(String)));
    expect(tab()).toBe(where);
    await waitFor(() => expect(stages).toEqual(['FINISHED']));
    // From here on a notification tap opens at once.
    expect(isStartupGatePassed()).toBe(true);
    expect(router.push).not.toHaveBeenCalled();
});

const ARTICLE = { pathname: '/logged-in/article-detail', params: { articleId: 'a9' } } as const;

it.each([['the first setup', false], ['a second run', true]])('a notification tapped during %s opens once, after setup has gone', async (_run, again) => {
    const setupUp: boolean[] = [];
    jest.mocked(router.push).mockImplementation((href) => {
        setupUp.push(isSetupOn());
        go(href);
    });
    if (again) markStartupGatePassed();
    await open('ending', again);
    await screen.findByTestId('fake-ending');
    await act(async () => stashPendingNotificationRoute(ARTICLE, 'user-1'));
    await wait(300);
    expect(isStartupGatePassed()).toBe(again);
    expect(router.push).not.toHaveBeenCalled();
    await press('fake-ending');
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(ARTICLE), { timeout: 8000 });
    await wait(2500);
    expect(setupUp).toEqual([false]);
    expect(await getSetting('pending_notification_route')).toBeNull();
});

it('a first setup just finished is followed by neither the tour offer nor What is new', async () => {
    // An account from before the release, on a new phone.
    useFakeClock(Date.UTC(2026, 11, 28, 9), { advanceTimers: true });
    await signInFixtureAccount();
    jest.useRealTimers();
    const blocked = jest.spyOn(consent, 'consentBlocksFeedbackRequest').mockResolvedValue(false);
    await setSetting('fresh_start', 'asked');
    __resetWhatsNewHostForTests();
    setCurrentPathname('/logged-in/app_container/feed');
    setAppState('active');
    await render(<WhatsNewHost />);
    await open('ending');
    await screen.findByTestId('fake-ending');
    await press('fake-ending');
    await waitFor(() => expect(isStartupGatePassed()).toBe(true), { timeout: 8000 });
    await wait(4000);
    // It did look.
    expect(blocked).toHaveBeenCalled();
    expect(useOpenUpdateNotes.getState().open).toBe(false);
    blocked.mockRestore();
    await act(async () => void (await authClient.signOut()));
});

it('a wipe ends setup', async () => {
    await open();
    await on('live');
    await act(async () => platform('test').resetHostState!());
    expect(isSetupOn()).toBe(false);
    expect(screen.queryByTestId('setup-card')).toBeNull();
});

it('over a whole walk, no logger call holds a typed place, story or fact', async () => {
    const spies = (['debug', 'info', 'warn', 'error', 'captureException', 'captureMessage', 'addBreadcrumb'] as const)
        .filter((name) => typeof (logger as unknown as Record<string, unknown>)[name] === 'function')
        .map((name) => jest.spyOn(logger, name as 'info'));
    await open();
    await on('live');
    await act(async () => {
        await saveOnboardingCountry('NL');
        await writeHomeTown({ countryCode: 'NL', region: null, city: 'Markertown', normalized: 'markertown' });
        await addFact('Keeps markerbees');
    });
    await waitFor(() => expect(line()).toBe(words('onboarding.v2.card.placesAdded', { count: 1 })));
    await press();
    await on('trust');
    await pass();
    await on('follow');
    await act(async () => void (await trackStory({ articleId: 'a1', title: 'Markerstory', originSurface: 'chat', topicText: 'Markerstory' })));
    await press();
    await screen.findByTestId('fake-trial');
    await press('fake-trial-continue');
    await waitFor(() => expect(line()).toBe(words('onboarding.v2.card.factsAdded', { count: 1 })));
    await press();
    await on('feed');
    await press();
    await on('notifications');
    await pass();
    await press('fake-ending');
    await waitFor(() => expect(isSetupOn()).toBe(false), { timeout: 8000 });
    const said = JSON.stringify(spies.flatMap((s) => s.mock.calls), (_k, v) => (v instanceof Error ? `${v.message} ${v.stack}` : v));
    expect(said).not.toMatch(/marker/i);
    spies.forEach((s) => s.mockRestore());
});

it('with a time saved, Continue goes on without asking', async () => {
    await savePendingNotificationHours([8]);
    await open('notifications');
    await waitFor(() => expect(line()).toBe(words('onboarding.v2.card.timesAdded', { count: 1 })));
    await press();
    await waitFor(async () => expect(await getSetting('onboarding_step')).not.toBe('notifications'));
});

describe('a second run', () => {
    const pub = (id: string) => ({ publisherId: id, rawName: `Paper ${id}` }) as FollowablePublication;
    const follow = (articleId: string, title: string) => trackStory({ articleId, title, originSurface: 'chat', topicText: title });
    const reminder = (on: boolean) =>
        server.use(
            mockGql('GetUserPersona', () => ({
                userPersonaByUserId: personaFor(Date.now(), { userId: 'user-1', notificationsEnabled: on, preferredNotificationWindow: [8] }),
            })),
        );
    const left = async () => {
        await waitFor(() => expect(isSetupOn()).toBe(false), { timeout: 8000 });
        expect(await getSetting('onboarding_step')).toBeNull();
        // Not seen through: the tour can still be offered.
        expect(await getSetting('fresh_start')).toBeNull();
    };

    it('asks no "are you sure", starts no background work, and marks the tour done at the end', async () => {
        await open(undefined, true);
        await on('live');
        await press();
        await on('trust');
        expect(startOnboardingBackgroundWork).not.toHaveBeenCalled();
        await act(async () => endSetup());
        await open('ending', true);
        await screen.findByTestId('fake-ending');
        await press('fake-ending');
        await waitFor(() => expect(isSetupOn()).toBe(false), { timeout: 8000 });
        expect(await getSetting('whats_new_seen')).toBeNull();
        expect(await getSetting('fresh_start')).toBe('done');
        // The server knows this reader finished setup once; a second run is not its business.
        await waitFor(() => expect(flushPendingNotificationHours).toHaveBeenCalled());
        await wait(200);
        expect(stages).toEqual([]);
        // Nothing was waiting, so nothing opens.
        expect(router.push).not.toHaveBeenCalled();
    });

    it.each([
        ['live', 'placesAdded', 'trust', () => saveOnboardingCountry('NL'), () => addPlacePage({ countryCode: 'NL', region: 'Utrecht', city: 'Utrecht', normalized: 'utrecht' })],
        ['trust', 'publicationsAdded', 'follow', () => addPublicationTab(pub('p1')), () => addPublicationTab(pub('p2'))],
        ['follow', 'storiesFollowed', null, () => follow('a1', 'Port strike'), () => follow('a2', 'Rail talks')],
        ['facts', 'factsAdded', 'feed', () => addFact('Lives in Utrecht'), () => addFact('Keeps bees')],
    ] as const)('%s asks its question although the reader has an answer, until one more is added', async (step, said, next, had, add) => {
        await act(async () => void (await had()));
        await open(step, true);
        await on(step);
        await wait(300);
        expect(line()).toBe(words(ASK[step]));
        expect(screen.queryByTestId('setup-card-check', { includeHiddenElements: true })).toBeNull();

        await act(async () => void (await add()));
        // Only what this run added is counted.
        await waitFor(() => expect(line()).toBe(words(`onboarding.v2.card.${said}`, { count: 1 })));
        await press();
        if (next) await on(next);
        else await screen.findByTestId('fake-trial');
        // Come back to, the answer of this run still shows.
        await press(next ? 'setup-back' : 'fake-trial-back');
        await waitFor(() => expect(line()).toBe(words(`onboarding.v2.card.${said}`, { count: 1 })));
    });

    it('with an answer there already, Continue goes on at once', async () => {
        await saveOnboardingCountry('NL');
        await open(undefined, true);
        await on('live');
        await press();
        await on('trust');
    });

    it('a first run taken up after a restart still shows what was added before it', async () => {
        await saveOnboardingCountry('NL');
        await open('live');
        await waitFor(() => expect(line()).toBe(words('onboarding.v2.card.placesAdded', { count: 1 })));
    });

    it.each([
        [true, 'fake-ending'],
        [false, 'setup-card'],
    ])('with the reminder already on (%s), what follows the Feed is %s', async (on_, next) => {
        reminder(on_);
        await addFact('Lives in Utrecht');
        await open('feed', true);
        await on('feed');
        await waitFor(() => expect(useUserStore.getState().userPersona).toBeTruthy());
        // A question this run passes over has no dot.
        dots(5, on_ ? 5 : 6);
        await press();
        if (on_) await screen.findByTestId(next);
        else await on('notifications');
    });

    it('the x closes the sheet and leaves, sending the picked hours', async () => {
        await savePendingNotificationHours([8]);
        await open('follow', true);
        await on('follow');
        await waitFor(() => expect(sheet()).toBe('follow'));
        await press('setup-leave');
        await left();
        expect(sheet()).toBeNull();
        expect(tab()).toBe('feed');
        await waitFor(() => expect(flushPendingNotificationHours).toHaveBeenCalled());
        await wait(200);
        expect(stages).toEqual([]);
        // Nothing was waiting, so nothing opens.
        expect(router.push).not.toHaveBeenCalled();
    });

    it('the x still leaves when the sheet never says it is gone, or the landing throws', async () => {
        jest.mocked(router.replace).mockImplementationOnce(() => {
            throw new Error('no route');
        });
        await open('follow', true);
        await on('follow');
        await waitFor(() => expect(sheet()).toBe('follow'));
        await settle();
        await fireEvent.press(screen.getByTestId('setup-leave'));
        // A follow that lands now closes the sheet with a call of its own.
        await act(async () => closeAppSheetThen(() => undefined));
        await left();
    });

    it('with Mera AI switched off on a plan, the dots count what turning it on would add', async () => {
        useSubscriptionStore.setState({ aiOff: true });
        await open('follow', true);
        await on('follow');
        dots(3, 6);
    });

    it('the x on the reminder leaves no Notifications screen behind', async () => {
        const pop = jest.spyOn(navigation, 'popTab');
        await open('notifications', true);
        await on('notifications');
        await waitFor(() => expect(tab()).toBe('you/notifications'));
        await press('setup-leave');
        await left();
        expect(pop).toHaveBeenCalledWith('you');
        pop.mockRestore();
    });

    it('the Mera AI page can leave too, to Explore with Mera AI off', async () => {
        plan('free');
        await open('trial', true);
        await screen.findByTestId('fake-trial');
        await press('fake-trial-leave');
        await left();
        expect(tab()).toBe('world');
    });

    it('Back on the first question leaves instead of opening the languages', async () => {
        jest.mocked(router.push).mockClear();
        await open(undefined, true);
        await on('live');
        expect(await back()).toBe(true);
        await left();
        expect(router.push).not.toHaveBeenCalled();
    });

    it('a first run has no x', async () => {
        await open('trial');
        await screen.findByTestId('fake-trial');
        expect(screen.queryByTestId('fake-trial-leave')).toBeNull();
        await press('fake-trial-back');
        await on('follow');
        expect(screen.queryByTestId('setup-leave')).toBeNull();
    });
});
