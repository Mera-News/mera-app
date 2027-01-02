// Setup over the real app: which question, on and back, the screen each one opens, resume and finish.
// Mounted once in the logged-in layout; it draws while setup is on (OnboardingScreen turns it on).
//
// The question lives in the `onboarding_step` row, written on every move; everything else is what the
// answers already saved. The plan is read at each move, not from the render: the Mera AI page turns it on between
// the two. A plan still unread passes over nothing: the questions that need it give it 5 s each.
// Finish is local first: the done row, the step row cleared, then every server call in the background.
// A second run can be left at any question, by the card's x or by Back on the first one.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Keyboard, Platform, StyleSheet, View } from 'react-native';
import { router, useSegments } from 'expo-router';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { openPendingNotificationRoute } from '@/components/custom/auth/useLoggedInGate';
import { navigateToPage, navigateToTabScreen, popTab, setPendingPage } from '@/components/custom/nav/navigate-to-page';
import { tabRoute, type TabId } from '@/components/custom/nav/page-registry';
import {
    clearOnboardingStep,
    readOnboardingStep,
    startOnboardingBackgroundWork,
    useOnboardingCounts,
    useReadFacts,
    warmOnboardingModels,
    writeOnboardingStep,
} from '@/components/custom/onboarding/flow/deps';
import { useOnboardingDirection } from '@/components/custom/onboarding/flow/direction';
import { useAppHotTopics } from '@/components/custom/onboarding/flow/hot-topics';
import { isReminded, nextStep, previousStep, type StepContext } from '@/components/custom/onboarding/flow/onboarding-step';
import LoadingMark from '@/components/custom/onboarding/mark/LoadingMark';
import { markOnboardingDone, markOnboardingStarted } from '@/components/custom/onboarding/onboarding-done';
import { finishLanding } from '@/components/custom/onboarding/onboarding-landing';
import { flushPendingNotificationHours } from '@/components/custom/onboarding/pending-notification-hours';
import EndingStep from '@/components/custom/onboarding/steps/EndingStep';
import TrialStep from '@/components/custom/onboarding/steps/TrialStep';
import { openAddFactSheet, openFollowSheet, clearAppSheet, closeAppSheetThen, useAppSheet } from '@/components/custom/sheets/sheet-store';
import { AccountService } from '@/lib/account-service';
import { requestRestart, restartContext, useRestartHold } from '@/lib/app-restart';
import { markWhatsNewSeen } from '@/lib/ota-notice';
import { ArticleService } from '@/lib/article-service';
import { authClient } from '@/lib/auth-client';
import { deleteSetting } from '@/lib/database/services/setting-service';
import { OnboardingStage } from '@/lib/generated/graphql-types';
import { needsRtlRestart } from '@/lib/i18n';
import { reconcileAppLanguageWithPersona } from '@/lib/language-sync';
import logger from '@/lib/logger';
import { loadPageOrders } from '@/lib/navigation/page-order';
import { useTabBarTop } from '@/lib/navigation/tab-bar';
import { ensurePushTokenRegistered } from '@/lib/notification-service';
import {
    endSetup,
    noteSetupBefore,
    setSetupAsked,
    setSetupHandlers,
    setSetupStep,
    setupUserId,
    useSetupAgain,
    useSetupAsked,
    useSetupOn,
    useSetupStep,
    type SetupStep,
} from '@/lib/setup/setup-store';
import { releaseSplash } from '@/lib/splash-hold';
import { useAppLanguageStore } from '@/lib/stores/app-language-store';
import { useSubscriptionStore } from '@/lib/stores/subscription-store';
import { useUserStore } from '@/lib/stores/user-store';
import { markFreshStartDone } from '@/lib/subscription/fresh-start';
import { useServerTrialOffer } from '@/lib/subscription/trial';
import { getMeraAi, useMeraAi, useMeraAiOff } from '@/lib/subscription/use-mera-ai';
import { useColors } from '@/lib/theme/tokens';

import SetupCard from './SetupCard';
import SetupFocus from './SetupFocus';
import { clearTrialStartedHere, readTrialStartedHere, writeTrialStartedHere } from './trial-mark';
import { useSetupAdded } from './use-setup-added';

