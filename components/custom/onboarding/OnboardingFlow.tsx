// The setup, one page at a time: where they want news from, whom they trust, each answer a
// tab in the Explore shown under the question; that preview then becomes the Explore page. Then stories, the
// Stories page, the Mera AI page (the optional trial offer, or the plan already held), with Mera AI the first facts and
// the Profile page, the reminder hours and the ending.
// A floating Continue (flow/continue.ts) moves on. Mounted only by OnboardingScreen (the one chokepoint).
//
// Resume: the step lives in the `onboarding_step` row (lib/onboarding-data/progress.ts), written on every
// move; everything else on screen is rebuilt from what the answers already saved.
// `markOnboardingStarted` still runs first: without the 'false' row a reader killed after one fact
// would relaunch as done (onboarding-done.ts). The route is restart-blocked, so no hold is taken.
//
// The plan is read at each tap, not from the render: Try turns Mera AI on between the two. A plan still
// unread passes over nothing: the facts and trial pages open and give it 5 s each.
//
// Finish is local first: the done row, the step rows cleared, then every
// server call in the background, and only then the route's onComplete (Feed, feed-sync, RTL restart).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Keyboard, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import { HEADER_TOP_PAD } from '@/components/custom/nav/PageStrip';
import MeraLogo from '@/components/custom/MeraLogo';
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
import { getMeraAi, useMeraAi } from '@/lib/subscription/use-mera-ai';
import { useColors } from '@/lib/theme/tokens';
import { notifyScrollTick } from '@/lib/visibility-tick';

