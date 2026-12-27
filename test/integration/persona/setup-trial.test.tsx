// Setup's optional trial page, through the real flow: who sees it, what its two buttons do, and the live
// count. Real: the flow, the offer read (mock backend), the stores and the step row on the in-memory
// database. Faked: the trial start itself, the model and the reminder page.
import React from 'react';
import * as ReactNative from 'react-native';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import OnboardingFlow, { TAP_LOCK_MS } from '@/components/custom/onboarding/OnboardingFlow';
import { writeOnboardingStep } from '@/components/custom/onboarding/flow/deps';
import { clearSetupFacts } from '@/components/custom/onboarding/flow/setup-facts-row';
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
jest.mock('@/components/custom/onboarding/steps/SetupFacts', () => ({
    __esModule: true,
    default: () => {
        const { Text: T } = jest.requireActual('react-native');
        return <T testID="page-facts">facts</T>;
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
const offer = (eligible: boolean, paid = false, endsAt: string | null = null) =>
    mockGql('GetTrialOffer', {
        userBilling: {
            __typename: 'UserBilling',
            entitlementExpiresAt: paid ? '2027-06-01T00:00:00.000Z' : null,
            trialOffer: { __typename: 'TrialOffer', eligible, days: 30, endsAt },
        },
    });
const count = (n: number) => mockGql('GetRecentArticleCount', { recentArticleCount: n });

/** Opens setup on a stored step, as after a relaunch. */
async function openAt(step: 'follow' | 'facts' | 'trial' | 'notifications') {
    await writeOnboardingStep(step);
    await render(
        <GestureHandlerRootView>
            <OnboardingFlow userId="user-1" onComplete={jest.fn()} />
        </GestureHandlerRootView>,
    );
}
const onTrial = () => screen.findByTestId('onboarding-trial');
const onReminder = () => screen.findByTestId('page-notifications');
const onFacts = () => screen.findByTestId('page-facts');

jest.setTimeout(30000);
beforeAll(initI18nEn);
beforeEach(async () => {
    await clearSetupFacts();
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
    ['has had the trial', () => server.use(offer(false)), onReminder],
    ['gets no answer about plans', () => server.use(mockGql('GetTrialOffer', { userBilling: null })), onReminder],
])('a reader who %s goes straight on', async (_who, arrange, there) => {
    arrange();
    await openAt('trial');
    await there();
    expect(screen.queryByTestId('onboarding-trial')).toBeNull();
});

it('a Try that starts goes to the facts, not past them', async () => {
    start.mockImplementation(async () => {
        useSubscriptionStore.setState({ serverTier: 'individual' });
        return 'started';
    });
    await openAt('trial');
    await press('setup-trial-try');
    await onFacts();
    // Not a second time: not on Back,
    await press('onboarding-back');
    await settle();
    expect(screen.queryByTestId('onboarding-trial')).toBeNull();
    // nor after a relaunch in the middle of setup.
    await cleanup();
    await act(async () => {});
    await settleWrites();
    await openAt('trial');
    await onFacts();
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
    await waitFor(async () => expect(await getSetting('onboarding_step')).toBe('notifications'));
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

const onStoriesPage = () => screen.findByTestId('setup-real-page');
const tree = (id: string) => screen.getByTestId(id, { includeHiddenElements: true });

/** The page for a reader who has Mera AI already: no offer, one button on to the facts. */
const expectPlanPage = () => {
    expect(screen.getByText('Mera AI is on', { includeHiddenElements: true })).toBeTruthy();
    for (const id of ['setup-trial-try', 'setup-trial-continue']) expect(screen.queryByTestId(id)).toBeNull();
    for (const words of ['Optional', 'No card needed for the trial.']) expect(screen.queryByText(words)).toBeNull();
};

it.each([
    ['individual', 'Mera News Individual'],
    ['professional', 'Mera News Professional'],
])('a reader on the %s plan sees the page with its name, and one button on to the facts', async (tier, name) => {
    useSubscriptionStore.setState({ serverTier: tier, serverPaid: true });
    server.use(offer(false, true));
    await openAt('trial');
    await onTrial();
    expectPlanPage();
    expect(screen.getByTestId('setup-trial-plan')).toHaveTextContent(name);
    await screen.findByTestId('setup-trial-count');
    expect(screen.getByText('Set up your profile')).toBeTruthy();
    await press('setup-trial-profile');
    await onFacts();
});

it('a running trial shows its end date', async () => {
    useSubscriptionStore.setState({ serverTier: 'individual', serverPaid: false, trialEndsAt: '2027-01-26T12:00:00.000Z' });
    server.use(offer(false, false, '2027-01-26T12:00:00.000Z'));
    await openAt('trial');
    await onTrial();
    expectPlanPage();
    expect(screen.getByTestId('setup-trial-plan')).toHaveTextContent('Free trial ends on January 26');
    // A longer language wraps inside the page instead of running off its edge.
    expect(screen.getByTestId('setup-trial-plan')).toHaveStyle({ flexShrink: 1 });
    expect(screen.getByText('Free trial ends on January 26').props.numberOfLines).toBeUndefined();
});

it('Mera AI with neither a plan nor a trial known names nothing', async () => {
    useSubscriptionStore.setState({ serverTier: 'individual', serverPaid: false });
    server.use(offer(false));
    await openAt('trial');
    await onTrial();
    expectPlanPage();
    expect(screen.queryByTestId('setup-trial-plan')).toBeNull();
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
    // Then the facts page takes its own 5 seconds.
    await screen.findByTestId('setup-facts-plan', {}, { timeout: 7000 });
    expect(await screen.findByTestId('page-notifications', {}, { timeout: 7000 })).toBeTruthy();
});

const onPlanWait = () => screen.findByTestId('setup-facts-plan');
const planArrives = (tier: 'free' | 'individual') => act(async () => useSubscriptionStore.setState({ serverTier: tier }));

it('an unread plan opens the trial page and the facts page instead of passing over them', async () => {
    planUnknown();
    await openAt('follow');
    await press('onboarding-skip');
    await onTrial();
    await press('setup-trial-continue');
    // Mera's mark while the plan is read.
    await onPlanWait();
    await planArrives('individual');
    await onFacts();
});

it('a plan read late opens the plan page, even with no trial left', async () => {
    planUnknown();
    server.use(offer(false, true));
    await openAt('trial');
    await onTrial();
    await act(async () => useSubscriptionStore.setState({ serverTier: 'individual', serverPaid: true }));
    expect(await screen.findByTestId('setup-trial-profile')).toBeTruthy();
});

it("each page counts its own 5 seconds, then moves on, and Back does not bounce off it", async () => {
    planUnknown();
    await openAt('follow');
    // Longer than the wait, spent on an earlier page.
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 5500)));
    await press('onboarding-skip');
    await onTrial();
    await settle();
    expect(screen.queryByTestId('page-notifications')).toBeNull();
    await screen.findByTestId('setup-facts-plan', {}, { timeout: 7000 });
    expect(await screen.findByTestId('page-notifications', {}, { timeout: 7000 })).toBeTruthy();
    await press('onboarding-back');
    await settle();
    expect(screen.queryByTestId('page-notifications')).toBeNull();
    expect(screen.queryByTestId('setup-facts-plan')).toBeNull();
    expect(screen.queryByTestId('onboarding-trial')).toBeNull();
});

it('a brief "off" does not throw the reader off the facts page', async () => {
    useSubscriptionStore.setState({ serverTier: 'individual' });
    await openAt('facts');
    await onFacts();
    await planArrives('free');
    await settle();
    expect(screen.getByTestId('page-facts')).toBeTruthy();
});

it('goes on by itself when a start that ran out of time succeeds', async () => {
    start.mockResolvedValue('offline');
    await openAt('trial');
    await press('setup-trial-try');
    await screen.findByTestId('setup-trial-notice');
    await act(async () => useSubscriptionStore.setState({ serverTier: 'individual' }));
    await onFacts();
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

it('the line after a failed Try does not switch the page to its small picture', async () => {
    start.mockResolvedValue('failed');
    await openAt('trial');
    await press('setup-trial-try');
    await screen.findByTestId('setup-trial-notice');
    const scroll = screen.getByTestId('onboarding-trial');
    const before = tree('setup-trial-field').props.style;
    await fireEvent(scroll, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 500 } } });
    await fireEvent(scroll, 'contentSizeChange', 390, 900);
    expect(tree('setup-trial-field').props.style).toEqual(before);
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
