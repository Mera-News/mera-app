// The onboarding flow, one page at a time: Meet Mera, the world's news, then country, one or two
// follows, one or two facts, a recap, sources and notification hours. Each question is an ask page followed by a
// news page for its answer; a floating Continue (flow/continue.ts) moves on. Mounted only by
// OnboardingScreen (the one chokepoint).
//
// Resume: the step lives in the `onboarding_step` row (lib/onboarding-data/progress.ts), written on
// every move, so leaving the app or a kill comes back to the same step (a news page whose answer is gone
// reads as its ask page). With no usable row it starts at the first step whose minimum is unmet.
// `markOnboardingStarted` still runs first: without the 'false' row a reader killed after one fact
// would relaunch as done (onboarding-done.ts). The route is restart-blocked, so no hold is taken.
//
// Finish is local first, as before: pending hours, the done row, the step row cleared, then every
// server call in the background, and only then the route's onComplete (Feed, feed-sync, RTL restart).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Keyboard, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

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
    readOnboardingStep,
    startOnboardingBackgroundWork,
    useOnboardingCounts,
    useOnboardingNews,
    warmOnboardingModels,
    writeOnboardingStep,
} from './flow/deps';
import { ContinueContext, useContinue, type ContinueAction } from './flow/continue';
import { useOnboardingDirection } from './flow/direction';
import { pageGroup } from '@/lib/onboarding-data/news-groups';
import { usePickSlots, type PickSlot } from '@/lib/onboarding-data/slots';
import {
    dotNumber,
    firstUnmetStep,
    nextStep,
    previousStep,
    resolveStep,
    skipStep,
    type OnboardingStepId,
} from './flow/onboarding-step';
import { useHotTopics } from './flow/hot-topics';
import type { StepProps } from './flow/step-props';
import { useKeyboardHeight } from './flow/use-keyboard-up';
import { markOnboardingDone, markOnboardingStarted } from './onboarding-done';
import LoadingMark from './mark/LoadingMark';
import ContinueButton from './parts/ContinueButton';
import NewsPage from './parts/NewsPage';
import ScopePreview from './parts/ScopePreview';
import TopBar from './parts/TopBar';
import { flushPendingNotificationHours, savePendingNotificationHours } from './pending-notification-hours';
import CountryStep from './steps/CountryStep';
import FactsStep from './steps/FactsStep';
import FollowStep from './steps/FollowStep';
import MessageStep from './steps/MessageStep';
import NotificationsStep from './steps/NotificationsStep';
import SourcesStep from './steps/SourcesStep';

/** Bound on the finish's session lookup: better-auth's transport has no timeout of its own. */
const SESSION_LOOKUP_TIMEOUT_MS = 3_000;
/** A left-edge swipe this far goes back, like the stack's own edge swipe (decision 17). */
const EDGE_WIDTH = 24;
const SWIPE_BACK_PX = 60;
/** The floating Continue's height (54) and its gap to the edge (16) twice over: the ask pages scroll clear of it. */
const CONTINUE_CLEARANCE = 86;


/** The message screens besides Meet Mera: copy key and testID base (Continue leads to the next page). */
const INTROS = {
    followIntro: { key: 'followIntro', id: 'follow-intro' },
    factsIntro: { key: 'factsIntro', id: 'facts-intro' },
} as const;
const RECAP_ID = 'recap';

const ASK_STEPS = {
    country: CountryStep,
    follow1: FollowStep,
    follow2: FollowStep,
    fact1: FactsStep,
    fact2: FactsStep,
    sources: SourcesStep,
} as const;

/** The dedicated fact news pages and the page they show (the world page is the World list, ScopePreview). */
const NEWS_PAGES = {
    fact1News: { kind: 'fact', id: 'fact1', nth: 1, moment: 'onboarding.v2.moments.firstFact' },
    fact2News: { kind: 'fact', id: 'fact2', nth: 2, moment: 'onboarding.v2.moments.secondFact' },
} as const;

/** News rendered inline under the question on country and follow pages (no dedicated page). The
 *  country's is the World list for that country (ScopePreview). */
const INLINE_NEWS = {
    // No success line: "Mera knows where you live" read as creepy (owner).
    country: { kind: 'country', id: 'country' },
    follow1: { kind: 'follow', id: 'follow1', nth: 1, moment: 'onboarding.v2.moments.firstFollow' },
    follow2: { kind: 'follow', id: 'follow2', nth: 2, moment: 'onboarding.v2.moments.secondFollow' },
} as const;

