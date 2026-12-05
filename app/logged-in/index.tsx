import { Box } from "@/components/ui/box";
import ErrorBoundary from "@/components/custom/ErrorBoundary";
import { FullScreenErrorFallback } from "@/components/custom/ErrorFallback";
import LaunchLogo from "@/components/custom/auth/LaunchLogo";
import IdentitySwitchFailedScreen from "@/components/custom/auth/IdentitySwitchFailedScreen";
import { useLoggedInGate } from "@/components/custom/auth/useLoggedInGate";
import { releaseSplash } from "@/lib/splash-hold";

/** S7: a render crash on the gate stays on the gate's own fallback. The async
 *  routing failures are handled by the effect's own narrowed catch. */
export default function LoggedInIndex() {
    return (
        <ErrorBoundary level="screen" FallbackComponent={FullScreenErrorFallback}>
            <LoggedInGate />
        </ErrorBoundary>
    );
}

function LoggedInGate() {
    const { wipeFailed, handleRetry } = useLoggedInGate();

    // Fail closed. Nothing was stamped and nothing was routed, so this screen
    // is still mounted and is the only thing the user can see. It reads no
    // store and no persona: see its header for why that is a correctness rule
    // rather than a preference.
    if (wipeFailed) {
        // Rendered in place on the gate's own pathname, so no route releases
        // the held splash (lib/splash-hold.ts). Release it here.
        releaseSplash('identity-switch-failed');
        return <IdentitySwitchFailedScreen onRetry={handleRetry} />;
    }

    // Spinner while (and after) routing — the replace() unmounts this screen.
    // The page colour every tab paints. Never on the fail-closed branch above:
    // that screen reads nothing.
    return (
        <Box className="flex-1 justify-center items-center bg-page">
            {/* The same working logo as the launch gate before it. */}
            <LaunchLogo size={96} working />
        </Box>
    );
}