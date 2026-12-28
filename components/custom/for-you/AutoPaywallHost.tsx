// When the daily reading runs out, Manage plan opens with its paywall by itself (owner).
// The reader closes it and is back where they were. Once per reset day: the settings row
// holds the UTC day of the reset it was shown for, so the next day's hold shows it again.
// Only Manage plan presents the paywall (single door); this only navigates there.
// Renders nothing. Mounted once in the logged-in layout.

import { router } from 'expo-router';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { routeBlocksRestart } from '@/lib/app-restart';
import { getCurrentPathname } from '@/lib/nav-state';
import { useOpenUpdateNotes } from '@/lib/ota-notice';
import { getPlanPaidElsewhere } from '@/lib/revenuecat';
import { isSetupOn } from '@/lib/setup/setup-store';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { useReadHold, utcDay } from '@/lib/subscription/read-hold';
import { useUpgradeFrom } from './ReadHoldUpgradeButton';

export const AUTO_PAYWALL_KEY = 'auto_paywall_shown_for';

function busyRoute(): boolean {
    // Setup, sign-in, PIN, onboarding and Welcome back (a reader mid-decision) never leave their route; the browser and Manage plan are
    // places a sudden paywall would cut into. A later return to the app tries again.
    const path = getCurrentPathname();
    return useOpenUpdateNotes.getState().open || isSetupOn() || routeBlocksRestart() || path.includes('/welcome-back') || path.includes('/browser') || path.includes('manage-subscription');
}

export default function AutoPaywallHost(): null {
    const from = useUpgradeFrom();
    const { resetAt } = useReadHold();
    // A plan paid in the other store cannot be raised here, so nothing opens by itself.
    const elsewhere = useSubscriptionStore((s) => getPlanPaidElsewhere(s.customerInfo) !== null);
    const day = from && !elsewhere && resetAt != null ? utcDay(resetAt) : null;

    useEffect(() => {
        if (!day) return;
        let cancelled = false;
        let running = false;
        const tryOpen = async () => {
            if (running || AppState.currentState !== 'active' || busyRoute()) return;
            running = true;
            try {
                // Lazy: the settings service opens the database at module scope.
                const { getSetting, setSetting } =
                    require('@/lib/database/services/setting-service') as typeof import('@/lib/database/services/setting-service');
                if (cancelled || (await getSetting(AUTO_PAYWALL_KEY)) === day || cancelled) return;
                await setSetting(AUTO_PAYWALL_KEY, day);
                if (!cancelled) router.push('/logged-in/preferences/manage-subscription?plans=1');
            } catch {
                // A missed auto-open costs nothing: the upgrade button stays on the feed.
            } finally {
                running = false;
            }
        };
        void tryOpen();
        const sub = AppState.addEventListener('change', (s) => {
            if (s === 'active') void tryOpen();
        });
        return () => {
            cancelled = true;
            sub.remove();
        };
    }, [day]);

    return null;
}
