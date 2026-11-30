// The onboarding flow: Meet Mera, then five questions (country, follow 3, facts 3, sources, notification
// hours), each a sentence on top and the running news list below. Mounted only by OnboardingScreen
// (the one chokepoint).
//
// Resume: the step lives in the `onboarding_step` row (lib/onboarding-data/progress.ts), written on
// every move, so leaving the app or a kill comes back to the same step. With no row (a reader who was
// in the old wizard when this build landed) it starts at the first step whose minimum is unmet.
// `markOnboardingStarted` still runs first: without the 'false' row a reader killed after one fact
// would relaunch as done (onboarding-done.ts). The route is restart-blocked, so no hold is taken.
//
// Finish is local first, as before: pending hours, the done row, the step row cleared, then every
// server call in the background, and only then the route's onComplete (Feed, feed-sync, RTL restart).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Keyboard, ScrollView, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Appear } from '@/components/ui/appear';
import { Spinner } from '@/components/ui/spinner';
import { AccountService } from '@/lib/account-service';
import { authClient } from '@/lib/auth-client';
import { OnboardingStage } from '@/lib/generated/graphql-types';
import { reconcileAppLanguageWithPersona } from '@/lib/language-sync';
import logger from '@/lib/logger';
import { ensurePushTokenRegistered } from '@/lib/notification-service';
import { useColors } from '@/lib/theme/tokens';

import { OnboardingBackContext, createBackRegistry } from './flow/back';
import {
    clearOnboardingStep,
    readOnboardingStep,
    startOnboardingBackgroundWork,
    useOnboardingCounts,
    useOnboardingNews,
    warmOnboardingModels,
    writeOnboardingStep,
} from './flow/deps';
import { useOnboardingDirection } from './flow/direction';
import {
    MIN_FACTS,
    MIN_FOLLOWS,
    canAdvance,
    firstUnmetStep,
    nextStep,
    previousStep,
    questionNumber,
    stillNeeded,
    type OnboardingStepId,
} from './flow/onboarding-step';
import type { StepProps } from './flow/step-props';
import { useKeyboardUp } from './flow/use-keyboard-up';
import { markOnboardingDone, markOnboardingStarted } from './onboarding-done';
import NewsArea from './parts/NewsArea';
import TopBar, { type TopBarAction } from './parts/TopBar';
import { flushPendingNotificationHours, savePendingNotificationHours } from './pending-notification-hours';
import CountryStep from './steps/CountryStep';
import FactsStep from './steps/FactsStep';
import FollowStep from './steps/FollowStep';
import MeetMeraStep from './steps/MeetMeraStep';
import NotificationsStep from './steps/NotificationsStep';
import SourcesStep from './steps/SourcesStep';

/** Bound on the finish's session lookup: better-auth's transport has no timeout of its own. */
const SESSION_LOOKUP_TIMEOUT_MS = 3_000;
/** A left-edge swipe this far goes back, like the stack's own edge swipe (decision 17). */
const EDGE_WIDTH = 24;
const SWIPE_BACK_PX = 60;

const QUESTION_STEPS = {
    country: CountryStep,
    follow: FollowStep,
    facts: FactsStep,
    sources: SourcesStep,
} as const;

interface OnboardingFlowProps {
    /** Effective owner, resolved locally by the caller (session id, else `cached_user_id`). */
    userId: string;
    onComplete: () => void;
}

