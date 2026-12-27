// Setup over the real app: which question, on to the next one, resume and finish. Mounted once in the
// logged-in layout; it draws while setup is on (OnboardingScreen turns it on).
//
// The question lives in the `onboarding_step` row, written on every move; everything else is what the
// answers already saved. Finish is local first: the done row, the step row cleared, then every server call
// in the background.
import React, { useEffect, useRef, useState } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';
import { useSegments } from 'expo-router';

import { setPendingPage } from '@/components/custom/nav/navigate-to-page';
import {
    clearOnboardingStep,
    readOnboardingStep,
    startOnboardingBackgroundWork,
    useOnboardingCounts,
    warmOnboardingModels,
    writeOnboardingStep,
} from '@/components/custom/onboarding/flow/deps';
import { nextStep } from '@/components/custom/onboarding/flow/onboarding-step';
import LoadingMark from '@/components/custom/onboarding/mark/LoadingMark';
import { markOnboardingDone, markOnboardingStarted } from '@/components/custom/onboarding/onboarding-done';
import { finishLanding } from '@/components/custom/onboarding/onboarding-landing';
import { flushPendingNotificationHours } from '@/components/custom/onboarding/pending-notification-hours';
import { AccountService } from '@/lib/account-service';
import { authClient } from '@/lib/auth-client';
import { deleteSetting } from '@/lib/database/services/setting-service';
import { OnboardingStage } from '@/lib/generated/graphql-types';
import { reconcileAppLanguageWithPersona } from '@/lib/language-sync';
import logger from '@/lib/logger';
import { loadPageOrders } from '@/lib/navigation/page-order';
import { ensurePushTokenRegistered } from '@/lib/notification-service';
import {
    endSetup,
    setSetupAsked,
    setSetupHandlers,
    setSetupStep,
    setupUserId,
    useSetupAsked,
    useSetupBand,
    useSetupOn,
    useSetupStep,
    type SetupStep,
} from '@/lib/setup/setup-store';
import { releaseSplash } from '@/lib/splash-hold';
import { trialOnOffer, useServerTrialOffer } from '@/lib/subscription/trial';
import { getMeraAi } from '@/lib/subscription/use-mera-ai';

import SetupCard from './SetupCard';
import { clearTrialStartedHere, readTrialStartedHere } from './trial-mark';
import { useSetupAdded } from './use-setup-added';

/** Bound on the finish's session lookup: better-auth's transport has no timeout of its own. */
const SESSION_LOOKUP_TIMEOUT_MS = 3_000;

/** The questions whose first Continue with nothing added asks "are you sure". */
const ASKS: readonly SetupStep[] = ['live', 'trust', 'follow', 'facts', 'notifications'];

export default function SetupHost() {
    const userId = useSetupOn() ? setupUserId() : null;
    return userId ? <Setup key={userId} userId={userId} /> : null;
}

function Setup({ userId }: { userId: string }) {
    const inApp = (useSegments() as string[])[1] === 'app_container';
    const counts = useOnboardingCounts();
    const step = useSetupStep();
    const added = useSetupAdded(step);
    const asked = useSetupAsked();
    const offer = useServerTrialOffer();
    const band = useSetupBand();
    /** Null while the row is read. */
    const [stored, setStored] = useState<SetupStep | null>(null);
    const startedHere = useRef(false);
    const finishing = useRef(false);

    // Start Mera and the persona load behind the first question, then read the row.
    useEffect(() => {
        let cancelled = false;
        warmOnboardingModels();
        startOnboardingBackgroundWork(userId);
        // An older build's open fact holds the reader's words: deleted, never read.
        void deleteSetting('onboarding_facts').catch(() => undefined);
        void (async () => {
            const [, , started] = await Promise.all([markOnboardingStarted().catch(() => undefined), loadPageOrders(), readTrialStartedHere()]);
            startedHere.current = started;
            const row = await readOnboardingStep().catch((error: unknown): SetupStep => {
                logger.warn('[onboarding] step row not read', { error: String(error) });
                return 'live';
            });
            if (!cancelled) setStored(row);
        })();
        return () => {
            cancelled = true;
        };
    }, [userId]);

    // Resume once both the row and the saved counts have been read (never on a false zero).
    useEffect(() => {
        if (!step && stored && counts) setSetupStep(stored);
    }, [step, stored, counts]);

    // The launch look ends with the first question on screen.
    useEffect(() => {
        if (step) releaseSplash('onboarding');
    }, [step]);

    // Something added: an answer all taken back starts at the question again.
    useEffect(() => {
        if (asked && added) setSetupAsked(false);
    }, [asked, added]);

    const finish = async () => {
        if (finishing.current) return;
        finishing.current = true;
        try {
            await markOnboardingDone();
        } catch (error) {
            logger.captureException(error, { tags: { component: 'SetupHost', method: 'finish' } });
        }
        await clearOnboardingStep().catch(() => undefined);
        await clearTrialStartedHere();
        void finishInBackground(userId);
        // For you opens on Feed: Profile was the last page shown there.
        setPendingPage('feed');
        await finishLanding();
        endSetup();
    };

    const advance = () => {
        if (!step) return;
        const plan = getMeraAi();
        const to = nextStep(step, {
            trial: !startedHere.current && (plan !== 'off' || offer === undefined || trialOnOffer(offer)),
            ai: plan !== 'off',
        });
        if (!to) {
            void finish();
            return;
        }
        Keyboard.dismiss();
        setSetupStep(to);
        void writeOnboardingStep(to).catch((error: unknown) => logger.warn('[onboarding] step not saved', { error: String(error) }));
    };

    useEffect(() => {
        setSetupHandlers({
            onContinue: () => {
                if (step && ASKS.includes(step) && added === 0 && !asked) setSetupAsked(true);
                else advance();
            },
            onAdvance: advance,
        });
    });
    useEffect(() => () => setSetupHandlers(null), []);

    // The mark over everything; the View takes the touches the mark lets through.
    if (!step) {
        return (
            <View style={StyleSheet.absoluteFill}>
                <LoadingMark />
            </View>
        );
    }
    // Not over the language screen, pushed from the first question.
    if (!inApp) return null;

    return (
        <>
            {band ? (
                <>
                    <View style={[styles.dim, { top: 0, height: band.top }]} testID="setup-dim-above" />
                    <View style={[styles.dim, { top: band.top + band.height, bottom: 0 }]} testID="setup-dim-below" />
                </>
            ) : null}
            <SetupCard />
        </>
    );
}

/** The server half of the finish. Never holds the reader: each call is best effort, and the launch
 *  gate resends the hours on the next online start. */
async function finishInBackground(fallbackUserId: string): Promise<void> {
    const session = await Promise.race([
        authClient.getSession().catch(() => null),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), SESSION_LOOKUP_TIMEOUT_MS)),
    ]);
    const userId = session?.data?.user?.id ?? fallbackUserId;
    const quiet = (what: string) => (error: unknown) => logger.warn(`[onboarding] ${what} not sent`, { error: String(error) });
    // The push token registers whatever the reader chose: the silent-push background cycle needs it.
    void Promise.resolve(ensurePushTokenRegistered(userId)).catch(quiet('push token'));
    void reconcileAppLanguageWithPersona({ userId });
    void flushPendingNotificationHours(userId);
    void Promise.resolve(AccountService.advanceOnboardingStage(userId, OnboardingStage.Finished)).catch(quiet('stage'));
}

const styles = StyleSheet.create({
    dim: { position: 'absolute', left: 0, right: 0, backgroundColor: 'rgba(0,0,0,0.6)' },
});
