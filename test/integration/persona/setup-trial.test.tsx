// Setup's optional trial page, through the real flow: who sees it, what its two buttons do, and the live
// count. Real: the flow, the offer read (mock backend), the stores and the step row on the in-memory
// database. Faked: the trial start itself, the model and the reminder page.
import React from 'react';
import * as ReactNative from 'react-native';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import OnboardingFlow, { TAP_LOCK_MS } from '@/components/custom/onboarding/OnboardingFlow';
import { writeOnboardingStep } from '@/components/custom/onboarding/flow/deps';
import { land } from '@/components/custom/onboarding/onboarding-landing';
import { usePendingPageStore } from '@/components/custom/nav/navigate-to-page';
import { followOnboardingStory } from '@/lib/onboarding-data/answers';
import { getSetting } from '@/lib/database/services/setting-service';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { toastManager } from '@/lib/toast-manager';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { startTrial } from '@/lib/subscription/trial';
import { graphql, initI18nEn, mockGql, server } from '@/test/helpers';
import { settleWrites } from '@/test/integration/data/services/persona/support';

jest.mock('react-native-keyboard-controller', () => require('react-native-keyboard-controller/jest'));
jest.mock('react-native/Libraries/Modal/Modal', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/custom/MeraLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/custom/auth/LaunchLogo', () => ({ __esModule: true, default: () => null }));
jest.mock('@/lib/onboarding-data/background', () => ({
    startOnboardingBackgroundWork: jest.fn(),
    kickOnboardingFeedSync: jest.fn(),
    releaseCountryRowAfterSweep: jest.fn(async () => undefined),
}));
jest.mock('@/components/custom/onboarding/flow/deps', () => ({
    ...jest.requireActual('@/components/custom/onboarding/flow/deps'),
    warmOnboardingModels: jest.fn(),
    warmWorldStories: jest.fn(),
}));
jest.mock('@/components/custom/onboarding/steps/NotificationsStep', () => ({
    __esModule: true,
    default: () => {
        const { Text: T } = jest.requireActual('react-native');
        return <T testID="page-notifications">hours</T>;
    },
}));
jest.mock('@/lib/subscription/trial', () => ({ ...jest.requireActual('@/lib/subscription/trial'), startTrial: jest.fn() }));

const start = jest.mocked(startTrial);
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, TAP_LOCK_MS + 20)));
const press = async (id: string) => {
    await settle();
    const el = await screen.findByTestId(id);
    await act(async () => void fireEvent.press(el));
};
const offer = (eligible: boolean, paid = false) =>
    mockGql('GetTrialOffer', {
        userBilling: {
            __typename: 'UserBilling',
            entitlementExpiresAt: paid ? '2027-06-01T00:00:00.000Z' : null,
            trialOffer: { __typename: 'TrialOffer', eligible, days: 30, endsAt: null },
        },
    });
const count = (n: number) => mockGql('GetRecentArticleCount', { recentArticleCount: n });

/** Opens setup on a stored step, as after a relaunch. */
async function openAt(step: 'trial' | 'notifications') {
    await writeOnboardingStep(step);
    await render(
        <GestureHandlerRootView>
            <OnboardingFlow userId="user-1" onComplete={jest.fn()} />
        </GestureHandlerRootView>,
    );
}
const onTrial = () => screen.findByTestId('onboarding-trial');
const onReminder = () => screen.findByTestId('page-notifications');

jest.setTimeout(30000);
beforeAll(initI18nEn);
beforeEach(() => {
    start.mockReset();
    useSubscriptionStore.setState({ serverTier: 'free', tier: null, serverPaid: null, trialOffer: null, trialEndsAt: null, trialUsedAt: null });
    server.use(offer(true), count(152843));
    usePendingPageStore.setState({ request: null });
});
afterEach(async () => {
    cleanup();
    await act(async () => {});
    await settleWrites();
});

it('a reader who can have the trial sees it, with the live count, and can go on without it', async () => {
    await openAt('trial');
    await onTrial();
    expect((await screen.findByTestId('setup-trial-count')).props.children).toBe('152,843');
    for (const id of ['setup-trial-published', 'setup-trial-row-news', 'setup-trial-row-ai', 'setup-trial-try']) expect(screen.getByTestId(id)).toBeTruthy();
    await press('setup-trial-continue');
    await onReminder();
    expect(start).not.toHaveBeenCalled();

    // Back from the reminder returns to it: going on without it refuses nothing.
    await press('onboarding-back');
    await onTrial();
});

