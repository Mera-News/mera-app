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
import { useTranslation } from 'react-i18next';

import { usePublicationRowPrefs } from '@/components/custom/publication-preferences/use-publication-row-prefs';
import { Appear } from '@/components/ui/appear';
import { AccountService } from '@/lib/account-service';
import { authClient } from '@/lib/auth-client';
import { OnboardingStage } from '@/lib/generated/graphql-types';
import { reconcileAppLanguageWithPersona } from '@/lib/language-sync';
import logger from '@/lib/logger';
import { ensurePushTokenRegistered } from '@/lib/notification-service';
import { useColors } from '@/lib/theme/tokens';
import { notifyScrollTick } from '@/lib/visibility-tick';

import { OnboardingBackContext, createBackRegistry } from './flow/back';
import {
    clearOnboardingStep,
    deleteTrackedStoryById,
    readOnboardingStep,
    startOnboardingBackgroundWork,
    useOnboardingCounts,
    useOnboardingNews,
    warmOnboardingModels,
    writeOnboardingStep,
    type OnboardingNewsGroup,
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
import { useKeyboardHeight } from './flow/use-keyboard-up';
import { markOnboardingDone, markOnboardingStarted } from './onboarding-done';
import { forgetMarkSpot } from './mark/mark-store';
import StillMark from './mark/StillMark';
import NewsArea from './parts/NewsArea';
import TopBar, { type TopBarAction } from './parts/TopBar';
import WinningMoment from './parts/WinningMoment';
import { flushPendingNotificationHours, savePendingNotificationHours } from './pending-notification-hours';
import CountryStep from './steps/CountryStep';
import FactsStep from './steps/FactsStep';
import FollowStep from './steps/FollowStep';
import MeetMeraStep from './steps/MeetMeraStep';
import MessageStep from './steps/MessageStep';
import NotificationsStep from './steps/NotificationsStep';
import SourcesStep from './steps/SourcesStep';

/** Bound on the finish's session lookup: better-auth's transport has no timeout of its own. */
const SESSION_LOOKUP_TIMEOUT_MS = 3_000;
/** A left-edge swipe this far goes back, like the stack's own edge swipe (decision 17). */
const EDGE_WIDTH = 24;
const SWIPE_BACK_PX = 60;


/** The message screens besides Meet Mera: copy key, testID base, and the step Continue leads to. */
const INTROS = {
    followIntro: { key: 'followIntro', id: 'follow-intro', to: 'follow' },
    factsIntro: { key: 'factsIntro', id: 'facts-intro', to: 'facts' },
    sourcesIntro: { key: 'newsLives', id: 'sources-intro', to: 'sources' },
} as const;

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
    const { t } = useTranslation();
    const colors = useColors();
    const insets = useSafeAreaInsets();
    const dir = useOnboardingDirection();
    const counts = useOnboardingCounts();
    const news = useOnboardingNews();
    const keyboard = useKeyboardHeight();
    const registry = useMemo(() => createBackRegistry(), []);
    const prefs = usePublicationRowPrefs();
    const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
    const newsScrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

    const [step, setStep] = useState<OnboardingStepId | null>(null);
    // The winning moment on screen; `last` is the third pick, after which the flow moves on by itself.
    const [moment, setMoment] = useState<{ id: number; text: string; last: boolean } | null>(null);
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
        setMoment(null);
        setStep(next);
        // A new step starts at the top of its question and of the news (no offset carried over).
        scrollRef.current?.scrollTo({ y: 0, animated: false });
        newsScrollRef.current?.scrollTo({ y: 0, animated: false });
        void writeOnboardingStep(next).catch((error: unknown) => logger.warn('[onboarding] step not saved', { error: String(error) }));
    }, []);

    const advance = useCallback(() => {
        if (!step || !counts || !canAdvance(step, counts)) return;
        const next = nextStep(step);
        if (next) goTo(next);
    }, [step, counts, goTo]);

    // Read by the winning moment's end, two seconds after a render, so the latest is set after commit.
    const advanceRef = useRef(advance);
    useEffect(() => {
        advanceRef.current = advance;
    }, [advance]);

    // A winning moment when the step's count goes 0 to 1, and when it reaches 3. The first read on
    // entering a step is never a moment.
    const watched = !counts ? null : step === 'follow' ? counts.follows : step === 'facts' ? counts.facts : null;
    const lastCount = useRef<{ step: OnboardingStepId | null; n: number | null }>({ step: null, n: null });
    useEffect(() => {
        const before = lastCount.current.step === step ? lastCount.current.n : null;
        lastCount.current = { step, n: watched };
        if (before == null || watched == null) return;
        const kind = step === 'follow' ? 'firstFollow' : 'firstFact';
        const min = step === 'follow' ? MIN_FOLLOWS : MIN_FACTS;
        const text =
            before < min && watched >= min ? t('onboarding.v2.moments.third') : before === 0 && watched === 1 ? t(`onboarding.v2.moments.${kind}`) : null;
        if (text) setMoment((m) => ({ id: (m?.id ?? 0) + 1, text, last: watched >= min }));
    }, [step, watched, t]);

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

    /** The × on a pick's news group: a follow stops (the same delete as unticking it), a source loses its star. */
    const removeGroup = (group: OnboardingNewsGroup) => {
        const failed = (error: unknown) => logger.warn('[onboarding] pick not removed', { error: String(error) });
        if (group.kind === 'follow' && group.storyId) {
            void deleteTrackedStoryById(group.storyId).catch(failed);
        } else if (group.kind === 'sources' && group.source) {
            const { key, publisherId, names } = group.source;
            // Unset through the shared row writer, as Sources' own star does (it fetches the full name set).
            prefs
                .publisherRow({
                    publisherId: publisherId ?? key,
                    sourceNames: publisherId ? undefined : [...names],
                    rawName: group.subject ?? names[0] ?? key,
                })
                .onStar();
        }
    };

    const finish = useCallback(
        async (hours: number[]) => {
            try {
                await savePendingNotificationHours(hours);
                await markOnboardingDone();
            } catch (error) {
                logger.captureException(error, { tags: { component: 'OnboardingFlow', method: 'finish' } });
            }
            await clearOnboardingStep().catch(() => undefined);
            forgetMarkSpot();
            void finishInBackground(userId);
            onComplete();
        },
        [userId, onComplete],
    );

    return <View style={[styles.root, { backgroundColor: colors.base }]}>{renderStep()}</View>;

    function renderStep() {
        if (!step || !counts) return <StillMark />;

        if (step === 'meet') {
            return (
                <View style={styles.root} testID="onboarding-screen">
                    <MeetMeraStep onStart={() => goTo('country')} />
                </View>
            );
        }

        if (step === 'followIntro' || step === 'factsIntro' || step === 'sourcesIntro') {
            const intro = INTROS[step];
            const prev = previousStep(step);
            return (
                <View style={styles.root} testID="onboarding-screen">
                    <MessageStep
                        line={t(`onboarding.v2.${intro.key}.line`)}
                        button={t(`onboarding.v2.${intro.key}.continue`)}
                        onNext={() => goTo(intro.to)}
                        onBack={prev ? () => goTo(prev) : undefined}
                        testID={`onboarding-${intro.id}`}
                        buttonTestID={`onboarding-${intro.id}-continue`}
                    />
                </View>
            );
        }

        // A step calls onDone only after its own save resolved, before the live counts have seen the row, so
        // it moves on without the minimum check (`advance` would read the counts from before the save).
        const done = () => {
            const next = nextStep(step);
            if (next) goTo(next);
        };
        const props: StepProps = { userId, counts, news, onDone: done };
        const Question = step === 'notifications' ? null : QUESTION_STEPS[step];
        let action: TopBarAction | undefined;
        if (step === 'follow' || step === 'facts') {
            action = {
                kind: 'next',
                enabled: canAdvance(step, counts),
                onPress: advance,
                left: stillNeeded(step, counts),
                lockedToast: t(step === 'follow' ? 'onboarding.v2.top.lockedFollow' : 'onboarding.v2.top.lockedFacts'),
            };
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
                    <View
                        // shortcut: pads by the keyboard on both platforms (edge to edge, nothing resizes the
                        // window); if an Android build resizes for the keyboard, this doubles the gap there.
                        style={[styles.root, { paddingTop: insets.top, paddingBottom: keyboard }]}
                        testID="onboarding-screen"
                    >
                        <TopBar question={questionNumber(step) ?? 1} onBack={back} counter={counter} action={action} />
                        {/* The question keeps its natural height and stays put; it scrolls only when it alone is
                            taller than the space (very large text). */}
                        <ScrollView
                            ref={scrollRef}
                            style={styles.question}
                            keyboardShouldPersistTaps="handled"
                            contentContainerStyle={styles.questionContent}
                            testID={`onboarding-step-${step}`}
                            onScroll={notifyScrollTick}
                            scrollEventThrottle={16}
                            onContentSizeChange={notifyScrollTick}
                        >
                            {moment ? (
                                <WinningMoment
                                    key={moment.id}
                                    text={moment.text}
                                    onEnd={() => {
                                        setMoment(null);
                                        if (moment.last) advanceRef.current();
                                    }}
                                />
                            ) : null}
                            <Appear key={step} rise={0}>
                                {Question ? <Question {...props} /> : <NotificationsStep {...props} onFinish={(hours) => void finish(hours)} />}
                            </Appear>
                        </ScrollView>
                        {/* The news is only a preview: it gets the height left, keyboard up or down, and is the one
                            thing that scrolls. Sources and Notifications have none. */}
                        {step === 'sources' || step === 'notifications' ? null : (
                            <ScrollView
                                ref={newsScrollRef}
                                style={styles.fill}
                                keyboardShouldPersistTaps="handled"
                                contentContainerStyle={[styles.newsContent, { paddingBottom: keyboard > 0 ? 16 : insets.bottom + 24 }]}
                                testID="onboarding-news-scroll"
                                onScroll={notifyScrollTick}
                                scrollEventThrottle={16}
                                onContentSizeChange={notifyScrollTick}
                            >
                                <NewsArea groups={news.groups} onRetry={news.retry} onRemove={removeGroup} />
                            </ScrollView>
                        )}
                    </View>
                </GestureDetector>
            </OnboardingBackContext.Provider>
        );
    }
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
    fill: { flex: 1 },
    // Natural height, never more than the space: news (basis 0) gives way first.
    question: { flexGrow: 0, flexShrink: 1 },
    questionContent: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 20 },
    newsContent: { paddingHorizontal: 20, paddingTop: 4 },
});
