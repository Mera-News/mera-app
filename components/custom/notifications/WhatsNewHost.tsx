// Opens two cards by themselves when the launch gate has placed the reader and nothing else is on screen:
// the offer to take the setup tour again (`freshStartDue` decides), else What's new, once per feature
// release (owner). At most one by itself per launch. Looks once a second for as long as it is mounted:
// holds and dialogs tell nobody when they end, and a reminder can be tapped at any time. Renders nothing.
// Mounted once in the logged-in layout.
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import type { ConsentSessionUser } from '@/components/custom/auth/legal-consent';
import { consentBlocksFeedbackRequest } from '@/components/custom/feedback-request/feedback-request-consent';
import { activeHolds } from '@/lib/app-restart';
import { authClient } from '@/lib/auth-client';
import { getSetting } from '@/lib/database/services/setting-service';
import { getCurrentPathname } from '@/lib/nav-state';
import {
    markWhatsNewSeen,
    useOpenUpdateNotes,
    WHATS_NEW_KEY,
    WHATS_NEW_RELEASE,
    WHATS_NEW_RELEASED_AT,
} from '@/lib/ota-notice';
import { isSetupOn } from '@/lib/setup/setup-store';
import { useFloatingChatStore } from '@/lib/stores/floating-chat-store';
import { usePinStore } from '@/lib/stores/pin-store';
import { isStartupGatePassed } from '@/lib/stores/pending-notification-route';
import { freshStartAsked, freshStartDue } from '@/lib/subscription/fresh-start';

export const WHATS_NEW_TICK_MS = 1000;
/** A "new terms" answer asks the server, so it is not asked again at once. */
const CONSENT_RETRY_MS = 30_000;
/** An answer that could not be read yet is asked for again this soon, What's new waiting for it. */
const UNREAD_RETRY_MS = 2000;
const UNREAD_TRIES = 10;
/** A tapped reminder still unread after those tries is asked again only this often. */
const TAP_RETRY_MS = 30_000;
/** The tour card opens by itself only this soon after the reader was placed, never in the middle of use. */
const BY_ITSELF_MS = 10_000;
// Module state outlives the host, which the PIN lock unmounts.
/** What's new marked but not yet opened. */
let owed = false;
/** When the reader was first placed in this launch. */
let placedAt: number | null = null;
/** The tour offer was answered in this launch. */
let checked = false;
/** The tour card opened in this launch. */
let opened = false;
/** The PIN lock took the tour card away before the reader answered it. */
let interrupted = false;
/** A tab's own screen: a pushed article, the paywall or the sign-in is never one. */
const TAB_ROOT = /^\/logged-in\/app_container\/[^/]+$/;
/** Holds of work nobody sees. Every other hold is something on screen, or typed text. */
const UNSEEN_HOLDS = ['model-download', 'model-load', 'local-inference', 'chat-stream'];

const clearScreen = (): boolean =>
    AppState.currentState === 'active' &&
    isStartupGatePassed() &&
    !isSetupOn() &&
    !usePinStore.getState().locked &&
    !useFloatingChatStore.getState().isExpanded &&
    TAB_ROOT.test(getCurrentPathname()) &&
    !activeHolds().some((label) => !UNSEEN_HOLDS.includes(label));

export function __resetWhatsNewHostForTests(): void {
    owed = false;
    placedAt = null;
    checked = false;
    opened = false;
    interrupted = false;
}

export default function WhatsNewHost(): null {
    const { data: session } = authClient.useSession();
    const user = useRef<(ConsentSessionUser & { id: string; createdAt: Date | string }) | undefined>(undefined);
    useEffect(() => {
        user.current = session?.user as typeof user.current;
    }, [session?.user]);

    useEffect(() => {
        let cancelled = false;
        let busy = false;
        // Two clear looks in a row: a notification tap opens its screen just after the gate passes.
        let clear = 0;
        let askAt = 0;
        let newsSettled = false;
        let freshAt = 0;
        let unread = 0;
        const askAgain = () => {
            unread += 1;
            checked = unread > UNREAD_TRIES;
            freshAt = Date.now() + (checked ? TAP_RETRY_MS : UNREAD_RETRY_MS);
        };
        const look = async () => {
            if (busy) return;
            clear = clearScreen() ? clear + 1 : 0;
            if (isStartupGatePassed() && !usePinStore.getState().locked) placedAt ??= Date.now();
            const u = user.current;
            const asked = () => !!u && freshStartAsked(u.id);
            const wantFresh = (asked() || interrupted || !checked) && Date.now() >= freshAt;
            // What's new comes only after the tour's answer.
            if (!wantFresh && (!checked || newsSettled || opened)) return;
            if (clear < 2 || !u || Date.now() < askAt) return;
            const late = () => Date.now() - (placedAt ?? 0) > BY_ITSELF_MS;
            busy = true;
            try {
                // ConsentGate is drawn in place, and a card would cover it.
                if (await consentBlocksFeedbackRequest(u.id, u)) {
                    askAt = Date.now() + CONSENT_RETRY_MS;
                    clear = 0;
                    return;
                }
                if (wantFresh) {
                    const auto = interrupted || (!opened && !late());
                    const due = await freshStartDue(u, auto);
                    if (due === 'unread') {
                        askAgain();
                        return;
                    }
                    if (!due) {
                        interrupted = false;
                        checked = true;
                    } else {
                        // A slow answer to a card nobody asked for.
                        if (auto && !interrupted && !asked() && late()) {
                            checked = true;
                            return;
                        }
                        if (cancelled || !clearScreen()) {
                            clear = 0;
                            return;
                        }
                        checked = true;
                        opened = true;
                        interrupted = false;
                        // Marked when the reader answers or closes it (NotificationSheetHost), not here.
                        useOpenUpdateNotes.setState({ open: true, notes: null, freshStart: due });
                        return;
                    }
                }
                if (newsSettled || opened) return;
                // Set up on the store build after the release: no mark, but nothing here is news.
                if (new Date(u.createdAt).getTime() > WHATS_NEW_RELEASED_AT) {
                    newsSettled = true;
                    await markWhatsNewSeen();
                    return;
                }
                // Read now, not at mount: setup marks it while this is mounted.
                if (!owed && (await getSetting(WHATS_NEW_KEY)) === WHATS_NEW_RELEASE) {
                    newsSettled = true;
                    return;
                }
                if (cancelled || !clearScreen()) {
                    clear = 0;
                    return;
                }
                await markWhatsNewSeen();
                owed = true;
                // A popup or the paywall may have opened during the write.
                if (cancelled || !clearScreen()) {
                    clear = 0;
                    return;
                }
                owed = false;
                newsSettled = true;
                useOpenUpdateNotes.setState({ open: true, notes: null, freshStart: undefined });
            } catch {
                // Not marked, so the next launch tries again.
                newsSettled = true;
                if (!checked || asked()) askAgain();
            } finally {
                busy = false;
            }
        };
        const timer = setInterval(() => void look(), WHATS_NEW_TICK_MS);
        return () => {
            cancelled = true;
            clearInterval(timer);
            const card = useOpenUpdateNotes.getState();
            if (card.open && card.freshStart) interrupted = true;
            // The store outlives the PIN lock, which would bring the card back over it.
            useOpenUpdateNotes.setState({ open: false });
        };
    }, []);

    return null;
}