/** A quick double tap must not act on the question its first tap brought in. */
export const TAP_LOCK_MS = 350;
const PLAN_WAIT_MS = 5_000;
/** How long the first question waits for the tab bar to report its place. */
const BAR_WAIT_MS = 1_000;
/** The finish ends setup once the landing's tab is on screen, or after this. */
const LANDING_WAIT_MS = 2_000;
/** A closing sheet that has not reported itself gone by then is taken as gone. */
const SHEET_GONE_MS = 1_500;
/** What the Mera AI page waits, once the next screen is there, for the tab switch, a push or a sheet's way up. */
const REVEAL_MS = 500;
/** And at most, should the next screen never say it is there. */
const REVEAL_LIMIT_MS = 2_500;
/** The tab under each question that can follow the Mera AI page. */
const TAB_UNDER: Partial<Record<SetupStep, TabId>> = { follow: 'stories', facts: 'feed', notifications: 'you' };
const stay = () => {};
/** Bound on the finish's session lookup: better-auth's transport has no timeout of its own. */
const SESSION_LOOKUP_TIMEOUT_MS = 3_000;
/** iOS: the strip at the leading edge a swipe starts in, and how far it goes to count. */
const EDGE_WIDTH = 14;
const SWIPE_BACK_PX = 60;

/** The questions whose first Continue with nothing added asks "are you sure". */
const ASKS: readonly SetupStep[] = ['live', 'trust', 'follow', 'facts', 'notifications'];

/** The real screen under each question. Explore picks its side from the question itself. */
function openScreen(step: SetupStep): void {
    if (step === 'live' || step === 'trust') {
        popTab('world');
        router.navigate(tabRoute('world'));
    } else if (step === 'follow') navigateToPage('stories');
    else if (step === 'facts') navigateToPage('profile');
    else if (step === 'feed') navigateToPage('feed');
    else if (step === 'notifications') navigateToTabScreen('you', 'notifications');
}

/** Closes any sheet, then runs `after`. */
function closeSheetThen(after: () => void): void {
    Keyboard.dismiss();
    const leaving = useAppSheet.getState().sheet;
    closeAppSheetThen(after);
    // The "gone" event is not certain, and without it Continue would stay dead.
    if (leaving) setTimeout(() => useAppSheet.getState().sheet === leaving && clearAppSheet(), SHEET_GONE_MS);
}

/** True once per lock. The lock holds until what the tap changed is drawn, and counts from there. */
function useTapLock(): () => boolean {
    const lockedUntil = useRef(0);
    return useCallback(() => {
        if (Date.now() < lockedUntil.current) return false;
        lockedUntil.current = Infinity;
        setTimeout(() => {
            lockedUntil.current = Date.now() + TAP_LOCK_MS;
        }, 0);
        return true;
    }, []);
}

export default function SetupHost() {
    const userId = useSetupOn() ? setupUserId() : null;
    return userId ? <Setup key={userId} userId={userId} /> : null;
}