it('says no number when the count does not load', async () => {
    const toast = jest.spyOn(toastManager, 'showNetworkError').mockImplementation(() => {});
    let answered = 0;
    server.use(graphql.operation(({ operationName }) => (operationName === 'GetRecentArticleCount' ? (answered++, Response.error()) : undefined)));
    await openAt('trial');
    await onTrial();
    // Past the link's own retries, so "no number" is the answer and not the wait.
    await waitFor(() => expect(answered).toBeGreaterThan(0));
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 3000)));
    expect(screen.getByTestId('setup-trial-published')).toBeTruthy();
    expect(screen.queryByTestId('setup-trial-count')).toBeNull();
    expect(toast).not.toHaveBeenCalled();
    toast.mockRestore();
});

it.each([
    ['has had the trial', () => server.use(offer(false))],
    ['has a plan', () => (server.use(offer(false, true)), useSubscriptionStore.setState({ serverTier: 'individual' }))],
    ['gets no answer about plans', () => server.use(mockGql('GetTrialOffer', { userBilling: null }))],
])('a reader who %s goes straight on to the reminder', async (_who, arrange) => {
    arrange();
    await openAt('trial');
    await onReminder();
    expect(screen.queryByTestId('onboarding-trial')).toBeNull();
});

it('Try starts the trial once and goes on in setup', async () => {
    let done!: (r: 'started') => void;
    start.mockReturnValue(new Promise((resolve) => (done = resolve)));
    await openAt('trial');
    await press('setup-trial-try');
    await press('setup-trial-try');
    expect(start).toHaveBeenCalledTimes(1);
    await act(async () => done('started'));
    await onReminder();
    expect(await getSetting('onboarding_step')).toBe('notifications');
});

it.each([
    ['offline', true],
    ['failed', true],
    ['used', false],
] as const)('a start that answers %s says so and the reader can still go on', async (result, tryStays) => {
    start.mockImplementation(async () => {
        if (result === 'used') useSubscriptionStore.setState((s) => ({ trialOffer: { ...s.trialOffer!, eligible: false } }));
        return result;
    });
    await openAt('trial');
    await press('setup-trial-try');
    await screen.findByTestId('setup-trial-notice');
    expect(screen.getByTestId('onboarding-trial')).toBeTruthy();
    expect(screen.queryByTestId('setup-trial-try') !== null).toBe(tryStays);
    await press('setup-trial-continue');
    await onReminder();
});

/** The page setup's end asks for, past the Feed route: null leaves the reader on the Feed's first page. */
const landsOn = async () => {
    usePendingPageStore.setState({ request: null });
    await land();
    return usePendingPageStore.getState().request?.page ?? null;
};

describe('where setup ends', () => {
    const goOnWithout = async () => {
        await openAt('trial');
        await press('setup-trial-continue');
        await onReminder();
        // Killed on the reminder and opened again.
        cleanup();
        await openAt('notifications');
        await onReminder();
    };

    it('is Explore after "Continue without Mera AI", across a relaunch, and only once', async () => {
        await goOnWithout();
        expect(await landsOn()).toBe('world');
        expect(await landsOn()).toBeNull();
    });

    it('is as with a plan for a reader who got one after all', async () => {
        await goOnWithout();
        useSubscriptionStore.setState({ serverTier: 'individual', serverPaid: true });
        expect(await landsOn()).toBe('profile');
    });

    it('is as before for a reader who never saw the trial page', async () => {
        server.use(offer(false));
        await openAt('trial');
        await onReminder();
        expect(await landsOn()).toBeNull();
    });
});

const onStoriesPage = () => screen.findByTestId('setup-real-page');
const tree = (id: string) => screen.getByTestId(id, { includeHiddenElements: true });

it('a reader with a plan never sees it, whatever the offer says', async () => {
    useSubscriptionStore.setState({ serverTier: 'individual', serverPaid: true });
    server.use(offer(true, true));
    await openAt('trial');
    await onReminder();
});

it('a start that lands after the reader went back moves nothing', async () => {
    let done!: (r: 'started') => void;
    start.mockReturnValue(new Promise((resolve) => (done = resolve)));
    await writeOnboardingStep('trial');
    await followOnboardingStory({ label: 'Chess', searchText: 'Chess' });
    await openAt('trial');
    await press('setup-trial-try');
    await press('onboarding-back');
    await onStoriesPage();
    await act(async () => done('started'));
    expect(screen.getByTestId('setup-real-page')).toBeTruthy();
    expect(screen.queryByTestId('page-notifications')).toBeNull();
});

