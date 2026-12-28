// How far Mera is with a new fact, drawn on the straight part of the card's lower border, which is
// its track. It takes no layout, so the card never changes height. A moving segment while nothing can
// be measured, then the share read.

import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { ReduceMotion, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated';

import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { useOnboardingDirection } from '@/components/custom/onboarding/flow/direction';
import { bezier, easeInOut } from '@/components/custom/state-glyph/glyph-frames';
import { useWorkClock, WORK_MS } from '@/components/custom/state-glyph/work-clock';
import { useAnimationsActive } from '@/lib/hooks/use-is-focused-safe';
import { loopRuns, useMotionAllowed } from '@/lib/motion-gate';
import { useColors } from '@/lib/theme/tokens';
import type { FactWork } from './fact-work';

const SEGMENT = 0.35; // of the bar's width
const PASS_MS = 2500;
const LAG_MS = 160;
const STEP_MS = 300;
const HOLD_MS = 200;
const FADE_MS = 240;

export interface WorkBarProps {
    readonly mode: FactWork['bar'];
    readonly share: number;
    /** The card's place in the list: its segment passes a little after the one above. */
    readonly lag: number;
}

const stepOut = (x: number) => {
    'worklet';
    return bezier(0.22, 1, 0.36, 1, x);
};

const WorkBar: React.FC<WorkBarProps> = ({ mode, share, lag }) => {
    const motion = useMotionAllowed();
    const active = useAnimationsActive();
    const rtl = useOnboardingDirection().rtl;
    const c = useColors();
    const [width, setWidth] = useState(0);
    // What was last on screen, kept while it leaves.
    const [last, setLast] = useState(mode);
    if (mode !== 'none' && mode !== last) setLast(mode);
    const leaving = mode === 'none' && last !== 'none';
    const full = leaving && share >= 1;
    const visual = full ? 'share' : mode === 'none' ? last : mode;
    const target = full ? 1 : mode === 'share' ? share : null;

    const fill = useSharedValue(mode === 'share' ? share : 0);
    const opacity = useSharedValue(1);
    useEffect(() => {
        if (target !== null) fill.set(motion ? withTiming(target, { duration: STEP_MS, easing: stepOut }) : target);
    }, [target, motion, fill]);
    useEffect(() => {
        if (!leaving) {
            opacity.set(1);
            return undefined;
        }
        const wait = full ? STEP_MS + HOLD_MS : 0;
        opacity.set(
            withDelay(wait, withTiming(0, { duration: FADE_MS, reduceMotion: ReduceMotion.Never }), ReduceMotion.Never),
        );
        const gone = setTimeout(() => setLast('none'), wait + FADE_MS);
        return () => clearTimeout(gone);
    }, [leaving, full, opacity]);

    const passing = visual === 'segment' && motion;
    const clock = useWorkClock(passing && loopRuns(active, motion));
    const segment = width * SEGMENT;
    const segmentStyle = useAnimatedStyle(() => {
        const ms = (clock.value * WORK_MS - lag * LAG_MS + 8 * WORK_MS) % WORK_MS;
        const x = -segment + (width + segment) * easeInOut(Math.min(1, ms / PASS_MS));
        return { opacity: ms < PASS_MS ? 1 : 0, transform: [{ translateX: rtl ? width - segment - x : x }] };
    });
    const fillStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: fill.value }] }));
    const fadeStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));

    if (visual === 'none' || (visual === 'segment' && !motion)) return null;
    return (
        <Animated.View
            testID="work-bar"
            style={[styles.track, fadeStyle]}
            onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
            {...DECORATIVE_ICON_A11Y}
        >
            {visual === 'segment' ? (
                width > 0 ? (
                    <Animated.View
                        testID="work-bar-segment"
                        style={[styles.part, { width: segment, backgroundColor: c.work }, segmentStyle]}
                    />
                ) : null
            ) : (
                <Animated.View
                    testID="work-bar-fill"
                    style={[
                        styles.part,
                        { width: '100%', backgroundColor: c.work, transformOrigin: rtl ? 'right' : 'left' },
                        fillStyle,
                    ]}
                />
            )}
        </Animated.View>
    );
};

const styles = StyleSheet.create({
    track: {
        position: 'absolute',
        left: 14,
        right: 14,
        bottom: -StyleSheet.hairlineWidth,
        height: 2,
        borderRadius: 1,
        overflow: 'hidden',
        // The segment is placed by `left`, which a right-to-left layout would swap.
        direction: 'ltr',
        pointerEvents: 'none',
    },
    part: { position: 'absolute', left: 0, top: 0, bottom: 0 },
});

export default WorkBar;