/** A news page registers its Continue only once its data has settled (no Continue while loading). */
function NewsScreen({ onNext, ready, children }: { onNext: () => void; ready: boolean; children: React.ReactNode }) {
    useContinue(ready ? { enabled: true, onPress: onNext } : null);
    return <>{children}</>;
}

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
    const onboardingNews = useOnboardingNews();
    const slots = usePickSlots();
    const hotTopics = useHotTopics(counts?.country ?? null, onboardingNews.groups);
    const keyboard = useKeyboardHeight();
    const registry = useMemo(() => createBackRegistry(), []);
    const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
    // The floating Continue: the page on screen registers its action here (null: no Continue).
    const [action, setAction] = useState<ContinueAction | null>(null);
    const continueRegistry = useMemo(() => ({ set: setAction }), []);

    // The World or country list that has answered (`world`, `country:NL`): its page shows Continue.
    const [settledKey, setSettledKey] = useState<string | null>(null);
    // The fact news page whose preview shows cards or its settled empty line (`fact1News`): its page shows Continue.
    const [factShownStep, setFactShownStep] = useState<string | null>(null);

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
        setStep(stored ? resolveStep(stored, counts) : firstUnmetStep(counts));
    }, [step, stored, counts]);

    const goTo = useCallback((next: OnboardingStepId) => {
        Keyboard.dismiss();
        setStep(next);
        // A new page starts at the top (no offset carried over).
        scrollRef.current?.scrollTo({ y: 0, animated: false });
        void writeOnboardingStep(next).catch((error: unknown) => logger.warn('[onboarding] step not saved', { error: String(error) }));
    }, []);

    /** Back closes the keyboard or an open overlay first, then goes one step back; from the first page it leaves onboarding for the language screen. */
    const back = useCallback((): boolean => {
        if (Keyboard.isVisible()) {
            Keyboard.dismiss();
            return true;
        }
        if (registry.closeTop()) return true;
        const prev = step && counts ? previousStep(step, counts) : null;
        if (prev) {
            goTo(prev);
        } else {
            // The first page (world): back leaves onboarding for the language screen.
            // Pushed, not replaced, so the language screen's own Back returns here.
            router.push('/logged-in/preferences/language');
        }
        return true;
    }, [registry, step, counts, goTo]);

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

    return (
        <ContinueContext.Provider value={continueRegistry}>
            <View style={[styles.root, { backgroundColor: colors.base }]}>
                {renderStep()}
                {step && counts && action ? (
                    <ContinueButton label={action.label ?? t('onboarding.v2.top.continue')} enabled={action.enabled} onPress={action.onPress} />
                ) : null}
            </View>
        </ContinueContext.Provider>
    );

    function renderStep() {
        if (!step || !counts) return <LoadingMark />;

        if (step === 'followIntro' || step === 'factsIntro') {
            const intro = INTROS[step];
            const prev = previousStep(step, counts);
            const next = nextStep(step);
            return (
                <View style={styles.root} testID="onboarding-screen">
                    <MessageStep
                        line={t(`onboarding.v2.${intro.key}.line`)}
                        button={t(`onboarding.v2.${intro.key}.continue`)}
                        onNext={() => next && goTo(next)}
                        onBack={prev ? () => goTo(prev) : undefined}
                        testID={`onboarding-${intro.id}`}
                        buttonTestID={`onboarding-${intro.id}-continue`}
                    />
                </View>
            );
        }

        if (step === 'recap') {
            const prev = previousStep(step, counts);
            const next = nextStep(step);
            return (
                <View style={styles.root} testID="onboarding-screen">
                    <MessageStep
                        line={t('onboarding.v2.recap.line', {
                            stories: t('onboarding.v2.recap.stories', { count: counts.follows }),
                            facts: t('onboarding.v2.recap.facts', { count: counts.facts }),
                        })}
                        button={t('onboarding.v2.recap.continue')}
                        onNext={() => next && goTo(next)}
                        onBack={prev ? () => goTo(prev) : undefined}
                        testID={`onboarding-${RECAP_ID}`}
                        buttonTestID={`onboarding-${RECAP_ID}-continue`}
                        mark="button"
                    />
                </View>
            );
        }

        // A step calls onDone only after its own save resolved, before the live counts have seen the row, so
        // it moves on without looking at them.
        const next = nextStep(step);
        const skipTo = skipStep(step);
        const onDone = () => next && goTo(next);
        // Skip on Notifications finishes with no reminder times; elsewhere it skips the current step.
        const onSkip =
            step === 'notifications'
                ? () => void finish([])
                : () => skipTo && goTo(skipTo);
        const news = step in NEWS_PAGES ? NEWS_PAGES[step as keyof typeof NEWS_PAGES] : null;
        const inline = step in INLINE_NEWS ? INLINE_NEWS[step as keyof typeof INLINE_NEWS] : null;
        const newsMeta = news ?? inline;
        const nth = 'nth' in (newsMeta ?? {}) ? (newsMeta as { nth: 1 | 2 }).nth : step === 'follow2' || step === 'fact2' ? 2 : 1;
        const Ask = step === 'notifications' ? null : step in ASK_STEPS ? ASK_STEPS[step as keyof typeof ASK_STEPS] : null;
        const group = newsMeta ? pageGroup(onboardingNews.groups, newsMeta.kind, nth, slots[`${newsMeta.kind}${nth}` as PickSlot]) : undefined;
        // A fact page's Continue appears only once its preview shows cards or the settled empty line,
        // never over the loader (the group turns ready on rows the preview does not show yet).
        const newsReady = factShownStep === step;
        // Country and follow show Continue only once their news is on screen (owner); an empty or failed group
        // counts, so a reader with no news is never stuck.
        const newsShown = group != null && (group.cards.length > 0 || group.status === 'empty' || group.status === 'error' || group.status === 'offline');
        // World and country show Continue once their list has answered (ready, empty, error or offline;
        // the list reports a load hung past 15 s as error), keyed so a new country waits for its own list.
        const previewKey = step === 'world' ? 'world' : step === 'country' ? `country:${counts.country ?? ''}` : null;
        const previewSettled = previewKey !== null && settledKey === previewKey;
        const props: StepProps = { userId, counts, news: onboardingNews, nth, onDone, newsSettled: step === 'country' ? previewSettled : inline ? newsShown : true, hotTopics };
        // The inline news appears only once the step's answer is saved: no loader before the pick.
        const inlineAnswered =
            step === 'country' ? !!counts.country :
            step === 'follow1' ? counts.follows >= 1 :
            step === 'follow2' ? counts.follows >= 2 :
            false;

        return (
            <OnboardingBackContext.Provider value={registry}>
                <GestureDetector gesture={edgeSwipe}>
                    <View
                        // shortcut: pads by the keyboard on both platforms (edge to edge, nothing resizes the
                        // window); if an Android build resizes for the keyboard, this doubles the gap there.
                        // Android's RN height leaves out the nav bar, which Continue's keyboard frame includes.
                        style={[styles.root, { paddingTop: insets.top, paddingBottom: keyboard > 0 ? keyboard + (Platform.OS === 'android' ? insets.bottom : 0) : 0 }]}
                        testID="onboarding-screen"
                    >
                        <TopBar page={dotNumber(step) ?? 1} onBack={back} onSkip={onSkip} backIcon={step === 'world' ? 'language' : 'back'} />
                        {inline ? (
                            // Country and follow: the question stays pinned at its natural height,
                            // the news scrolls underneath it once the answer is saved (the ask registers its own Continue).
                            <View style={styles.fill}>
                                {/* Natural height, but scrolls once its rows outgrow the screen (ten hot rows, large text, the keyboard). */}
                                <ScrollView
                                    style={styles.inlineAsk}
                                    contentContainerStyle={styles.inlineAskContent}
                                    keyboardShouldPersistTaps="handled"
                                    testID={`onboarding-ask-${step}`}
                                >
                                    <Appear key={step}>
                                        {Ask ? <Ask {...props} /> : null}
                                    </Appear>
                                </ScrollView>
                                {inlineAnswered && inline.kind === 'country' ? (
                                    <ScopePreview
                                        country={counts.country}
                                        onSettled={() => setSettledKey(previewKey)}
                                        testID="onboarding-news-country"
                                    />
                                ) : inlineAnswered && inline.kind !== 'country' ? (
                                    <NewsPage
                                        kind={inline.kind}
                                        group={group}
                                        moment={'moment' in inline ? t(inline.moment) : undefined}
                                        testID={`onboarding-news-${inline.id}`}
                                    />
                                ) : null}
                            </View>
                        ) : step === 'world' ? (
                            <NewsScreen key={step} onNext={onDone} ready={previewSettled}>
                                <ScopePreview country={null} onSettled={() => setSettledKey('world')} testID="onboarding-news-world" />
                            </NewsScreen>
                        ) : news ? (
                            <NewsScreen key={step} onNext={onDone} ready={newsReady}>
                                <NewsPage
                                    kind={news.kind}
                                    group={group}
                                    moment={'moment' in news ? t(news.moment) : undefined}
                                    onShownChange={(shown) => setFactShownStep(shown ? step : null)}
                                    testID={`onboarding-news-${news.id}`}
                                />
                            </NewsScreen>
                        ) : (
                            <ScrollView
                                ref={scrollRef}
                                style={styles.fill}
                                keyboardShouldPersistTaps="handled"
                                contentContainerStyle={[styles.askContent, { paddingBottom: CONTINUE_CLEARANCE + (keyboard > 0 ? 0 : insets.bottom) }]}
                                testID={`onboarding-step-${step}`}
                                onScroll={notifyScrollTick}
                                scrollEventThrottle={16}
                                onContentSizeChange={notifyScrollTick}
                            >
                                <Appear key={step}>
                                    {Ask ? <Ask {...props} /> : <NotificationsStep {...props} onFinish={(hours) => void finish(hours)} />}
                                </Appear>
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
    askContent: { paddingHorizontal: 20, paddingTop: 8 },
    inlineAsk: { flexGrow: 0, flexShrink: 1 },
    inlineAskContent: { paddingHorizontal: 20, paddingTop: 8 },
});
