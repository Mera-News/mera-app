// The wait for a followed story's headlines (owner, "the run"): blank headlines run past and come to rest as
// the real cards, which ride in on the same strip. All movement is one clock on the UI thread; still under
// Lite and Reduce Motion. Nothing found and a lost connection are lines under or over the same strip.
import React, { useContext, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, {
    cancelAnimation,
    Easing,
    useAnimatedStyle,
    useSharedValue,
    withTiming,
} from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { SheetBodyEnd } from '@/components/custom/sheets/TallSheet';
import StateGlyph from '@/components/custom/state-glyph/StateGlyph';
import { appearIn, appearOut } from '@/components/ui/appear/presets';
import { APPEAR } from '@/components/ui/appear/tokens';
import { useAnimationsActive } from '@/lib/hooks/use-is-focused-safe';
import { useMotionAllowed } from '@/lib/motion-gate';
import { useColors } from '@/lib/theme/tokens';
import { notifyScrollTick } from '@/lib/visibility-tick';

import { useOnboardingDirection } from '../flow/direction';

/** The strip comes to rest this long after the headlines are on the phone. */
const SETTLE_MS = 400;
const LATE_MS = 8_000;
/** Longer than any wait: the clock is cancelled, never run out. */
const RUN_MS = 600_000;
const ROW = 92;
/** The strip repeats every eight rows; a window's worth more keeps the bottom edge filled through the loop. */
const WIDTHS = [
    [220, 180], [300, 120], [210, 236], [280, 200], [310, 60], [170, 170], [270, 90], [240, 150],
];
const LOOP = WIDTHS.length * ROW;
/** Onboarding's Continue (52, and 16 on both sides) comes in under the loading line, not over it. */
const CONTINUE_CLEARANCE = 84;

export default function NewsRun({
    children,
    nothing,
    problem,
    nothingSpoken,
    embedded,
}: {
    /** The cards, or null while there are none. */
    children: React.ReactNode;
    /** The keep-watching line, or null while the news may still come. */
    nothing: React.ReactNode;
    /** The offline or failure line, already translated. */
    problem: string | null;
    /** Read out when nothing was found; the story line by default. */
    nothingSpoken?: string;
    embedded?: boolean;
}) {
    const { t } = useTranslation();
    const colors = useColors();
    const dir = useOnboardingDirection();
    const motion = useMotionAllowed();
    const active = useAnimationsActive();
    const insets = useSafeAreaInsets();
    const { height: windowHeight } = useWindowDimensions();
    const sheetEnd = useContext(SheetBodyEnd);
    const arrived = children != null;
    const gone = !arrived && nothing != null;
    // Cards already there on arrival: no run at all.
    const [waited] = useState(!arrived && !gone);
    const [done, setDone] = useState(!waited);
    const [late, setLate] = useState(false);
    const [height, setHeight] = useState(windowHeight);
    const clock = useSharedValue(0);
    const land = useSharedValue(waited ? 0 : 1);

    const running = motion && active && !arrived && !gone && !problem;
    useEffect(() => {
        if (!running) return;
        // Carries on from where it stopped, never restarts.
        clock.set(withTiming(clock.get() + RUN_MS, { duration: RUN_MS, easing: Easing.linear }));
        return () => cancelAnimation(clock);
    }, [running, clock]);

    useEffect(() => {
        if (!arrived || done) return;
        if (motion) land.set(withTiming(1, { duration: SETTLE_MS, easing: Easing.bezier(0.2, 0.2, 0.2, 1) }));
        const id = setTimeout(
            () => {
                setDone(true);
                // Cards that mounted below the screen only translate once told to look again.
                notifyScrollTick();
            },
            motion ? SETTLE_MS : APPEAR.in,
        );
        return () => clearTimeout(id);
    }, [arrived, done, motion, land]);

    useEffect(() => {
        if (!waited) return;
        const id = setTimeout(() => setLate(true), LATE_MS);
        return () => clearTimeout(id);
    }, [waited]);

    // The start, the result and a failure are spoken; "Still looking" is not.
    const spoken = arrived
        ? // Setup draws no "A few headlines", so it does not say it either; a sheet has the heading.
          t(embedded ? 'onboarding.v2.news.heading' : 'common.articles')
        : gone
          ? (nothingSpoken ?? t('onboarding.v2.news.watchingStory'))
          : (problem ?? t('onboarding.v2.news.fetching'));
    const last = useRef('');
    useEffect(() => {
        const resumed = last.current !== '' && spoken === t('onboarding.v2.news.fetching');
        if (waited && spoken !== last.current && !resumed) AccessibilityInfo.announceForAccessibility(spoken);
        last.current = spoken;
    }, [waited, spoken, t]);

    const strip = useAnimatedStyle(() => {
        const s = clock.value / 1000;
        // Fast at first, easing to a slow drift: 400 points a second down to 46.
        const ran = 46 * s + 354 * 5 * (1 - Math.exp(-s / 5));
        return { transform: [{ translateY: motion ? -((ran + land.value * height) % LOOP) : 0 }] };
    });
    const cards = useAnimatedStyle(() => ({
        transform: [{ translateY: motion ? (1 - land.value) * height : 0 }],
    }));

    const rows = Array.from({ length: WIDTHS.length + Math.ceil(windowHeight / ROW) }, (_, i) => WIDTHS[i % WIDTHS.length]);
    const bar = (width: number, h: number, top: number, color: string) => (
        <View
            style={{ width, maxWidth: '100%', height: h, marginTop: top, borderRadius: h / 3, backgroundColor: color, alignSelf: dir.rtl ? 'flex-end' : 'flex-start' }}
        />
    );

    return (
        // In a sheet the run goes on through the space under the body's content, to the sheet's edge or its buttons.
        <View testID="news-run-root" style={embedded ? [styles.grow, !done && !gone && { marginBottom: -sheetEnd }] : styles.flex}>
            <View
                testID="news-area"
                style={[embedded ? styles.grow : styles.flex, styles.clip, embedded && !done && !gone && styles.floor]}
                // Held once the cards are in: the buttons coming in must not cut the landing short.
                onLayout={arrived ? undefined : (e) => setHeight(e.nativeEvent.layout.height)}
            >
                {!done && !gone ? (
                    <Animated.View
                        testID="news-run"
                        style={[styles.strip, embedded && styles.stripEmbedded, strip]}
                        exiting={appearOut()}
                        pointerEvents="none"
                        accessibilityElementsHidden
                        importantForAccessibility="no-hide-descendants"
                    >
                        {rows.map(([a, b], i) => (
                            <View key={i} style={styles.row}>
                                {bar(58, 7, 8, colors.line)}
                                {bar(a, 12, 12, colors.surfaceRaised)}
                                {bar(b, 12, 9, colors.surfaceRaised)}
                            </View>
                        ))}
                    </Animated.View>
                ) : null}
                {arrived ? (
                    <Animated.View
                        testID="news-cards"
                        entering={waited && !motion ? appearIn() : undefined}
                        // Opaque while the strip is still under it.
                        style={[
                            embedded ? styles.grow : styles.flex,
                            !done && { backgroundColor: embedded ? colors.modalBase : colors.base },
                            cards,
                        ]}
                    >
                        {children}
                    </Animated.View>
                ) : gone ? (
                    <Animated.View style={embedded ? null : styles.flex} entering={waited ? appearIn() : undefined}>
                        {nothing}
                    </Animated.View>
                ) : null}
            </View>
            {!arrived && !gone ? (
                <View
                    // Over the run, on its own ground, so the run fills the page down to the edge.
                    style={[styles.foot, embedded && styles.stripEmbedded, { bottom: embedded ? sheetEnd : insets.bottom + CONTINUE_CLEARANCE }]}
                    accessible
                    accessibilityRole="progressbar"
                    accessibilityLabel={problem ?? t('onboarding.v2.news.fetching')}
                    testID="onboarding-news-loading"
                >
                    <View style={[styles.pill, { backgroundColor: colors.surface, borderColor: colors.line }]}>
                        <StateGlyph kind="tray" size={16} color={colors.ink2} moving={!problem} />
                        <Text style={[styles.stage, { color: colors.ink2 }, dir.text, styles.centred]}>
                            {problem ?? t(late ? 'onboarding.v2.news.stillLooking' : 'onboarding.v2.news.fetching')}
                        </Text>
                    </View>
                </View>
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },
    grow: { flexGrow: 1 },
    // The gap under the heading, for the run and the cards alike.
    clip: { overflow: 'hidden', marginTop: 4 },
    // A small phone with large text and a long title: the body scrolls before the run gets smaller than this.
    floor: { minHeight: 2 * ROW },
    strip: { position: 'absolute', top: 0, left: 20, right: 20 },
    stripEmbedded: { left: 0, right: 0 },
    row: { height: ROW },
    foot: { position: 'absolute', left: 20, right: 20, alignItems: 'center' },
    pill: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, paddingHorizontal: 16, borderWidth: 1, borderRadius: 20 },
    stage: { flexShrink: 1, fontSize: 15, lineHeight: 22, fontWeight: '600' },
    centred: { textAlign: 'center' },
});
