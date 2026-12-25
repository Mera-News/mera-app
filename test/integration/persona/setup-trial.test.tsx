// Setup's optional trial page, through the real flow: who sees it, what its two buttons do, and the live
// count. Real: the flow, the offer read (mock backend), the stores and the step row on the in-memory
// database. Faked: the trial start itself, the model and the reminder page.
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import OnboardingFlow, { TAP_LOCK_MS } from '@/components/custom/onboarding/OnboardingFlow';
import { writeOnboardingStep } from '@/components/custom/onboarding/flow/deps';
import { land } from '@/components/custom/onboarding/onboarding-landing';
import { usePendingPageStore } from '@/components/custom/nav/navigate-to-page';
import { getSetting } from '@/lib/database/services/setting-service';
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
    expect(screen.getByText('articles published worldwide today')).toBeTruthy();
    for (const text of ['Save even more time', 'Optional', 'You will never read all this', 'Mera News, free', 'With Mera AI', 'No card needed for the trial.']) {
        expect(screen.getByText(text)).toBeTruthy();
    }
    await press('setup-trial-continue');
    await onReminder();
    expect(start).not.toHaveBeenCalled();

    // Back from the reminder returns to it: going on without it refuses nothing.
    await press('onboarding-back');
    await onTrial();
});

it('says no number when the count does not load', async () => {
    server.use(graphql.operation(({ operationName }) => (operationName === 'GetRecentArticleCount' ? Response.error() : undefined)));
    await openAt('trial');
    await onTrial();
    expect(screen.getByText('Articles published worldwide today')).toBeTruthy();
    expect(screen.queryByTestId('setup-trial-count')).toBeNull();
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
