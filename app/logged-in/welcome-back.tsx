import ErrorBoundary from "@/components/custom/ErrorBoundary";
import { FullScreenErrorFallback } from "@/components/custom/ErrorFallback";
import WelcomeBackScreen from "@/components/custom/onboarding/WelcomeBackScreen";
import { useLocalSearchParams } from "expo-router";

export default function WelcomeBack() {
    const { plan, backupSource, backupAt } = useLocalSearchParams<{ plan?: string; backupSource?: string; backupAt?: string }>();
    const at = Number(backupAt);
    const backup = (backupSource === "icloud" || backupSource === "google-drive") && at > 0
        ? { source: backupSource, at } as const
        : null;
    return (
        <ErrorBoundary level="screen" FallbackComponent={FullScreenErrorFallback}>
            <WelcomeBackScreen plan={plan === "professional" || plan === "individual" ? plan : null} backup={backup} />
        </ErrorBoundary>
    );
}