export default function OnboardingFlow({ userId, onComplete }: OnboardingFlowProps) {
    const colors = useColors();
    const insets = useSafeAreaInsets();
    const dir = useOnboardingDirection();
    const counts = useOnboardingCounts();
    const news = useOnboardingNews();
    const keyboardUp = useKeyboardUp();
    const registry = useMemo(() => createBackRegistry(), []);
    const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

    const [step, setStep] = useState<OnboardingStepId | null>(null);
    // undefined while the row is read; null when there is none.
    const [stored, setStored] = useState<OnboardingStepId | null | undefined>(undefined);

    // Start Mera and the persona load behind whatever step opens (both idempotent), then read the row.
    useEffect(() => {
        let cancelled = false;
        warmOnboardingModels();
        startOnboardingBackgroundWork(userId);
        void (async () => {
            await markOnboardingStarted().catch(() => undefined);
            const row = await readOnboardingStep().catch((error: unknown) => {
                logger.warn('[onboarding] step row not read', { error: String(error) });
                return null;
            });
            if (!cancelled) setStored(row);
        })();
        return () => {
            cancelled = true;
        };
    }, [userId]);

    // Resume once both the row and the saved counts have been read (never on a false zero).
    useEffect(() => {
        if (step || stored === undefined || !counts) return;
        setStep(stored ?? firstUnmetStep(counts));
    }, [step, stored, counts]);

    const goTo = useCallback((next: OnboardingStepId) => {
        Keyboard.dismiss();
        setStep(next);
        scrollRef.current?.scrollTo({ y: 0, animated: false });
        void writeOnboardingStep(next).catch((error: unknown) => logger.warn('[onboarding] step not saved', { error: String(error) }));
    }, []);

    const advance = useCallback(() => {
        if (!step || !counts || !canAdvance(step, counts)) return;
        const next = nextStep(step);
        if (next) goTo(next);
    }, [step, counts, goTo]);

    /** Back closes the keyboard or an open overlay first, then goes one step back; Meet Mera stays. */
    const back = useCallback((): boolean => {
        if (Keyboard.isVisible()) {
            Keyboard.dismiss();
            return true;
        }
        if (registry.closeTop()) return true;
        const prev = step ? previousStep(step) : null;
        if (prev) goTo(prev);
        return true;
    }, [registry, step, goTo]);

    useEffect(() => {
        const sub = BackHandler.addEventListener('hardwareBackPress', back);
        return () => sub.remove();
    }, [back]);

    const edgeSwipe = useMemo(
        () =>
            Gesture.Pan()
                .runOnJS(true)
                .hitSlop(dir.rtl ? { right: 0, width: EDGE_WIDTH } : { left: 0, width: EDGE_WIDTH })
                .activeOffsetX(dir.rtl ? -20 : 20)
                .onEnd((e) => {
                    if (e.translationX * (dir.rtl ? -1 : 1) > SWIPE_BACK_PX) back();
                }),
        [dir.rtl, back],
    );

    const finish = useCallback(
        async (hours: number[]) => {
            try {
                await savePendingNotificationHours(hours);
                await markOnboardingDone();
            } catch (error) {
                logger.captureException(error, { tags: { component: 'OnboardingFlow', method: 'finish' } });
            }
            await clearOnboardingStep().catch(() => undefined);
            void finishInBackground(userId);
            onComplete();
        },
        [userId, onComplete],
    );

    if (!step || !counts) {
        return (
            <View style={[styles.root, styles.center, { backgroundColor: colors.base }]}>
                <Spinner size="large" />
            </View>
        );
    }

    if (step === 'meet') {
        return (
            <View style={[styles.root, { backgroundColor: colors.base }]} testID="onboarding-screen">
                <MeetMeraStep onStart={() => goTo('country')} />
            </View>
        );
    }

    const props: StepProps = { userId, counts, news, onDone: advance };
    const Question = step === 'notifications' ? null : QUESTION_STEPS[step];
    let action: TopBarAction | undefined;
    if (step === 'follow' || step === 'facts') {
        action = { kind: 'next', enabled: canAdvance(step, counts), onPress: advance, left: stillNeeded(step, counts) };
    } else if (step === 'sources') {
        action = counts.sources > 0 ? { kind: 'next', enabled: true, onPress: advance, left: 0 } : { kind: 'skip', onPress: advance };
    }
    const counter =
        step === 'follow'
            ? { count: Math.min(counts.follows, MIN_FOLLOWS), total: MIN_FOLLOWS }
            : step === 'facts'
              ? { count: Math.min(counts.facts, MIN_FACTS), total: MIN_FACTS }
              : undefined;

    return (
        <OnboardingBackContext.Provider value={registry}>
            <GestureDetector gesture={edgeSwipe}>
                <View style={[styles.root, { backgroundColor: colors.base, paddingTop: insets.top }]} testID="onboarding-screen">
                    <TopBar question={questionNumber(step) ?? 1} onBack={back} counter={counter} action={action} />
                    <ScrollView
                        ref={scrollRef}
                        keyboardShouldPersistTaps="handled"
                        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
                        testID={`onboarding-step-${step}`}
                    >
                        <Appear key={step} rise={0}>
                            {Question ? <Question {...props} /> : <NotificationsStep {...props} onFinish={(hours) => void finish(hours)} />}
                        </Appear>
                        {/* While the keyboard is up the step's suggestions take the space (decision 16). */}
                        {keyboardUp ? null : (
                            <View style={styles.news}>
                                <NewsArea groups={news.groups} onRetry={news.retry} />
                            </View>
                        )}
                    </ScrollView>
                </View>
            </GestureDetector>
        </OnboardingBackContext.Provider>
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
    root: { flex: 1 },
    center: { alignItems: 'center', justifyContent: 'center' },
    content: { paddingHorizontal: 20, paddingTop: 8, gap: 28 },
    news: { paddingTop: 4 },
});
