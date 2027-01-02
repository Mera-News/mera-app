// Setup's Feed question, shown once the reader has a fact: the real host and card over the real For you pages
// (TabPages, the Feed list, its first-run scene), stored rows and stores. Faked: the router (a segments store),
// Profile, the reminder's screen (not mounted) and the background work.
import React from 'react';
import { BackHandler, StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import i18next from 'i18next';
import { create } from 'zustand';

import { FeedPages } from '@/components/custom/feed/FeedPages';
import SetupHost, { TAP_LOCK_MS } from '@/components/custom/setup/SetupHost';
import { clearAppSheet, useAppSheet } from '@/components/custom/sheets/sheet-store';
import { startTopicGeneration } from '@/lib/chat-tools/tool-handlers';
import { addFact } from '@/lib/database/services/fact-service';
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import { reportTabBarTop } from '@/lib/navigation/tab-bar';
import { AppScheduler } from '@/lib/scheduler/AppScheduler';
import { finishProcessingRun } from '@/lib/services/first-run';
import { beginSetup, endSetup, reportSetupCardHeight } from '@/lib/setup/setup-store';
import { useDatabaseStore } from '@/lib/stores/database-store';
import { useForYouStore } from '@/lib/stores/for-you-store';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { initI18nEn, mockGql, server } from '@/test/helpers';
import { arrive, HIGH, resetFeedStores, seedComplete, hydrateSuggestions } from '@/test/integration/feed/feed-screen/support';
import { settleWrites } from '@/test/integration/data/services/persona/support';

// The Feed's sort menu; the real spec does not load here.
jest.mock('react-native/Libraries/Modal/Modal', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/custom/onboarding/mark/LoadingMark', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/custom/you/ProfileHub', () => {
    const { View } = jest.requireActual('react-native');
    return { __esModule: true, default: () => <View testID="fake-profile" /> };
});
jest.mock('@/components/custom/onboarding/flow/hot-topics', () => ({ useAppHotTopics: () => ({ rows: [], loading: false }) }));
jest.mock('@/components/custom/onboarding/flow/deps', () => ({
    ...jest.requireActual('@/components/custom/onboarding/flow/deps'),
    warmOnboardingModels: jest.fn(),
}));
jest.mock('@/lib/onboarding-data/background', () => ({ startOnboardingBackgroundWork: jest.fn(), kickOnboardingFeedSync: jest.fn() }));
jest.mock('@/lib/explore/world-pages', () => ({ ...jest.requireActual('@/lib/explore/world-pages'), useWorldPages: () => ({ pages: [], countries: [] }) }));
jest.mock('react-native-keyboard-controller', () => require('react-native-keyboard-controller/jest'));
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
jest.mock('expo-router', () => {
    const Link = ({ children }: { children: React.ReactElement }) => children;
    Link.AppleZoom = Link;
    return {
        ...jest.requireActual('expo-router/react-navigation'),
        Link,
        router: { push: jest.fn(), replace: jest.fn(), navigate: (href: unknown) => mockGo(href), canDismiss: () => false },
        usePathname: () => '/',
        useSegments: () => mockRoute((s) => s.segments),
        useFocusEffect: (cb: () => void) => jest.requireActual('react').useEffect(cb, [cb]),
        useIsFocused: () => mockRoute((s) => s.segments[2] === 'feed'),
        useNavigation: () => ({ getParent: () => undefined, isFocused: () => true, getState: () => ({ index: 0 }) }),
        useRoute: () => ({ key: 'index' }),
    };
});

const mockRoute = create(() => ({ segments: [] as string[] }));
const mockGo = (href: unknown) => {
    const path = typeof href === 'string' ? href : (href as { pathname: string }).pathname;
    mockRoute.setState({ segments: path.split('/').filter(Boolean) });
};
const tab = () => mockRoute.getState().segments.slice(2).join('/');
const words = (key: string, options?: object) => String(i18next.t(key as never, options as never)).replace('{blank}', '').trim();
const line = () => screen.queryByTestId('setup-card-line')?.props.children as string | undefined;
const HIDDEN = { includeHiddenElements: true };
const list = () => screen.getByTestId('feed-list', HIDDEN).props;
const FEED = () => words('onboarding.v2.card.feed');

const backs: Parameters<typeof BackHandler.addEventListener>[1][] = [];
jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, listener) => {
    backs.push(listener);
    return { remove: () => void backs.splice(backs.indexOf(listener), 1) };
});
const trigger = jest.spyOn(AppScheduler, 'trigger').mockResolvedValue('ran' as never);

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, TAP_LOCK_MS + 20)));
const press = async () => {
    await settle();
    await fireEvent.press(screen.getByTestId('setup-continue'));
    if (useAppSheet.getState().closing) await act(async () => clearAppSheet());
};
const back = async () => {
    await settle();
    await act(async () => void backs.at(-1)?.({} as never));
    if (useAppSheet.getState().closing) await act(async () => clearAppSheet());
};
const plan = (tier: 'individual' | 'free' | null) =>
    useSubscriptionStore.setState({ serverTier: tier, lastKnownTier: null, tier: null, serverPaid: null, trialOffer: null, trialEndsAt: null, trialUsedAt: null });

async function open(row: string) {
    await setSetting('onboarding_step', row);
    beginSetup('user-1');
    await render(
        <GestureHandlerRootView>
            <FeedPages />
            <SetupHost />
        </GestureHandlerRootView>,
    );
    await act(async () => useDatabaseStore.getState().setReady(true));
}

