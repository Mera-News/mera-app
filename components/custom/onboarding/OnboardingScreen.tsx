import OnboardingFlow from "@/components/custom/onboarding/OnboardingFlow";
import { Box } from "@/components/ui/box";
import LoadingMark from "@/components/custom/onboarding/mark/LoadingMark";
import IdentitySwitchFailedScreen from "@/components/custom/auth/IdentitySwitchFailedScreen";
import { useOnboardingGate } from "@/components/custom/onboarding/useOnboardingGate";
import { releaseSplash } from "@/lib/splash-hold";
import { useColors } from "@/lib/theme/tokens";

interface OnboardingScreenProps {
    /**
     * EFFECTIVE owner of this device: the live session id when there is one,
     * else the persisted `cached_user_id`. Used for the wipe target and the
     * ownership stamp.
     */
    userId: string;
    /**
     * LIVE session id, `undefined` when offline or unresolved.
     *
     * Deliberately separate from `userId`, and load-bearing. The caller now
     * coalesces `session ?? local` into `userId` so this screen works offline —
     * if that coalesced value were also passed as `sessionUserId`, then
     * `sessionUserId === cachedUserId` would hold BY CONSTRUCTION and
     * resolveIdentity's mismatch check would silently become a permanent no-op,
     * disabling the fresh-login cross-user wipe this screen exists to perform.
     * An absent session is the OFFLINE path, which resolveIdentity already reads
     * as 'coherent'.
     */
    sessionUserId?: string;
    onLoginRedirect: () => void;
    /** The ONE landing after onboarding (or for a user who already has facts):
     *  the route sends it to World. There is no second, plan-dependent
     *  destination any more. */
    onComplete: () => void;
}

/**
 * Onboarding gate for the /logged-in/onboarding route (reached from the
 * cold-start gate and from deep-link verify).
 *
 * The gate is the LOCAL `onboarding_done` row (onboarding-done.ts), not the
 * server's `onboardingStage`. An older build let a reader finish with zero facts;
 * that account stays done and opens on World (startup-tab.ts).
 * `advanceOnboardingStage` is still written by the flow, for the record; it
 * decides nothing here.
 *
 * Consequence: this gate needs no network at all. It works offline and a dead
 * server session can no longer bounce a user through onboarding.
 */
const OnboardingScreen: React.FC<OnboardingScreenProps> = ({ userId, sessionUserId, onLoginRedirect, onComplete }) => {
    const colors = useColors();
    const { showOnboarding, isCheckingOnboarding, wipeFailed, handleRetry, handleOnboardingComplete } =
        useOnboardingGate({ userId, sessionUserId, onLoginRedirect, onComplete });


    // Fail closed. Checked BEFORE the spinner: nothing was stamped and no
    // handler was called, so this component is still what the user is looking
    // at, and it must not be a spinner that never resolves.
    if (wipeFailed) {
        // No step will ever draw, so nothing else ends the launch look (lib/splash-hold.ts).
        releaseSplash('identity-switch-failed');
        return <IdentitySwitchFailedScreen onRetry={handleRetry} />;
    }

    if (isCheckingOnboarding) {
        return (
            // The launch gate's big working logo, so sign-in to onboarding reads as one moving mark.
            <Box className="flex-1" style={{ backgroundColor: colors.base }}>
                <LoadingMark />
            </Box>
        );
    }

    if (showOnboarding) {
        // userId is threaded in so the flow has an owner WITHOUT a round-trip:
        // authClient.getSession() yields nothing offline.
        return <OnboardingFlow userId={userId} onComplete={handleOnboardingComplete} />;
    }

    return null;
};

export default OnboardingScreen;