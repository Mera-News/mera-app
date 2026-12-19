import ErrorBoundary from "@/components/custom/ErrorBoundary";
import { FullScreenErrorFallback } from "@/components/custom/ErrorFallback";
import WelcomeBackScreen from "@/components/custom/onboarding/WelcomeBackScreen";
import { useLocalSearchParams } from "expo-router";

export default function WelcomeBack() {
    const { plan } = useLocalSearchParams<{ plan?: string }>();
    return (
        <ErrorBoundary level="screen" FallbackComponent={FullScreenErrorFallback}>
            <WelcomeBackScreen plan={plan === "professional" ? "professional" : "individual"} />
        </ErrorBoundary>
    );
}