it('a count that answers after the reader moved on is there on the way back', async () => {
    let answer!: () => void;
    const held = new Promise<void>((resolve) => (answer = resolve));
    server.use(graphql.operation(async ({ operationName }) => (operationName === 'GetRecentArticleCount' ? (await held, undefined) : undefined)));
    await openAt('trial');
    await press('setup-trial-continue');
    await onReminder();
    await act(async () => answer());
    await press('onboarding-back');
    expect(await screen.findByTestId('setup-trial-count')).toBeTruthy();
});

/** The offer says eligible but no plan has answered yet. */
const planUnknown = () => useSubscriptionStore.setState({ serverTier: null, lastKnownTier: null, tier: null });

it('after a relaunch it waits for the plan instead of skipping the page', async () => {
    planUnknown();
    await openAt('trial');
    await onTrial();
    await settle();
    expect(screen.queryByTestId('page-notifications')).toBeNull();
    await act(async () => useSubscriptionStore.setState({ serverTier: 'free' }));
    expect(await screen.findByTestId('setup-trial-try')).toBeTruthy();
});

it('goes on to the reminder when the plan is still unknown after 5 seconds', async () => {
    planUnknown();
    await openAt('trial');
    await onTrial();
    expect(await screen.findByTestId('page-notifications', {}, { timeout: 7000 })).toBeTruthy();
});

it('goes on by itself when a start that ran out of time succeeds', async () => {
    start.mockResolvedValue('offline');
    await openAt('trial');
    await press('setup-trial-try');
    await screen.findByTestId('setup-trial-notice');
    await act(async () => useSubscriptionStore.setState({ serverTier: 'individual' }));
    await onReminder();
});

it('pills and lines sit on the reading side in a layout that is already right to left', async () => {
    const was = ReactNative.I18nManager.isRTL;
    ReactNative.I18nManager.isRTL = true;
    useAppLanguageStore.setState({ appLanguage: 'ar' });
    await openAt('trial');
    await onTrial();
    expect(tree('setup-trial-pill-news')).toHaveStyle({ alignSelf: 'flex-start' });
    ReactNative.I18nManager.isRTL = was;
    useAppLanguageStore.setState({ appLanguage: 'en' });
});

it('keeps the small layout up to 800 pt', async () => {
    const size = jest.spyOn(require('react-native/Libraries/Utilities/useWindowDimensions'), 'default' as never).mockReturnValue({ width: 360, height: 740, scale: 3, fontScale: 1 } as never);
    await openAt('trial');
    await onTrial();
    expect(tree('setup-trial-field')).toHaveStyle({ height: 366 });
    size.mockRestore();
});

it('with more than a screen of text the picture shrinks and both buttons stay outside the scroll', async () => {
    await openAt('trial');
    await onTrial();
    const scroll = screen.getByTestId('onboarding-trial');
    expect(within(scroll).queryByTestId('setup-trial-try')).toBeNull();
    expect(within(scroll).queryByTestId('setup-trial-continue')).toBeNull();
    expect(screen.getByTestId('setup-trial-continue')).toBeTruthy();
    // Nor does the way back ride up under the status bar.
    expect(within(scroll).queryByTestId('onboarding-back')).toBeNull();
    expect(screen.getByTestId('onboarding-back')).toBeTruthy();
    await fireEvent(scroll, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 500 } } });
    await fireEvent(scroll, 'contentSizeChange', 390, 900);
    expect(tree('setup-trial-field')).toHaveStyle({ height: 300 });
});

it('a screen reader gets each figure and its line as one stop, and no picture', async () => {
    await openAt('trial');
    await onTrial();
    await screen.findByTestId('setup-trial-count');
    for (const id of ['setup-trial-figure', 'setup-trial-row-news', 'setup-trial-row-ai']) expect(tree(id).props.accessible).toBe(true);
    for (const id of ['setup-trial-field', 'setup-trial-news', 'setup-trial-ai']) {
        expect(tree(id).props.accessibilityElementsHidden).toBe(true);
        expect(tree(id).props.importantForAccessibility).toBe('no-hide-descendants');
    }
});
