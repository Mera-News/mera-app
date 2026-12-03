import ErrorBoundary from '@/components/custom/ErrorBoundary';
import { FullScreenErrorFallback } from '@/components/custom/ErrorFallback';
import LanguageSettingsScreen from '@/components/custom/config-mera/LanguageSettingsScreen';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';

export default function LanguagePage() {
    const router = useRouter();
    // Opened from onboarding's first page: the phone-language guide is for later, in Settings.
    const { from } = useLocalSearchParams<{ from?: string }>();
    // A language switch presents Apple's system sheet and must not be left
    // half-done, so all three back affordances are locked together while it
    // runs: the in-screen arrow (handled inside the screen), the Android
    // hardware back (handled in useLanguageSwitch), and the iOS swipe-back
    // gesture — here. A disabled button with a live swipe is a half-measure.
    const [switching, setSwitching] = useState(false);
    const handleBusyChange = useCallback((busy: boolean) => setSwitching(busy), []);

    return (
        <>
            <Stack.Screen options={{ gestureEnabled: !switching }} />
            {/* S7: a crash stays on this page, not the root boundary. */}
            <ErrorBoundary level="screen" FallbackComponent={FullScreenErrorFallback}>
                <LanguageSettingsScreen
                    onBack={() => router.back()}
                    onBusyChange={handleBusyChange}
                    showPhoneGuide={from !== 'onboarding'}
                />
            </ErrorBoundary>
        </>
    );
}
