// Setup's question card: how far, one question, Back and Continue, and on a second run an x. Its light says how
// the question went: blue while it is open, green once something is added (on a second run, in that run), crimson at "are you sure". The host draws it over the screen, and a
// sheet in its own window.
import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import Animated, { Easing, FadeIn, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { TAB_ORDER, type TabId } from '@/components/custom/nav/page-registry';
import { useOnboardingDirection } from '@/components/custom/onboarding/flow/direction';
import { dotCount, dotNumber, isReminded } from '@/components/custom/onboarding/flow/onboarding-step';
import { useKeyboardHeight } from '@/components/custom/onboarding/flow/use-keyboard-up';
import { SHEET_MAX_SCALE } from '@/components/custom/onboarding/parts/BlankSentence';
import { useAppSheet } from '@/components/custom/sheets/sheet-store';
import { Appear } from '@/components/ui/appear';
import { useMotionAllowed } from '@/lib/motion-gate';
import { TAB_BAR_HEIGHT, useTabBarTop } from '@/lib/navigation/tab-bar';
import {
    backSetup,
    continueSetup,
    leaveSetup,
    reportSetupCardHeight,
    useSetupAgain,
    useSetupAsked,
    useSetupBefore,
    useSetupBubble,
    useSetupNextLit,
    useSetupStep,
    type SetupStep,
} from '@/lib/setup/setup-store';
import { useUserStore } from '@/lib/stores/user-store';
import { trialOnOffer, useServerTrialOffer } from '@/lib/subscription/trial';
import { useMeraAi, usePlanAi } from '@/lib/subscription/use-mera-ai';
import { useColors, useThemeMode } from '@/lib/theme/tokens';

import SetupRay from './SetupRay';
import { useSetupLook, type SetupTone } from './setup-look';
import { useSetupAdded } from './use-setup-added';

const WORDS = {
    live: { ask: 'onboarding.v2.country.newsSentence', skip: 'onboarding.v2.card.skipPlaces', added: 'onboarding.v2.card.placesAdded' },
    trust: { ask: 'onboarding.v2.sources.sentence', skip: 'onboarding.v2.card.skipPublications', added: 'onboarding.v2.card.publicationsAdded' },
    follow: { ask: 'onboarding.v2.card.stories', skip: 'onboarding.v2.card.skipStories', added: 'onboarding.v2.card.storiesFollowed' },
    trial: { ask: 'onboarding.v2.trial.title', skip: null, added: null },
    facts: { ask: 'onboarding.v2.card.profile', skip: 'onboarding.v2.card.skipProfile', added: 'onboarding.v2.card.factsAdded' },
    feed: { ask: 'onboarding.v2.card.feed', skip: null, added: null },
    notifications: { ask: 'onboarding.v2.notify.sentence', skip: 'onboarding.v2.card.skipReminder', added: 'onboarding.v2.card.timesAdded' },
    ending: { ask: 'onboarding.v2.ending.title', skip: null, added: null },
} as const;

/** The tab the card's arrow points at once something is added; on the Feed question at once. */
const TAB_OF: Partial<Record<SetupStep, TabId>> = { live: 'world', trust: 'world', follow: 'stories', facts: 'feed', feed: 'feed', notifications: 'you' };

const FADE_MS = 200;
/** From the green, or a question that starts with the ray, to the ray. */
const RAY_WAIT_MS = 600;
const GAP = 12;
const SIDE = 14;
const PAD = 20;
const ARROW = 14;
/** The x: its target, how far it stands into the card's margins, and its room from the bar. */
const LEAVE = 44;
const LEAVE_OUT = 12;
const LEAVE_GAP = 10;
/** Anything past Latin, Greek and Cyrillic: a script that needs the taller lines. */
const TALL = /[^\u0000-\u052F\u2000-\u206F]/;
/** iOS's bar floats this far in from the sides; Android's spans the window. */
const BAR_INSET = Platform.OS === 'ios' ? 20 : 0;

/** Draws `tone`; a new one is laid over the old, fades in, and then the old one goes. */
function Tones({ tone, children }: { tone: SetupTone; children: (tone: SetupTone) => React.ReactNode }) {
    const motion = useMotionAllowed();
    const [layers, setLayers] = useState([{ key: 0, tone }]);
    const top = layers[layers.length - 1];
    if (top.tone !== tone) setLayers([top, { key: top.key + 1, tone }]);
    useEffect(() => {
        if (layers.length === 1) return undefined;
        const timer = setTimeout(() => setLayers((l) => l.slice(-1)), FADE_MS);
        return () => clearTimeout(timer);
    }, [layers]);
    return (motion ? layers : layers.slice(-1)).map((layer) => (
        <Animated.View
            key={layer.key}
            entering={layer.key ? FadeIn.duration(FADE_MS).easing(Easing.linear) : undefined}
            style={[StyleSheet.absoluteFill, styles.untouched]}
        >
            {children(layer.tone)}
        </Animated.View>
    ));
}

/** Whether the ray runs round Continue: once nothing else is next, a moment after the card has said so, and as
 *  the bubble goes. A new question starts it anew. */
function useRayOn(step: SetupStep | null, may: boolean): boolean {
    const bubble = useSetupBubble() !== null;
    const next = useSetupNextLit();
    const sheet = useAppSheet((s) => s.sheet) !== null;
    const ready = may && !bubble && !next && !sheet;
    const [ran, setRan] = useState<SetupStep | null>(null);
    const bubbled = useRef(false);
    useEffect(() => {
        if (bubble) bubbled.current = true;
    }, [bubble]);
    useEffect(() => {
        if (!ready) return undefined;
        const timer = setTimeout(() => setRan(step), bubbled.current ? FADE_MS : RAY_WAIT_MS);
        bubbled.current = false;
        return () => {
            clearTimeout(timer);
            setRan(null);
        };
    }, [ready, step]);
    return ready && ran === step;
}

/** The questions done and this one, filled from the reading side. */
function Bar({ done, tone, rtl, less }: { done: number; tone: SetupTone; rtl: boolean; less: number }) {
    const colors = useColors();
    const { ink } = useSetupLook();
    const width = useWindowDimensions().width - 2 * (SIDE + PAD + 1) - less;
    const away = (1 - done) * width * (rtl ? 1 : -1);
    const x = useSharedValue(away);
    useEffect(() => {
        x.set(withTiming(away, { duration: FADE_MS }));
    }, [x, away]);
    const moved = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
    return (
        <View style={[styles.track, { backgroundColor: colors.line }]}>
            <Animated.View style={[styles.fill, moved]} testID="setup-card-fill">
                <Tones tone={tone}>{(c) => <View style={[styles.fill, { backgroundColor: ink[c] }]} testID={`setup-card-fill-${c}`} />}</Tones>
            </Animated.View>
        </View>
    );
}

/** Reads the store and the counts itself. At one place from the window's bottom, so it goes in a view that
 *  fills the window: over a screen, or with `inSheet` in a sheet's window. */
export default function SetupCard({ inSheet = false }: { inSheet?: boolean }): React.ReactElement | null {
    const { t } = useTranslation();
    const colors = useColors();
    const dir = useOnboardingDirection();
    const insets = useSafeAreaInsets();
    const { width, height, fontScale } = useWindowDimensions();
    const { ink, glow } = useSetupLook();
    // The design's border on dark, where the hairline token is too faint.
    const edge = useThemeMode() === 'light' ? colors.line : '#555555';
    const step = useSetupStep();
    const again = useSetupAgain();
    const total = useSetupAdded(step);
    const before = useSetupBefore(step);
    // On a second run only what this run adds: the question shows until then.
    const live = total === null ? null : Math.max(0, total - before);
    // A sheet keeps the count it opened with, or the words change as it closes.
    const [atOpen, setAtOpen] = useState<number | null>(null);
    if (inSheet && atOpen === null && live !== null) setAtOpen(live);
    const added = inSheet ? atOpen : live;
    const asked = useSetupAsked();
    const ai = useMeraAi();
    const offer = useServerTrialOffer();
    const canTurnOn = usePlanAi() === 'on' || trialOnOffer(offer);
    const reminded = useUserStore((s) => isReminded(s.userPersona)) && again;
    const measuredTop = useTabBarTop();
    const keyboard = useKeyboardHeight();
    // Gone while the keyboard is up, and until the count is read: never a false zero.
    const words = step ? WORDS[step] : null;
    const line =
        !words || added === null
            ? ''
            : added > 0 && words.added
              ? t(words.added, { count: added })
              : asked && words.skip
                ? t(words.skip)
                : t(words.ask).replace('{blank}', '').trim();
    const tone: SetupTone = added && words?.added ? 'green' : asked && words?.skip ? 'crimson' : 'blue';
    const ray = useRayOn(step, !inSheet && keyboard === 0 && (step === 'feed' || tone === 'green' || (again && !!total)));
    const shown = step !== null && added !== null && keyboard === 0;
    const tight = !TALL.test(line);
    const scroller = useRef<React.ComponentRef<typeof ScrollView>>(null);
    useEffect(() => scroller.current?.scrollTo({ y: 0, animated: false }), [line]);

    useEffect(() => {
        if (!inSheet && !shown) reportSetupCardHeight(0);
    }, [inSheet, shown]);
    useEffect(() => (inSheet ? undefined : () => reportSetupCardHeight(0)), [inSheet]);

    // A new question takes the screen reader to the card; new words on it are read out (Android's
    // live region does that itself).
    const said = useRef<React.ComponentRef<typeof Text>>(null);
    const spoken = useRef<SetupStep | null>(null);
    useEffect(() => {
        if (!shown || !line) return;
        if (spoken.current !== step) {
            spoken.current = step;
            if (said.current) AccessibilityInfo.sendAccessibilityEvent(said.current, 'focus');
        } else if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(line);
    }, [shown, step, line]);

    if (step === null || added === null) return null;

    const pages = dotCount(step, ai, canTurnOn, reminded);
    const page = dotNumber(step, pages);
    // A tab first reports the bare home-indicator inset: that is not the bar yet.
    const barTop = measuredTop !== null && measuredTop > insets.bottom ? measuredTop : insets.bottom + TAB_BAR_HEIGHT;
    const tab = TAB_OF[step];
    // `left` mirrors with the layout, as the native bar does.
    const arrowLeft = tab ? BAR_INSET + ((width - 2 * BAR_INSET) * (TAB_ORDER.indexOf(tab) + 0.5)) / TAB_ORDER.length - SIDE - ARROW / 2 : 0;

    const progress = page ? (
        <View style={styles.progress} accessible accessibilityLabel={t('onboarding.v2.top.step', { current: page, total: pages })}>
            <Bar done={page / pages} tone={tone} rtl={dir.rtl} less={again ? LEAVE - 2 * LEAVE_OUT + LEAVE_GAP : 0} />
        </View>
    ) : null;

    return (
        <Appear
            show={keyboard === 0}
            style={[styles.card, { backgroundColor: colors.surfaceRaised, borderColor: edge, bottom: barTop + GAP }]}
            onLayout={inSheet ? undefined : (e) => reportSetupCardHeight(e.nativeEvent.layout.height)}
            testID="setup-card"
        >
            <Tones tone={tone}>
                {(c) => <View style={[styles.glow, { boxShadow: glow(c === 'blue' ? 'asking' : 'said', c) }]} testID={`setup-card-glow-${c}`} />}
            </Tones>
            {again ? (
                <View style={[styles.head, { flexDirection: dir.row }]}>
                    <View style={styles.wrap}>{progress}</View>
                    <Pressable onPress={leaveSetup} accessibilityRole="button" accessibilityLabel={t('onboarding.v2.top.leave')} style={styles.leave} testID="setup-leave">
                        <MaterialIcons {...DECORATIVE_ICON_A11Y} name="close" size={22} color={colors.ink2} allowFontScaling={false} />
                    </Pressable>
                </View>
            ) : (
                progress
            )}
            {/* At large text the card grows upwards, then its words scroll. */}
            <ScrollView
                ref={scroller}
                style={[styles.scroll, { maxHeight: height * 0.3 }]}
                contentContainerStyle={[styles.words, step === 'notifications' && styles.shorter]}
                accessibilityLiveRegion="polite"
            >
                <View style={[styles.said, { flexDirection: dir.row }]}>
                    {tone === 'green' ? (
                        // Beside the first line, whatever the text size. The words already say it.
                        <Animated.View
                            entering={FadeIn.duration(FADE_MS).easing(Easing.linear)}
                            style={[styles.check, { height: (tight ? styles.lineTight : styles.line).lineHeight * Math.min(fontScale, SHEET_MAX_SCALE) }]}
                            accessibilityElementsHidden
                            importantForAccessibility="no-hide-descendants"
                            testID="setup-card-check"
                        >
                            <MaterialIcons name="check-circle" size={24} color={ink.green} allowFontScaling={false} />
                        </Animated.View>
                    ) : null}
                    <Text ref={said} maxFontSizeMultiplier={SHEET_MAX_SCALE} style={[asked && !added ? styles.asked : [styles.line, tight && styles.lineTight], styles.wrap, { color: colors.ink }, dir.text]} testID="setup-card-line">
                        {line}
                    </Text>
                </View>
                {step === 'facts' && !asked && !added ? (
                    <Text maxFontSizeMultiplier={SHEET_MAX_SCALE} style={[styles.more, tight && styles.moreTight, { color: colors.ink2 }, dir.text]}>{t('onboarding.v2.card.profileMore')}</Text>
                ) : null}
            </ScrollView>
            <View style={[styles.buttons, { flexDirection: dir.row }]}>
                {step === 'live' || step === 'ending' ? null : (
                    <Pressable onPress={backSetup} accessibilityRole="button" accessibilityLabel={t('onboarding.v2.top.back')} style={[styles.back, { borderColor: edge }]} testID="setup-back">
                        <MaterialIcons {...DECORATIVE_ICON_A11Y} name="chevron-left" size={28} color={colors.ink2} style={{ transform: [{ scaleX: dir.mirror }] }} testID="setup-back-chevron" />
                    </Pressable>
                )}
                <SetupRay on={ray} style={styles.onward}>
                    <Pressable onPress={continueSetup} accessibilityRole="button" style={[styles.button, { backgroundColor: colors.accent }]} testID="setup-continue">
                        <Text maxFontSizeMultiplier={SHEET_MAX_SCALE} style={[styles.label, { color: colors.onAccent }]}>
                            {t(step === 'ending' ? 'onboarding.v2.ending.start' : 'onboarding.v2.top.continue')}
                        </Text>
                    </Pressable>
                </SetupRay>
            </View>
            {(!!total || step === 'feed') && !inSheet && tab ? (
                <View style={[styles.arrow, { left: arrowLeft, backgroundColor: colors.surfaceRaised, borderColor: edge }]} testID="setup-card-arrow" />
            ) : null}
        </Appear>
    );
}

const styles = StyleSheet.create({
    card: {
        position: 'absolute',
        left: SIDE,
        right: SIDE,
        borderWidth: 1,
        borderRadius: 22,
        paddingHorizontal: PAD,
        paddingTop: 16,
        paddingBottom: 16,
    },
    untouched: { pointerEvents: 'none' },
    // Over the card's own border: the light starts at its outer edge.
    glow: { position: 'absolute', top: -1, bottom: -1, left: -1, right: -1, borderRadius: 22 },
    progress: { height: 6, justifyContent: 'center' },
    // The negative margins keep the card's height, and the x inside its edges so all of it can be tapped.
    head: { alignItems: 'center', gap: LEAVE_GAP, marginTop: -16, marginBottom: -19, zIndex: 1 },
    leave: { width: LEAVE, height: LEAVE, marginHorizontal: -LEAVE_OUT, alignItems: 'center', justifyContent: 'center' },
    track: { height: 4, borderRadius: 2, overflow: 'hidden' },
    fill: { height: 4, borderRadius: 2 },
    said: { gap: 8 },
    check: { justifyContent: 'center' },
    wrap: { flex: 1 },
    scroll: { flexGrow: 0, marginVertical: 12 },
    words: { minHeight: 84, justifyContent: 'center', gap: 4 },
    shorter: { minHeight: 72 },
    // A square turned on its corner: the two lower edges show under the card.
    arrow: {
        position: 'absolute',
        bottom: -ARROW / 2 - 1,
        width: ARROW,
        height: ARROW,
        borderRightWidth: 1,
        borderBottomWidth: 1,
        transform: [{ rotate: '45deg' }],
    },
    // Line heights of 1.4 and over: no script is clipped. The Tight ones are the design's, for TALL's others.
    // Bold: the drawing's browser draws its semibold this heavy.
    line: { fontSize: 23, lineHeight: 33, fontWeight: '700' },
    lineTight: { lineHeight: 30 },
    asked: { fontSize: 20, lineHeight: 28, fontWeight: '700' },
    more: { fontSize: 17, lineHeight: 24 },
    moreTight: { lineHeight: 22 },
    buttons: { alignItems: 'center', gap: 12 },
    onward: { flex: 1 },
    back: { width: 46, height: 46, borderRadius: 23, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
    button: { minHeight: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
    label: { fontSize: 17, lineHeight: 24, fontWeight: '600', textAlign: 'center' },
});
