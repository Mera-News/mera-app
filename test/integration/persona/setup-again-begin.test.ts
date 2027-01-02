// Going through setup again: when it may start, and what starting it does. Real stores, DB and settings
// services, and the mock backend for the billing read it starts.
import { router } from 'expo-router';

import { peekPendingPage, resetPendingPage } from '@/components/custom/nav/navigate-to-page';
import { tabRoute } from '@/components/custom/nav/page-registry';
import { ONBOARDING_DONE_SETTING_KEY, markOnboardingDone } from '@/components/custom/onboarding/onboarding-done';
import { beginSetupAgain } from '@/components/custom/setup/begin-setup-again';
import { writeTrialStartedHere, readTrialStartedHere } from '@/components/custom/setup/trial-mark';
import { ONBOARDING_STEP_SETTING_KEY, writeOnboardingStep } from '@/lib/onboarding-data/progress';
import { getSetting, setSetting } from '@/lib/database/services/setting-service';
import { beginSetup, endSetup, isSetupAgain, isSetupOn, leaveSetup, setSetupHandlers, setupUserId } from '@/lib/setup/setup-store';
import { __resetPendingNotificationRouteForTests, markStartupGatePassed } from '@/lib/stores/pending-notification-route';
import { usePinStore } from '@/lib/stores/pin-store';
import { useUserStore } from '@/lib/stores/user-store';
import { FIXTURE_ACCOUNT, mockGql, server } from '@/test/helpers';

const ME = FIXTURE_ACCOUNT.userId;

/** A reader who finished setup and is in the app, with what an unfinished run left behind. */
beforeEach(async () => {
    endSetup();
    resetPendingPage();
    __resetPendingNotificationRouteForTests();
    usePinStore.setState({ locked: false });
    useUserStore.getState().adoptLocalUserId(ME);
    markStartupGatePassed();
    await markOnboardingDone();
    await writeOnboardingStep('notifications');
    await writeTrialStartedHere();
});

it('turns setup on again over Explore, without waiting for billing', async () => {
    let answer!: () => void;
    const held = new Promise<void>((resolve) => (answer = resolve));
    let asked!: () => void;
    const billingAsked = new Promise<void>((resolve) => (asked = resolve));
    server.use(
        mockGql('GetUserBilling', async () => {
            asked();
            await held;
            return { userBilling: null };
        }),
    );

    await expect(beginSetupAgain()).resolves.toBe(true);

    expect([isSetupOn(), setupUserId(), isSetupAgain()]).toEqual([true, ME, true]);
    expect([await getSetting(ONBOARDING_STEP_SETTING_KEY), await readTrialStartedHere()]).toEqual([null, false]);
    expect(await getSetting(ONBOARDING_DONE_SETTING_KEY)).toBe('true');
    expect(peekPendingPage('world')).toBe('world');
    expect(router.navigate).toHaveBeenCalledWith(tabRoute('world'));

    await billingAsked;
    answer();
    await new Promise((resolve) => setTimeout(resolve, 200));
});

it.each<[string, () => unknown]>([
    ['there is no user', () => useUserStore.setState({ userId: null })],
    ['the launch gate is not passed', () => __resetPendingNotificationRouteForTests()],
    ['the PIN lock is up', () => usePinStore.setState({ locked: true })],
    ['setup was never finished', () => setSetting(ONBOARDING_DONE_SETTING_KEY, 'false')],
    ['setup is already on', () => beginSetup(ME)],
])('does nothing when %s', async (_why, arrange) => {
    await arrange();
    const on = isSetupOn();

    await expect(beginSetupAgain()).resolves.toBe(false);

    expect([isSetupOn(), isSetupAgain()]).toEqual([on, false]);
    expect([await getSetting(ONBOARDING_STEP_SETTING_KEY), await readTrialStartedHere()]).toEqual(['notifications', true]);
    expect(router.navigate).not.toHaveBeenCalled();
});

it('keeps a first run a first run, and hands the card’s x to the host', () => {
    beginSetup(ME);
    expect(isSetupAgain()).toBe(false);
    const onLeave = jest.fn();
    setSetupHandlers({ onContinue: jest.fn(), onBack: jest.fn(), onLeave });
    leaveSetup();
    expect(onLeave).toHaveBeenCalledTimes(1);
    setSetupHandlers(null);
    endSetup();
});
