// The setup, one page at a time: where the reader lives, what else they read, whom they trust, each answer a
// tab in the Explore shown under the question; that preview then becomes the Explore page. Then stories, the
// Stories page, the optional trial offer (only to a reader who can have it) and the reminder hours. The only fact it writes is the
// home one (the country answer), for a reader with Mera AI on.
// A floating Continue (flow/continue.ts) moves on. Mounted only by OnboardingScreen (the one chokepoint).
//
// Resume: the step lives in the `onboarding_step` row (lib/onboarding-data/progress.ts), written on every
// move; everything else on screen is rebuilt from what the answers already saved.
// `markOnboardingStarted` still runs first: without the 'false' row a reader killed after one fact
// would relaunch as done (onboarding-done.ts). The route is restart-blocked, so no hold is taken.
//
// Finish is local first: pending hours, the done row, the step row cleared, then every
// server call in the background, and only then the route's onComplete (Feed, feed-sync, RTL restart).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Keyboard, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import { HEADER_TOP_PAD } from '@/components/custom/nav/PageStrip';
import type { PageId } from '@/components/custom/nav/page-registry';
import { Appear } from '@/components/ui/appear';
import { AccountService } from '@/lib/account-service';
import { ArticleService } from '@/lib/article-service';
import { authClient } from '@/lib/auth-client';
import { OnboardingStage } from '@/lib/generated/graphql-types';
import { reconcileAppLanguageWithPersona } from '@/lib/language-sync';
import logger from '@/lib/logger';
import { useMotionAllowed } from '@/lib/motion-gate';
import { loadPageOrders } from '@/lib/navigation/page-order';
import { ensurePushTokenRegistered } from '@/lib/notification-service';
import { releaseSplash } from '@/lib/splash-hold';
import { trialOnOffer, useServerTrialOffer } from '@/lib/subscription/trial';
import { useMeraAi } from '@/lib/subscription/use-mera-ai';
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
import { ContinueContext, type ContinueAction } from './flow/continue';
import { useOnboardingDirection } from './flow/direction';
import { dotNumber, nextStep, previousStep, type OnboardingStepId } from './flow/onboarding-step';
import { useHotTopics } from './flow/hot-topics';
import { useSetupTabs } from './flow/setup-tabs';
import type { StepProps } from './flow/step-props';
import { useKeyboardHeight } from './flow/use-keyboard-up';
import { markOnboardingDone, markOnboardingStarted } from './onboarding-done';
import LoadingMark from './mark/LoadingMark';
import ContinueButton from './parts/ContinueButton';
import RealPagePanel from './parts/RealPagePanel';
import SetupExplore from './parts/SetupExplore';
import StoriesPagePicture from './parts/StoriesPagePicture';
import TopBar from './parts/TopBar';
import { flushPendingNotificationHours, savePendingNotificationHours } from './pending-notification-hours';
import NotificationsStep from './steps/NotificationsStep';
import PlaceStep from './steps/PlaceStep';
import StoriesStep from './steps/StoriesStep';
import TrialStep, { type TrialStepProps } from './steps/TrialStep';
import TrustStep from './steps/TrustStep';

/** Bound on the finish's session lookup: better-auth's transport has no timeout of its own. */
const SESSION_LOOKUP_TIMEOUT_MS = 3_000;
const PLAN_WAIT_MS = 5_000;
/** A left-edge swipe this far goes back, like the stack's own edge swipe (decision 17). */
const EDGE_WIDTH = 24;
const SWIPE_BACK_PX = 60;
/** The floating Continue's height (54) and its gap to the edge (16) twice over: the lists scroll clear of it. */
const CONTINUE_CLEARANCE = 86;
const SIDE = 20;
/** The chips' own frame adds 5 above them: 16 from the input's line to the chips (owner: no gap). */
const CHIPS_TOP = 11;
/** A quick double tap must not act on the page its first tap brought in. */
export const TAP_LOCK_MS = 350;

/** What the "lives here" panel covers: the phone's screen reader reads the panel only. */
const BEHIND_PANEL = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const;

interface OnboardingFlowProps {
    /** Effective owner, resolved locally by the caller (session id, else `cached_user_id`). */
    userId: string;
    onComplete: () => void;
}