jest.setTimeout(30_000);
beforeAll(initI18nEn);
beforeEach(async () => {
    await resetFeedStores();
    reportTabBarTop(83, 1334);
    mockGo('/logged-in/app_container/feed');
    useAppSheet.setState({ sheet: null, closing: false });
    trigger.mockClear();
    plan('individual');
    server.use(mockGql('GetTrialOffer', { userBilling: null }));
});
afterEach(async () => {
    await act(async () => endSetup());
    await cleanup();
    await settleWrites();
    backs.length = 0;
});

it('with a fact: Profile, the Feed, the reminder, and the same way back', async () => {
    await addFact('Keeps bees');
    await open('facts');
    await waitFor(() => expect(line()).toBe(words('onboarding.v2.card.factsAdded', { count: 1 })));
    await press();
    await waitFor(() => expect(line()).toBe(FEED()));
    expect(tab()).toBe('feed');
    expect(screen.getByLabelText(words('onboarding.v2.top.step', { current: 5, total: 6 }))).toBeTruthy();
    // It asks for nothing: the arrow shows where the Feed is, and one tap goes on.
    expect(screen.getByTestId('setup-card-arrow', HIDDEN)).toBeTruthy();
    await waitFor(async () => expect(await getSetting('onboarding_step')).toBe('feed'));
    await press();
    await waitFor(() => expect(line()).toBe(words('onboarding.v2.notify.sentence')));
    await back();
    await waitFor(() => expect(line()).toBe(FEED()));
    await back();
    await waitFor(() => expect(line()).toBe(words('onboarding.v2.card.factsAdded', { count: 1 })));
});

it.each([
    ['no fact', 'individual', false],
    ['no Mera AI', 'free', true],
] as const)('a stored Feed question is passed over with %s, and Back does not open it', async (_what, tier, fact) => {
    if (fact) await addFact('Keeps bees');
    plan(tier);
    await open('feed');
    await waitFor(() => expect(line()).toBe(words('onboarding.v2.notify.sentence')));
    await back();
    // With no Mera AI, back to its page, a full one; else to Profile's question.
    if (tier === 'free') return void expect(await screen.findByTestId('setup-page')).toBeTruthy();
    await waitFor(() => expect(line()).toBeDefined());
    expect(line()).not.toBe(FEED());
    expect(line()).not.toBe(words('onboarding.v2.notify.sentence'));
});

it('a plan still unread passes the Feed after 5 s, and Back does not bounce off it', async () => {
    await addFact('Keeps bees');
    plan(null);
    await open('feed');
    await waitFor(() => expect(line()).toBe(FEED()));
    await waitFor(() => expect(line()).toBe(words('onboarding.v2.notify.sentence')), { timeout: 8000 });
    await back();
    // The Mera AI page, a full one: past the Feed and Profile.
    expect(await screen.findByTestId('setup-page')).toBeTruthy();
});

it('the Feed opens nothing and still scrolls, clear of the card', async () => {
    await seedComplete([['a', HIGH], ['b', HIGH]]);
    await hydrateSuggestions();
    await addFact('Keeps bees');
    await open('feed');
    await waitFor(() => expect(line()).toBe(FEED()));
    await waitFor(() => expect(list().data).toHaveLength(2));
    await act(async () => reportSetupCardHeight(300));
    // The cards answer, what stands round them does not; the list itself is never touched, or it would not scroll.
    expect(StyleSheet.flatten(list().contentContainerStyle).pointerEvents).toBe('auto');
    expect(list().ListHeaderComponentStyle).toEqual({ pointerEvents: 'none' });
    expect(list().ListFooterComponentStyle).toEqual({ pointerEvents: 'none' });
    expect(list().pointerEvents).toBeUndefined();
    expect(list().scrollEnabled).not.toBe(false);
    expect(StyleSheet.flatten(list().contentContainerStyle).paddingBottom).toBeGreaterThan(300);
    expect(screen.getByTestId('feed-pages-body', HIDDEN).props.accessibilityElementsHidden).toBe(true);
    // The header is not part of the list: neither page name leads away.
    await act(async () => void fireEvent.press(screen.getByTestId('page-pill-profile', HIDDEN)));
    expect(screen.getByTestId('feed-pages-pager-panel-feed', HIDDEN).props.pointerEvents).toBe('auto');
    await act(async () => endSetup());
    expect(list().ListHeaderComponentStyle).toEqual({ pointerEvents: 'auto' });
});

it('seconds after the first fact, it says it is finding stories, and the first ones land under setup', async () => {
    // The country's own sync ended before the reader told Mera anything.
    await act(async () => useForYouStore.getState().markProcessingRunFinished());
    await hydrateSuggestions();
    const fact = await addFact('Keeps bees', undefined, undefined, { topicsStatus: 'pending' });
    await startTopicGeneration([{ id: fact.id, statement: fact.statement }]);
    await open('feed');
    await waitFor(() => expect(line()).toBe(FEED()));
    expect(await screen.findByText(words('feed.findingStories'), HIDDEN, { timeout: 5000 })).toBeTruthy();
    // A sync that ends while the topics are still being written finished nothing.
    await act(async () => finishProcessingRun(Date.now()));
    expect(screen.getByText(words('feed.findingStories'), HIDDEN)).toBeTruthy();
    expect(screen.queryByTestId('feed-status-card', HIDDEN)).toBeNull();

    await act(async () => arrive([['a', HIGH]]));
    await waitFor(() => expect(list().data).toHaveLength(1));
    expect(screen.queryByText(words('feed.findingStories'), HIDDEN)).toBeNull();
    expect(line()).toBe(FEED());
});
