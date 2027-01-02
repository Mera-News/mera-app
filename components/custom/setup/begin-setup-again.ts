// Setup a second time, for a reader who has finished it. `onboarding_done` stays as it is, so leaving
// half way, or a restart, opens the app as usual.
import { navigateToPage } from '@/components/custom/nav/navigate-to-page';
import { clearOnboardingStep } from '@/components/custom/onboarding/flow/deps';
import { isOnboardingDone } from '@/components/custom/onboarding/onboarding-done';
import { beginSetup, isSetupOn } from '@/lib/setup/setup-store';
import { isStartupGatePassed } from '@/lib/stores/pending-notification-route';
import { usePinStore } from '@/lib/stores/pin-store';
import { useUserStore } from '@/lib/stores/user-store';
import { startEntitlementWarmup } from '@/lib/subscription/onboarding-paywall';

import { clearTrialStartedHere } from './trial-mark';

/** False when setup cannot start now; nothing is changed then. */
export async function beginSetupAgain(): Promise<boolean> {
    const userId = useUserStore.getState().userId;
    if (!userId || isSetupOn() || !isStartupGatePassed() || usePinStore.getState().locked) return false;
    // Read after the gate: the row is device-wide until the gate has settled whose phone this is.
    if (!(await isOnboardingDone().catch(() => false))) return false;

    // Before setup is on: the host reads both as it mounts.
    await clearOnboardingStep().catch(() => undefined);
    await clearTrialStartedHere();
    void startEntitlementWarmup(userId);
    beginSetup(userId, true);
    navigateToPage('world');
    return true;
}