export default function OnboardingFlow({ userId, onComplete }: OnboardingFlowProps) {
    const { t } = useTranslation();
    const colors = useColors();
    const dir = useOnboardingDirection();
    const counts = useOnboardingCounts();
    const news = useOnboardingNews();
    const hotTopics = useHotTopics(counts?.country ?? null, news.groups);
    const registry = useMemo(() => createBackRegistry(), []);
    // The floating Continue: the page on screen registers its action here (null: no Continue).
    const [action, setAction] = useState<ContinueAction | null>(null);
    const continueRegistry = useMemo(() => ({ set: setAction }), []);

    const [step, setStep] = useState<OnboardingStepId | null>(null);
    /** Null while the row is read. */
    const [stored, setStored] = useState<OnboardingStepId | null>(null);
    const follows = counts?.follows ?? 0;

    // Asked for as setup opens, so the trial page never waits. It is offered to whom the locked For You
    // screen would offer it: Mera AI off and an eligible offer.
    const offer = useServerTrialOffer();
    const meraAi = useMeraAi();
    const trial = meraAi === 'off' && trialOnOffer(offer);
    // After a relaunch the plan may not be read yet: give it 5 s before the trial page is given up.
    const [planWaited, setPlanWaited] = useState(false);
    useEffect(() => {
        const timer = setTimeout(() => setPlanWaited(true), PLAN_WAIT_MS);
        return () => clearTimeout(timer);
    }, []);
    /** Settled that there is no trial here, for a reader resuming on its page. */
    const noTrial = !trial && (meraAi === 'on' || (offer !== undefined && (meraAi !== 'unknown' || planWaited)));
    const [articleCount, setArticleCount] = useState<number | null>(null);
    useEffect(() => {
        if (trial) void ArticleService.getRecentArticleCount().then(setArticleCount);
    }, [trial]);

    // Start Mera and the persona load behind whatever step opens (both idempotent), then read the row.
    useEffect(() => {
        let cancelled = false;
        warmOnboardingModels();
        startOnboardingBackgroundWork(userId);
        void (async () => {
            // The tabs write Explore's order, so its stored row is read before they exist.
            await Promise.all([markOnboardingStarted().catch(() => undefined), loadPageOrders()]);
            const row = await readOnboardingStep().catch((error: unknown): OnboardingStepId => {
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
        if (step || !stored || !counts) return;
        setStep(stored === 'storiesPage' && counts.follows === 0 ? 'follow' : stored);
    }, [step, stored, counts]);

    // The launch look (the held splash, the dark loading logo) ends with the first step on screen.
    const stepReady = !!step && !!counts;
    useEffect(() => {
        if (stepReady) releaseSplash('onboarding');
    }, [stepReady]);

    const lockedUntil = useRef(0);
    /** True once per lock: every button that changes the page asks it first. */
    const tapped = useCallback((): boolean => {
        const now = Date.now();
        if (now < lockedUntil.current) return false;
        lockedUntil.current = now + TAP_LOCK_MS;
        return true;
    }, []);

    // Again once the new page is drawn: a slow redraw must not eat the lock.
    useEffect(() => {
        if (step) lockedUntil.current = Date.now() + TAP_LOCK_MS;
    }, [step]);

    const goTo = useCallback((next: OnboardingStepId) => {
        Keyboard.dismiss();
        setStep(next);
        void writeOnboardingStep(next).catch((error: unknown) => logger.warn('[onboarding] step not saved', { error: String(error) }));
    }, []);

    /** Back closes an open overlay first, then goes one step back, the keyboard going with either; from the first page it leaves onboarding for the language screen. */
    const back = useCallback((): boolean => {
        if (!tapped()) return true;
        Keyboard.dismiss();
        if (registry.closeTop()) return true;
        const prev = step ? previousStep(step, follows, trial) : null;
        if (prev) {
            goTo(prev);
        } else {
            // Pushed, not replaced, so the language screen's own Back returns here.
            router.push('/logged-in/preferences/language');
        }
        return true;
    }, [registry, step, follows, trial, goTo, tapped]);

    // Only while the setup is on top: the language screen over it has its own Back.
    useFocusEffect(
        useCallback(() => {
            const sub = BackHandler.addEventListener('hardwareBackPress', back);
            return () => sub.remove();
        }, [back]),
    );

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

    const next = () => {
        const to = step && nextStep(step, follows, trial);
        if (to) goTo(to);
    };

    return (
        <ContinueContext.Provider value={continueRegistry}>
            <View style={[styles.fill, { backgroundColor: colors.base }]}>
                {step && counts ? (
                    <OnboardingBackContext.Provider value={registry}>
                        <GestureDetector gesture={edgeSwipe}>
                            <View style={styles.fill} testID="onboarding-screen">
                                <Page
                                    step={step}
                                    stepProps={{ userId, counts, news, hotTopics, onDone: next }}
                                    onBack={back}
                                    tapped={tapped}
                                    onFinish={(hours) => void finish(hours)}
                                    trial={{ offered: trial, gone: noTrial, articleCount }}
                                />
                            </View>
                        </GestureDetector>
                    </OnboardingBackContext.Provider>
                ) : (
                    <LoadingMark />
                )}
                {stepReady && action ? (
                    <ContinueButton label={action.label ?? t('onboarding.v2.top.continue')} enabled={action.enabled} onPress={() => tapped() && action.onPress()} />
                ) : null}
            </View>
        </ContinueContext.Provider>
    );
}

interface PageProps {
    step: OnboardingStepId;
    stepProps: StepProps;
    onBack: () => void;
    tapped: () => boolean;
    onFinish: (hours: number[]) => void;
    trial: Pick<TrialStepProps, 'offered' | 'gone' | 'articleCount'>;
}

/** The page on screen. Its own component, so the tabs start once Explore's stored order is known. */
function Page({ step, stepProps, onBack, tapped, onFinish, trial }: PageProps) {
    const { t } = useTranslation();
    const insets = useSafeAreaInsets();
    const keyboard = useKeyboardHeight();
    const motion = useMotionAllowed();
    const { counts, onDone } = stepProps;
    const tabs = useSetupTabs(counts.country);
    // The tabs whose news has answered: ready, empty, failed or offline, so a reader with no news is never stuck.
    const [settled, setSettled] = useState<readonly PageId[]>([]);
    const onSettled = useCallback((id: PageId) => setSettled((prev) => (prev.includes(id) ? prev : [...prev, id])), []);

    const explorePage = step === 'explorePage';
    const real = explorePage || step === 'storiesPage';
    const bottomClearance = CONTINUE_CLEARANCE + (keyboard > 0 ? 0 : insets.bottom);

    return (
        <>
            <View
                // shortcut: pads by the keyboard on both platforms (edge to edge, nothing resizes the
                // window); if an Android build resizes for the keyboard, this doubles the gap there.
                // Android's RN height leaves out the nav bar, which Continue's keyboard frame includes.
                style={[
                    styles.fill,
                    // The Stories page keeps its own safe area; the trial page's picture runs under the status bar.
                    { paddingTop: step === 'storiesPage' || step === 'trial' ? 0 : insets.top, paddingBottom: keyboard > 0 ? keyboard + (Platform.OS === 'android' ? insets.bottom : 0) : 0 },
                ]}
                {...(real ? BEHIND_PANEL : null)}
                testID="onboarding-page"
            >
                <Appear show={!real && step !== 'trial'} animateOnMount={false}>
                    <TopBar
                        page={dotNumber(step) ?? 1}
                        onBack={onBack}
                        // Skip on Notifications finishes with no reminder times.
                        onSkip={() => tapped() && (step === 'notifications' ? onFinish([]) : onDone())}
                        backIcon={step === 'live' ? 'language' : 'back'}
                    />
                </Appear>
                {step === 'live' || step === 'alsoRead' || step === 'trust' || explorePage ? (
                    // The question, its list and the preview are siblings: Android gives no touches to a list
                    // that hangs outside its parent.
                    <View key="explore" style={[styles.explore, explorePage ? null : styles.asking]}>
                        {step === 'trust' ? (
                            <TrustStep key={step} tabs={tabs} counts={counts} onDone={onDone} />
                        ) : explorePage ? null : (
                            // The open tab, not the home one: after a relaunch the home tab may not have been opened.
                            <PlaceStep key={step} kind={step} tabs={tabs} counts={counts} onDone={onDone} newsSettled={settled.includes(tabs.activeId)} />
                        )}
                        <Animated.View
                            key="preview"
                            style={[styles.preview, { marginTop: explorePage ? HEADER_TOP_PAD : CHIPS_TOP }]}
                            layout={motion ? LinearTransition.duration(150) : undefined}
                            testID="onboarding-preview"
                        >
                            <SetupExplore tabs={tabs} page={explorePage} bottomClearance={bottomClearance} onSettled={onSettled} />
                        </Animated.View>
                    </View>
                ) : step === 'follow' ? (
                    <Appear key={step} style={styles.fill}>
                        <StoriesStep {...stepProps} />
                    </Appear>
                ) : step === 'storiesPage' ? (
                    <Appear key={step} style={styles.fill}>
                        <StoriesPagePicture />
                    </Appear>
                ) : step === 'trial' ? (
                    <Appear key={step} style={styles.fill}>
                        <TrialStep {...trial} onBack={onBack} onDone={onDone} tapped={tapped} />
                    </Appear>
                ) : (
                    <ScrollView
                        key={step}
                        style={styles.fill}
                        keyboardShouldPersistTaps="handled"
                        contentContainerStyle={[styles.scrolled, { paddingBottom: bottomClearance }]}
                        testID="onboarding-step-notifications"
                        onScroll={notifyScrollTick}
                        scrollEventThrottle={16}
                        onContentSizeChange={notifyScrollTick}
                    >
                        <Appear>
                            <NotificationsStep {...stepProps} onFinish={onFinish} />
                        </Appear>
                    </ScrollView>
                )}
            </View>
            {real ? (
                <RealPagePanel
                    key={step}
                    tab={explorePage ? 'world' : 'stories'}
                    line={t(explorePage ? 'onboarding.v2.explorePage.line' : 'onboarding.v2.storiesPage.line')}
                    onContinue={() => tapped() && onDone()}
                />
            ) : null}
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
    fill: { flex: 1 },
    explore: { flex: 1, paddingHorizontal: SIDE },
    asking: { paddingTop: 8 },
    // The preview brings its own margins.
    preview: { flex: 1, marginHorizontal: -SIDE },
    scrolled: { paddingHorizontal: SIDE, paddingTop: 8 },
});