function Setup({ userId }: { userId: string }) {
    const colors = useColors();
    const dir = useOnboardingDirection();
    const insets = useSafeAreaInsets();
    // Without 'index': ['logged-in', 'app_container', <tab>] is a tab's root.
    const segments = (useSegments() as string[]).filter((s) => s !== 'index');
    const inApp = segments[1] === 'app_container';
    const tab = inApp ? (segments[2] as TabId | undefined) : undefined;
    const counts = useOnboardingCounts();
    const facts = useReadFacts();
    const step = useSetupStep();
    const again = useSetupAgain();
    const added = useSetupAdded(step);
    const asked = useSetupAsked();
    const sheet = useAppSheet((s) => s.sheet);
    const barTop = useTabBarTop();
    // Asked for as setup opens, so the Mera AI page never waits.
    useServerTrialOffer();
    const meraAi = useMeraAi();
    // Fetched ahead, so the story rows are there when the sheet opens. The places question may still bring a country.
    useAppHotTopics(counts?.country ?? null, !step || step === 'live');

    /** Null while the row is read. */
    const [stored, setStored] = useState<SetupStep | null>(null);
    const startedHere = useRef(false);

    // Start Mera and the persona load behind the first question, then read the row.
    useEffect(() => {
        let cancelled = false;
        warmOnboardingModels();
        if (!again) startOnboardingBackgroundWork(userId);
        // For the reminder question; unread, it is asked.
        else void useUserStore.getState().fetchUserPersona(userId).catch(() => undefined);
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
    }, [userId, again]);

    // The real screens cannot mirror themselves, so a right-to-left layout is restarted into before the
    // first question; never on a start that is itself a restart, so it cannot loop. Refused, setup goes on.
    // A second run starts from an app already laid out.
    const [directed, setDirected] = useState(again);
    useEffect(() => {
        if (!inApp || directed) return undefined;
        let cancelled = false;
        // After this commit, so the restart authority has seen the new route (setup's own refuses one).
        const timer = setTimeout(async () => {
            if (needsRtlRestart(useAppLanguageStore.getState().appLanguage) && !(await restartContext()).wasJsRestart) {
                await requestRestart('language');
            }
            if (!cancelled) setDirected(true);
        }, 0);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [inApp, directed]);

    // Only over the tabs: the language screen asks for its own restart, and a held one is dropped.
    // Released for the finish, whose landing asks for that restart again if this one was refused.
    const [over, setOver] = useState(false);
    useRestartHold(directed && !over && inApp, 'setup', 'hard');

    // Resume once the row and the saved counts have been read (never on a false zero) and the card's
    // place above the tab bar is known.
    const ready = directed && !!stored && !!counts && !!facts;
    const [barLate, setBarLate] = useState(false);
    useEffect(() => {
        if (!ready) return undefined;
        const timer = setTimeout(() => setBarLate(true), BAR_WAIT_MS);
        return () => clearTimeout(timer);
    }, [ready]);
    const barKnown = barTop !== null && barTop > insets.bottom;
    useEffect(() => {
        if (!step && ready && (barKnown || barLate)) setSetupStep(stored);
    }, [step, ready, stored, barKnown, barLate]);

    // The launch look ends with the first question on screen.
    useEffect(() => {
        if (step) releaseSplash('onboarding');
    }, [step]);

    // The screen under a new question, then (once its tab has focus) the sheet that answers it.
    const opened = useRef<SetupStep | null>(null);
    const sheetDecided = useRef<SetupStep | null>(null);
    useEffect(() => {
        if (!step || !inApp || opened.current === step) return;
        // The Notifications screen setup pushed, so Settings does not open on it later.
        if (opened.current === 'notifications') popTab('you');
        opened.current = step;
        sheetDecided.current = null;
        openScreen(step);
    }, [step, inApp]);
    const finishing = useRef(false);
    useEffect(() => {
        const openSheet =
            step === 'follow' && tab === 'stories' ? openFollowSheet : step === 'facts' && tab === 'feed' && meraAi === 'on' ? openAddFactSheet : null;
        // Once per arrival, and only with nothing added. While another sheet is leaving, an open is ignored.
        if (!openSheet || added === null || sheet || finishing.current || sheetDecided.current === step) return;
        sheetDecided.current = step;
        if (added === 0) openSheet();
    }, [step, tab, added, sheet, meraAi]);

    // What a returning reader already has is no answer of this run.
    useEffect(() => {
        if (again && step && added !== null) noteSetupBefore(step, added);
    }, [again, step, added]);

    // Something added: an answer all taken back starts at the question again.
    useEffect(() => {
        if (asked && added) setSetupAsked(false);
    }, [asked, added]);

    // A plan still unread gets 5 s from when a question that needs it opens. One that ran out of them is
    // passed over until the plan is read, so Back does not bounce off it.
    const needsAi = step === 'facts' || step === 'feed';
    const [waited, setWaited] = useState<SetupStep | null>(null);
    const gaveUp = useRef(new Set<SetupStep>());
    useEffect(() => {
        if (!needsAi) return undefined;
        const timer = setTimeout(() => {
            if (getMeraAi() === 'unknown') gaveUp.current.add(step);
            setWaited(step);
        }, PLAN_WAIT_MS);
        return () => {
            clearTimeout(timer);
            setWaited(null);
        };
    }, [step, needsAi]);
    const late = waited === step;

    // Once the Profile or Feed question is up, a plan that flickers off keeps the reader on it.
    const [aiShown, setAiShown] = useState(false);
    useEffect(() => {
        if (!needsAi) setAiShown(false);
        else if (meraAi === 'on') setAiShown(true);
    }, [needsAi, meraAi]);
    // The reader's own switch beats a trial started here.
    const aiOff = useMeraAiOff();
    const noAi = needsAi && (aiOff || (!aiShown && !startedHere.current && (meraAi === 'off' || (meraAi === 'unknown' && late))));
    const unfit = noAi || (step === 'feed' && facts?.length === 0);

    const context = (): StepContext => {
        const plan = getMeraAi();
        const unread = (s: SetupStep) => plan === 'unknown' && !gaveUp.current.has(s);
        return {
            // A trial started here leads to Profile, whatever the plan reads as for now.
            ai: !useSubscriptionStore.getState().aiOff && (startedHere.current || plan === 'on' || (unread('facts') && unread('feed'))),
            fact: !!facts?.length,
            reminded: again && isReminded(useUserStore.getState().userPersona),
        };
    };

    const [articleCount, setArticleCount] = useState<number | null>(null);
    useEffect(() => {
        void ArticleService.getRecentArticleCount().then(setArticleCount);
    }, []);
    const trialStarted = useCallback(() => {
        startedHere.current = true;
        void writeTrialStartedHere();
    }, []);

    const [landed, setLanded] = useState<TabId | null>(null);
    /** `left`: by the x, before the end, so the tour stays on offer. */
    const finish = async (left = false) => {
        if (finishing.current) return;
        finishing.current = true;
        setOver(true);
        // Bounded: the sheet's own close (a follow that lands now) can take the one "gone" call.
        let bound: ReturnType<typeof setTimeout> | undefined;
        await new Promise<void>((resolve) => {
            bound = setTimeout(resolve, SHEET_GONE_MS + 500);
            closeSheetThen(resolve);
        });
        clearTimeout(bound);
        // The Notifications screen setup pushed, so Settings does not open on it later.
        if (opened.current === 'notifications') popTab('you');
        try {
            await markOnboardingDone();
        } catch (error) {
            logger.captureException(error, { tags: { component: 'SetupHost', method: 'finish' } });
        }
        // New to the app: nothing in it is news to them.
        if (!again) await markWhatsNewSeen().catch(() => undefined);
        if (!left) await markFreshStartDone().catch(() => undefined);
        await clearOnboardingStep().catch(() => undefined);
        await clearTrialStartedHere();
        void finishInBackground(userId, again);
        // For you opens on Feed: Profile was the last page shown there.
        setPendingPage('feed');
        try {
            await finishLanding();
        } catch (error) {
            logger.captureException(error, { tags: { component: 'SetupHost', method: 'finishLanding' } });
        }
        // Whatever failed above, this ends setup: its cover never stays.
        setLanded(getMeraAi() === 'off' ? 'world' : 'feed');
    };
    // Off once the landing's tab is on screen, so the app behind setup wakes there.
    useEffect(() => {
        if (!landed) return undefined;
        const end = () => {
            endSetup();
            // A tap during setup waited for this, and a first run's start stopped short of it.
            void openPendingNotificationRoute(userId, () => false);
        };
        if (tab === landed) {
            end();
            return undefined;
        }
        const timer = setTimeout(end, LANDING_WAIT_MS);
        return () => clearTimeout(timer);
    }, [landed, tab, userId]);

    const move = (to: SetupStep) => {
        if (finishing.current) return;
        closeSheetThen(() => {
            setSetupStep(to);
            void writeOnboardingStep(to).catch((error: unknown) => logger.warn('[onboarding] step not saved', { error: String(error) }));
        });
    };
    const advance = () => {
        if (!step) return;
        const to = nextStep(step, context());
        if (to) move(to);
        else void finish();
    };

    const tapped = useTapLock();
    /** One question back; from the first one to the language screen, pushed so its own Back returns here, or on a
     *  second run out of setup. */
    const back = (): boolean => {
        // Nothing to go back to before the first question, or once the answers are in.
        if (!step || step === 'ending' || !tapped()) return true;
        Keyboard.dismiss();
        const prev = previousStep(step, context());
        if (prev) move(prev);
        else if (again) void finish(true);
        else router.push('/logged-in/preferences/language');
        return true;
    };
    const leave = () => {
        if (tapped()) void finish(true);
    };
    const hardwareBack = (): boolean => {
        // The language screen, or a screen pushed over the tabs or in one, pops itself.
        if (!inApp || (segments.length > 3 && step !== 'notifications')) return false;
        return back();
    };

    // The Mera AI page can say twice that it is done; only the first may move, or a question is skipped.
    const trialDone = () => {
        if (step === 'trial') advance();
    };

    // The latest closures for handlers that outlive a render. A layout effect, so a child's effect (the
    // trial page leaving by itself) already finds this render's.
    const latest = useRef({ advance, back, hardwareBack, trialDone, leave });
    useLayoutEffect(() => {
        latest.current = { advance, back, hardwareBack, trialDone, leave };
        setSetupHandlers({
            onContinue: () => {
                if (!tapped()) return;
                // A returning reader is not asked twice.
                if (!again && step && ASKS.includes(step) && added === 0 && !asked) setSetupAsked(true);
                else advance();
            },
            onBack: back,
            onLeave: leave,
        });
    });
    useEffect(() => () => setSetupHandlers(null), []);
    // Subscribed once: handlers added later (a field, a sheet) keep answering first.
    useEffect(() => {
        const sub = BackHandler.addEventListener('hardwareBackPress', () => latest.current.hardwareBack());
        return () => sub.remove();
    }, []);
    // Once, when the question stops fitting.
    useEffect(() => {
        if (unfit) latest.current.advance();
    }, [unfit]);
    // Leaving the Mera AI page, it stays up until the next question's screen (and sheet) are under it, so
    // the screen it came from never shows. Set in render: no frame goes without it.
    const [lastStep, setLastStep] = useState(step);
    const [covered, setCovered] = useState(false);
    if (lastStep !== step) {
        setLastStep(step);
        setCovered(lastStep === 'trial' && !!step && step in TAB_UNDER);
    }
    const sheetDue = added === 0 && (step === 'follow' || (step === 'facts' && meraAi === 'on'));
    const arrived =
        !!step && tab === TAB_UNDER[step] && added !== null && (!sheetDue || !!sheet) && (step !== 'notifications' || segments[3] === 'notifications');
    useEffect(() => {
        if (!covered) return undefined;
        const timer = setTimeout(() => setCovered(false), arrived ? REVEAL_MS : REVEAL_LIMIT_MS);
        return () => clearTimeout(timer);
    }, [covered, arrived]);

    const onDone = useCallback(() => latest.current.trialDone(), []);
    const onBack = useCallback(() => void latest.current.back(), []);
    const onLeave = useCallback(() => latest.current.leave(), []);
    const edgeSwipe = useMemo(
        () =>
            Gesture.Pan()
                .runOnJS(true)
                .activeOffsetX(dir.rtl ? -20 : 20)
                .onEnd((e) => {
                    if (e.translationX * (dir.rtl ? -1 : 1) > SWIPE_BACK_PX) onBack();
                })
                .withTestId('setup-edge-swipe'),
        [dir.rtl, onBack],
    );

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

    // Android's own edge swipe is its Back.
    const strip =
        Platform.OS === 'ios' ? (
            <GestureDetector gesture={edgeSwipe}>
                <View style={[styles.edge, dir.flip ? { end: 0 } : { start: 0 }]} />
            </GestureDetector>
        ) : null;

    if (step === 'trial' || step === 'ending' || covered) {
        return (
            <View
                style={[StyleSheet.absoluteFill, { backgroundColor: colors.base }]}
                pointerEvents={covered ? 'box-only' : 'auto'}
                accessibilityViewIsModal
                testID="setup-page"
            >
                {step === 'ending' ? (
                    <EndingStep onStart={() => void finish()} />
                ) : (
                    <TrialStep
                        articleCount={articleCount}
                        onStarted={trialStarted}
                        onBack={onBack}
                        onLeave={again ? onLeave : undefined}
                        onDone={covered ? stay : onDone}
                        tapped={tapped}
                    />
                )}
                {strip}
            </View>
        );
    }

    return (
        <>
            <SetupFocus step={step} added={added} sheet={!!sheet} />
            {strip}
            <SetupCard />
        </>
    );
}

/** The server half of the finish. Never holds the reader: each call is best effort, and the launch
 *  gate resends the hours on the next online start. */
async function finishInBackground(fallbackUserId: string, again: boolean): Promise<void> {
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
    // The server already knows this reader finished setup, and is not told they went through it again.
    if (again) return;
    void Promise.resolve(AccountService.advanceOnboardingStage(userId, OnboardingStage.Finished)).catch(quiet('stage'));
}

const styles = StyleSheet.create({
    edge: { position: 'absolute', top: 0, bottom: 0, width: EDGE_WIDTH },
});
