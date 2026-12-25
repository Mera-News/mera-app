import { Box } from "@/components/ui/box";
import ErrorBoundary from "@/components/custom/ErrorBoundary";
import { FullScreenErrorFallback } from "@/components/custom/ErrorFallback";
import LaunchLogo from "@/components/custom/auth/LaunchLogo";
import { useStartColors } from "@/components/custom/launch/use-start-colors";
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
    const start = useStartColors();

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
    return (
        <Box className="flex-1 justify-center items-center" style={{ backgroundColor: start.base }}>
            {/* The same working logo as the launch gate before it. */}
            <LaunchLogo working color={start.ink} />
        </Box>
    );
}