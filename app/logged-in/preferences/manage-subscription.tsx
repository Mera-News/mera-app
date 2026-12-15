import ErrorBoundary from '@/components/custom/ErrorBoundary';
import { FullScreenErrorFallback } from '@/components/custom/ErrorFallback';
import ManageSubscriptionScreen from '@/components/custom/config-mera/ManageSubscriptionScreen';
import { useLocalSearchParams, useRouter } from 'expo-router';

export default function ManageSubscriptionPage() {
    const router = useRouter();
    const { plans } = useLocalSearchParams<{ plans?: string }>();
    return (
        // S7: a crash here stays on this page instead of reaching the root
        // boundary, which swaps the whole app for a fallback.
        <ErrorBoundary level="screen" FallbackComponent={FullScreenErrorFallback}>
            <ManageSubscriptionScreen onBack={() => router.back()} openPlans={plans === '1'} />
        </ErrorBoundary>
    );
}
