// Opens What's new by itself, once per feature release (owner), when the launch gate has placed the reader
// and nothing else is on screen. Looks once a second until it has: holds and dialogs tell nobody when they
// end. Renders nothing. Mounted once in the logged-in layout.
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import type { ConsentSessionUser } from '@/components/custom/auth/legal-consent';
import { consentBlocksFeedbackRequest } from '@/components/custom/feedback-request/feedback-request-consent';
import { activeHolds } from '@/lib/app-restart';
import { authClient } from '@/lib/auth-client';
import { getSetting } from '@/lib/database/services/setting-service';
import { getCurrentPathname } from '@/lib/nav-state';
import { markWhatsNewSeen, useOpenUpdateNotes, WHATS_NEW_KEY, WHATS_NEW_RELEASE } from '@/lib/ota-notice';
import { isSetupOn } from '@/lib/setup/setup-store';
import { usePinStore } from '@/lib/stores/pin-store';
import { isStartupGatePassed } from '@/lib/stores/pending-notification-route';

export const WHATS_NEW_TICK_MS = 1000;
/** A tab's own screen: a pushed article, the paywall or the sign-in is never one. */
const TAB_ROOT = /^\/logged-in\/app_container\/[^/]+$/;
/** Holds of work nobody sees. Every other hold is something on screen, or typed text. */
const UNSEEN_HOLDS = ['model-download', 'model-load', 'local-inference', 'chat-stream'];

const clearScreen = (): boolean =>
    AppState.currentState === 'active' &&
    isStartupGatePassed() &&
    !isSetupOn() &&
    !usePinStore.getState().locked &&
    TAB_ROOT.test(getCurrentPathname()) &&
    !activeHolds().some((label) => !UNSEEN_HOLDS.includes(label));

export default function WhatsNewHost(): null {
    const { data: session } = authClient.useSession();
    const user = useRef<(ConsentSessionUser & { id: string }) | undefined>(undefined);
    useEffect(() => {
        user.current = session?.user as (ConsentSessionUser & { id: string }) | undefined;
    }, [session?.user]);

    useEffect(() => {
        let cancelled = false;
        let busy = false;
        // Two clear looks in a row: a notification tap opens its screen just after the gate passes.
        let clear = 0;
        const look = async () => {
            if (busy) return;
            clear = clearScreen() ? clear + 1 : 0;
            if (clear < 2) return;
            busy = true;
            try {
                // ConsentGate is drawn in place, and the card would cover it.
                const u = user.current;
                const consent = u ? await consentBlocksFeedbackRequest(u.id, u) : false;
                // Read now, not at mount: setup marks it while this is mounted.
                const seen = await getSetting(WHATS_NEW_KEY);
                if (cancelled || consent || !clearScreen()) {
                    clear = 0;
                    return;
                }
                clearInterval(timer);
                if (seen === WHATS_NEW_RELEASE) return;
                await markWhatsNewSeen();
                useOpenUpdateNotes.setState({ open: true, notes: null });
            } catch {
                // Not marked, so the next launch tries again.
                clearInterval(timer);
            } finally {
                busy = false;
            }
        };
        const timer = setInterval(() => void look(), WHATS_NEW_TICK_MS);
        return () => {
            cancelled = true;
            clearInterval(timer);
        };
    }, []);

    return null;
}
