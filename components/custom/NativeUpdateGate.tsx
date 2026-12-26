import { ReactNode } from 'react';
import { ActivityIndicator, View } from 'react-native';

import ForceUpdateScreen from '@/components/custom/ForceUpdateScreen';
import { useNativeUpdateGate } from '@/components/custom/useNativeUpdateGate';
import { releaseSplash } from '@/lib/splash-hold';
import { COLORS } from '@/lib/theme/tokens';
import { StatusBar } from 'expo-status-bar';

/**
 * Mandatory-update gate — the app's FIRST-priority gate, ahead of the payment /
 * subscription gate. It reads the server's last answer BEFORE rendering the app,
 * so a known out-of-date install goes straight to the update screen. The server
 * is asked in the background: a newly raised floor shows the app for a moment, once.
 *
 * - checking → neutral splash while the stored answer is read.
 * - blocked  → ONLY the ForceUpdateScreen renders; the rest of the tree is
 *              unmounted and AppScheduler is suspended (no background work).
 * - allowed  → renders the app normally; OTA / store auto-update handle the rest.
 *
 * Best-effort and fails open: a transient/stalled check never blocks a user
 * whose version is actually fine. Skipped in dev builds unless
 * EXPO_PUBLIC_FORCE_UPDATE_IN_DEV=true; always runs in release builds.
 */
export default function NativeUpdateGate({ children }: { children: ReactNode }) {
    const { status, storeUrl } = useNativeUpdateGate();

    if (status === 'blocked') {
        // The update screen replaces the app, so no route will ever release
        // the held splash (lib/splash-hold.ts). Release it here instead.
        releaseSplash('force-update');
        return <ForceUpdateScreen storeUrl={storeUrl} />;
    }

    if (status === 'checking') {
        // Neutral dark splash (in both themes, like the whole start) while we decide, so the paywall/approval flow
        // never flashes ahead of an update.
        //
        // DELIBERATELY a flat page and a spinner, nothing animated: this is the
        // cold-start path, and a reanimated or svg animation for the few ms of a
        // storage read would pull that graph in ahead of the app itself.
        return (
            <View className="flex-1 items-center justify-center" style={{ backgroundColor: COLORS.dark.base }}>
                <StatusBar style="light" />
                <ActivityIndicator size="small" color={COLORS.dark.ink} />
            </View>
        );
    }

    return <>{children}</>;
}