import { OnboardingBackContext, createBackRegistry } from './flow/back';
import {
    clearOnboardingStep,
    readOnboardingStep,
    startOnboardingBackgroundWork,
    useOnboardingCounts,
    useOnboardingNews,
    useReadFacts,
    warmOnboardingModels,
    writeOnboardingStep,
} from './flow/deps';
import { ContinueContext, type ContinueAction } from './flow/continue';
import { useOnboardingDirection } from './flow/direction';
import { dotCount, dotNumber, nextStep, previousStep, type OnboardingStepId, type StepContext } from './flow/onboarding-step';
import { useHotTopics } from './flow/hot-topics';
import { clearSetupFacts, readTrialStartedHere, writeTrialStartedHere } from './flow/setup-facts-row';
import { useSetupTabs } from './flow/setup-tabs';
import type { StepProps } from './flow/step-props';
import { useKeyboardHeight } from './flow/use-keyboard-up';
import { markOnboardingDone, markOnboardingStarted } from './onboarding-done';
import LoadingMark from './mark/LoadingMark';
import ContinueButton from './parts/ContinueButton';
import ProfilePagePicture from './parts/ProfilePagePicture';
import RealPagePanel from './parts/RealPagePanel';
import SetupExplore from './parts/SetupExplore';
import StoriesPagePicture from './parts/StoriesPagePicture';
import TopBar from './parts/TopBar';
import { flushPendingNotificationHours, savePendingNotificationHours } from './pending-notification-hours';
import EndingStep from './steps/EndingStep';
import NotificationsStep from './steps/NotificationsStep';
import PlaceStep from './steps/PlaceStep';
import SetupFacts from './steps/SetupFacts';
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

    // Asked for as setup opens, so the trial page never waits. The offer goes to whom the locked For You
    // screen would offer it: Mera AI off and an eligible offer. A reader with Mera AI on sees the page too,
    // unless they started the trial on it.
    const offer = useServerTrialOffer();
    const meraAi = useMeraAi();
    const trial = meraAi === 'off' && trialOnOffer(offer);
    // A plan still unread gets 5 s from when a page that needs it opens. A page that ran out of them is
    // passed over until the plan is read, so Back does not bounce off it.
    const [waited, setWaited] = useState<OnboardingStepId | null>(null);
    const gaveUp = useRef(new Set<OnboardingStepId>());
    useEffect(() => {
        if (step !== 'facts' && step !== 'trial') return undefined;
        const timer = setTimeout(() => {
            if (getMeraAi() === 'unknown') gaveUp.current.add(step);
            setWaited(step);
        }, PLAN_WAIT_MS);
        return () => {
            clearTimeout(timer);
            setWaited(null);
        };
    }, [step]);
    const late = waited === step;
    // Read before the step row, so a resume knows it.
    const startedHere = useRef(false);
    const trialStarted = useCallback(() => {
        startedHere.current = true;
        void writeTrialStartedHere();
    }, []);
    /** Known that there is nothing to show: no plan and an answered offer that is none. */
    const knownNoTrial = meraAi === 'off' && offer !== undefined && !trialOnOffer(offer);
    const noTrial = startedHere.current || (!trial && meraAi !== 'on' && (knownNoTrial || late));
    const [articleCount, setArticleCount] = useState<number | null>(null);
    useEffect(() => {
        if (trial || meraAi === 'on') void ArticleService.getRecentArticleCount().then(setArticleCount);
    }, [trial, meraAi]);

    // Null until first read. A page the reader cannot have (a resume, or Mera AI turned off) goes to the next
    // one. A plan that turns on after the facts were passed over moves nobody.
    const facts = useReadFacts();
    // Once the facts page is up, a plan that flickers off keeps the reader and their words on it.
    const [factsShown, setFactsShown] = useState(false);
    useEffect(() => {
        if (step !== 'facts') setFactsShown(false);
        else if (meraAi === 'on') setFactsShown(true);
    }, [step, meraAi]);
    const showFacts = factsShown || meraAi === 'on';
    const noAi = meraAi === 'off' || (meraAi === 'unknown' && late);
    const unfit = (step === 'facts' && !showFacts && noAi) || (step === 'profilePage' && (meraAi === 'off' || facts?.length === 0));
    const context = (): StepContext => {
        const plan = getMeraAi();
        const unread = (page: OnboardingStepId) => plan === 'unknown' && !gaveUp.current.has(page);
        return {
            follows,
            trial: !startedHere.current && (unread('trial') || plan === 'on' || (plan === 'off' && (offer === undefined || trialOnOffer(offer)))),
            ai: plan === 'on' || unread('facts'),
            hasFacts: !!facts?.length,
        };
    };

    // Start Mera and the persona load behind whatever step opens (both idempotent), then read the row.
    useEffect(() => {
        let cancelled = false;
        warmOnboardingModels();
        startOnboardingBackgroundWork(userId);
        void (async () => {
            // The tabs write Explore's order, so its stored row is read before they exist.
            const [, , started] = await Promise.all([markOnboardingStarted().catch(() => undefined), loadPageOrders(), readTrialStartedHere()]);
            startedHere.current = started;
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
    /** True once per lock: every button that changes the page asks it first. The lock holds until what the
     *  tap changed (a page, or a part of one) is drawn, and counts from there: a slow redraw cannot eat it. */
    const tapped = useCallback((): boolean => {
        if (Date.now() < lockedUntil.current) return false;
        lockedUntil.current = Infinity;
        setTimeout(() => {
            lockedUntil.current = Date.now() + TAP_LOCK_MS;
        }, 0);
        return true;
    }, []);

    const goTo = useCallback((next: OnboardingStepId) => {
        Keyboard.dismiss();
        setStep(next);
        void writeOnboardingStep(next).catch((error: unknown) => logger.warn('[onboarding] step not saved', { error: String(error) }));
    }, []);

    /** Back closes an open overlay first, then goes one step back, the keyboard going with either; from the first page it leaves onboarding for the language screen. */
    const back = useCallback((): boolean => {
        // The answers are in: nothing to go back to.
        if (step === 'ending') return true;
        if (!tapped()) return true;
        Keyboard.dismiss();
        if (registry.closeTop()) return true;
        const prev = step ? previousStep(step, context()) : null;
        if (prev) {
            goTo(prev);
        } else {
            // Pushed, not replaced, so the language screen's own Back returns here.
            router.push('/logged-in/preferences/language');
        }
        return true;
        // eslint-disable-next-line react-hooks/exhaustive-deps -- context() reads only what is listed
    }, [registry, step, follows, offer, facts, goTo, tapped]);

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

    useEffect(() => {
        const to = unfit && step ? nextStep(step, context()) : null;
        if (to) goTo(to);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the page stops fitting
    }, [unfit]);

    const finished = useRef(false);
    const finish = useCallback(async () => {
        if (finished.current) return;
        finished.current = true;
        try {
            await markOnboardingDone();
        } catch (error) {
            logger.captureException(error, { tags: { component: 'OnboardingFlow', method: 'finish' } });
        }
        await clearOnboardingStep().catch(() => undefined);
        await clearSetupFacts();
        void finishInBackground(userId);
        onComplete();
    }, [userId, onComplete]);

    /** The reminder is left: its hours are kept now, so they outlive a relaunch on the ending. */
    const remind = (hours: number[]) => {
        void savePendingNotificationHours(hours);
        goTo('ending');
    };

    const next = () => {
        const to = step && nextStep(step, context());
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
                                    onFinish={remind}
                                    onStart={() => void finish()}
                                    ai={meraAi === 'on'}
                                    showFacts={showFacts}
                                    trial={{ offered: trial, gone: noTrial, articleCount, onStarted: trialStarted }}
                                    skip={action?.onSkip}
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
    /** Leaving the reminder. */
    onFinish: (hours: number[]) => void;
    /** The ending's button. */
    onStart: () => void;
    ai: boolean;
    /** The plan allows the facts page; while it is read, Mera's mark stands in. */
    showFacts: boolean;
    trial: Pick<TrialStepProps, 'offered' | 'gone' | 'articleCount' | 'onStarted'>;
    /** The page's own Skip, when it stays on the page. */
    skip?: () => void;
}

/** The page on screen. Its own component, so the tabs start once Explore's stored order is known. */
function Page({ step, stepProps, onBack, tapped, onFinish, onStart, ai, showFacts, trial, skip }: PageProps) {
    const { t } = useTranslation();
    const insets = useSafeAreaInsets();
    const keyboard = useKeyboardHeight();
    const motion = useMotionAllowed();
    const { counts, onDone } = stepProps;
    const tabs = useSetupTabs(step === 'live' ? counts.country : null);
    // The tabs whose news has answered: ready, empty, failed or offline, so a reader with no news is never stuck.
    const [settled, setSettled] = useState<readonly PageId[]>([]);
    const onSettled = useCallback((id: PageId) => setSettled((prev) => (prev.includes(id) ? prev : [...prev, id])), []);

    const explorePage = step === 'explorePage';
    const profilePage = step === 'profilePage';
    const real = explorePage || profilePage || step === 'storiesPage';
    // These draw under the status bar, or keep their own safe area.
    const fullHeight = step === 'storiesPage' || profilePage || step === 'trial' || step === 'ending';
    // While the plan is read, the facts page keeps its dot.
    const dotsAi = ai || step === 'facts';
    const bottomClearance = CONTINUE_CLEARANCE + (keyboard > 0 ? 0 : insets.bottom);

    return (
        <>
            <View
                // shortcut: pads by the keyboard on both platforms (edge to edge, nothing resizes the
                // window); if an Android build resizes for the keyboard, this doubles the gap there.
                // Android's RN height leaves out the nav bar, which Continue's keyboard frame includes.
                style={[
                    styles.fill,
                    { paddingTop: fullHeight ? 0 : insets.top, paddingBottom: keyboard > 0 ? keyboard + (Platform.OS === 'android' ? insets.bottom : 0) : 0 },
                ]}
                {...(real ? BEHIND_PANEL : null)}
                testID="onboarding-page"
            >
                <Appear show={!real && step !== 'trial' && step !== 'ending'} animateOnMount={false}>
                    <TopBar
                        page={dotNumber(step, dotsAi) ?? 1}
                        pages={dotCount(dotsAi)}
                        onBack={onBack}
                        // Skip on Notifications leaves no reminder times.
                        onSkip={() => tapped() && (skip ? skip() : step === 'notifications' ? onFinish([]) : onDone())}
                        backIcon={step === 'live' ? 'language' : 'back'}
                    />
                </Appear>
                {step === 'live' || step === 'trust' || explorePage ? (
                    // The question, its list and the preview are siblings: Android gives no touches to a list
                    // that hangs outside its parent.
                    <View key="explore" style={[styles.explore, explorePage ? null : styles.asking]}>
                        {step === 'trust' ? (
                            <TrustStep key={step} tabs={tabs} counts={counts} onDone={onDone} />
                        ) : explorePage ? null : (
                            // The open tab, not the home one: after a relaunch the home tab may not have been opened.
                            <PlaceStep key={step} kind="live" tabs={tabs} counts={counts} onDone={onDone} newsSettled={settled.includes(tabs.activeId)} />
                        )}
                        <Animated.View
                            key="preview"
                            style={[styles.preview, { marginTop: explorePage ? HEADER_TOP_PAD : CHIPS_TOP }]}
                            layout={motion ? LinearTransition.duration(150) : undefined}
                            // A touch outside the publication list closes it (it closes on blur).
                            onTouchStart={step === 'trust' ? () => Keyboard.dismiss() : undefined}
                            testID="onboarding-preview"
                        >
                            <SetupExplore tabs={tabs} page={explorePage} own={step === 'trust' ? 'publication' : 'place'} bottomClearance={bottomClearance} onSettled={onSettled} />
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
                ) : profilePage ? (
                    <Appear key={step} style={styles.fill}>
                        <ProfilePagePicture />
                    </Appear>
                ) : step === 'facts' ? (
                    <Appear key={step} style={styles.fill}>
                        {showFacts ? (
                            <SetupFacts {...stepProps} />
                        ) : (
                            <View style={styles.planWait} testID="setup-facts-plan">
                                <MeraLogo size={56} animated scrollCards />
                            </View>
                        )}
                    </Appear>
                ) : step === 'ending' ? (
                    <Appear key={step} style={styles.fill}>
                        <EndingStep withAi={ai} onStart={onStart} />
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
                    tab={explorePage ? 'world' : profilePage ? 'feed' : 'stories'}
                    line={t(explorePage ? 'onboarding.v2.explorePage.line' : profilePage ? 'onboarding.v2.profilePage.line' : 'onboarding.v2.storiesPage.line')}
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
    planWait: { flex: 1, alignItems: 'center', justifyContent: 'center' },
    explore: { flex: 1, paddingHorizontal: SIDE },
    asking: { paddingTop: 8 },
    // The preview brings its own margins.
    preview: { flex: 1, marginHorizontal: -SIDE },
    scrolled: { paddingHorizontal: SIDE, paddingTop: 8 },
});
