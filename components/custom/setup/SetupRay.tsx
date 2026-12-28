// Setup's ray: a short crescent of blue light that runs round the button that goes on, behind it, so about
// half of it shows. After a few laps it settles to a still lit edge, which Reduce Motion and Lite have from
// the start. One clock moves every dot, by transform only.
import React, { useEffect, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { cancelAnimation, Easing, FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withRepeat, withTiming, type SharedValue } from 'react-native-reanimated';
import Svg, { Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';

import { useOnboardingDirection } from '@/components/custom/onboarding/flow/direction';
import { useAnimationsActive } from '@/lib/hooks/use-is-focused-safe';
import { loopRuns, useMotionAllowed } from '@/lib/motion-gate';

import { useSetupLook } from './setup-look';

export const LAP_MS = 3200;
export const LAPS = 6;
const FADE_MS = 200;
const ENDS = 14;
const APART = 3.4;
const LIGHT = { w: 64, h: 42 };
const DOTS = Array.from({ length: 2 * ENDS + 1 }, (_, n) => n - ENDS);

/** The place `d` along a pill's edge, clockwise from the start of its top line. */
export function edgePoint(d: number, w: number, h: number): { x: number; y: number } {
    'worklet';
    const r = h / 2;
    const s = w - h;
    const a = Math.PI * r;
    const all = 2 * (s + a);
    const at = ((d % all) + all) % all;
    if (at < s) return { x: r + at, y: 0 };
    if (at < s + a) {
        const t = (at - s) / r;
        return { x: w - r + r * Math.sin(t), y: r - r * Math.cos(t) };
    }
    if (at < 2 * s + a) return { x: w - r - (at - s - a), y: h };
    const t = (at - 2 * s - a) / r;
    return { x: r - r * Math.sin(t), y: r + r * Math.cos(t) };
}

interface Box {
    readonly w: number;
    readonly h: number;
}

/** Its middle rides the edge, `ahead` points before the ray's own. Mirrored, it runs the other way round. */
function Rider({ lap, ahead, box: { w, h }, mirrored, size, style, children }: {
    readonly lap: SharedValue<number>;
    readonly ahead: number;
    readonly box: Box;
    readonly mirrored: boolean;
    readonly size: Box;
    readonly style?: StyleProp<ViewStyle>;
    readonly children?: React.ReactNode;
}) {
    const [halfW, halfH] = [size.w / 2, size.h / 2];
    const placed = useAnimatedStyle(() => {
        const { x, y } = edgePoint(lap.get() * (2 * (w - h) + Math.PI * h) + ahead, w, h);
        return { transform: [{ translateX: (mirrored ? w - x : x) - halfW }, { translateY: y - halfH }] };
    });
    return <Animated.View style={[styles.rider, { width: size.w, height: size.h }, style, placed]}>{children}</Animated.View>;
}

function Crescent({ box, onSettle }: { readonly box: Box; readonly onSettle: () => void }) {
    const { ink } = useSetupLook();
    const mirrored = useOnboardingDirection().rtl;
    const lap = useSharedValue(0);
    useEffect(() => {
        lap.set(0);
        lap.set(withRepeat(withTiming(1, { duration: LAP_MS, easing: Easing.linear }), -1));
        const timer = setTimeout(onSettle, LAPS * LAP_MS);
        return () => {
            clearTimeout(timer);
            cancelAnimation(lap);
        };
    }, [lap, onSettle]);
    return (
        <Animated.View entering={FadeIn.duration(FADE_MS)} exiting={FadeOut.duration(FADE_MS)} style={styles.layer} testID="setup-ray">
            <Rider lap={lap} ahead={0} box={box} mirrored={mirrored} size={LIGHT}>
                <Svg width={LIGHT.w} height={LIGHT.h}>
                    <Defs>
                        <RadialGradient id="setupRayLight" cx="50%" cy="50%" rx="50%" ry="50%">
                            <Stop offset="0" stopColor={ink.blue} stopOpacity={0.55} />
                            <Stop offset="1" stopColor={ink.blue} stopOpacity={0} />
                        </RadialGradient>
                    </Defs>
                    <Ellipse cx={LIGHT.w / 2} cy={LIGHT.h / 2} rx={LIGHT.w / 2} ry={LIGHT.h / 2} fill="url(#setupRayLight)" />
                </Svg>
            </Rider>
            {DOTS.map((i) => {
                const d = 4 + 8 * (1 - (i / ENDS) ** 2);
                return (
                    <Rider
                        key={i}
                        lap={lap}
                        ahead={i * APART}
                        box={box}
                        mirrored={mirrored}
                        size={{ w: d, h: d }}
                        style={{ borderRadius: d / 2, backgroundColor: ink.blue, opacity: Math.min(1, (ENDS + 1 - Math.abs(i)) / 4) }}
                    />
                );
            })}
        </Animated.View>
    );
}

function Ray({ box }: { readonly box: Box }) {
    const { ink, glow } = useSetupLook();
    const runs = loopRuns(useAnimationsActive(), useMotionAllowed());
    const [settled, setSettled] = useState(false);
    const [settle] = useState(() => () => setSettled(true));
    if (runs && !settled) return <Crescent box={box} onSettle={settle} />;
    return (
        <Animated.View
            entering={FadeIn.duration(FADE_MS)}
            exiting={FadeOut.duration(FADE_MS)}
            style={[styles.layer, { borderRadius: box.h / 2, boxShadow: `0 0 0 2.5px ${ink.blue}, ${glow('still')}` }]}
            testID="setup-ray-still"
        />
    );
}

/** Goes round one full-width pill, as high as the text makes it. */
export default function SetupRay({ on, style, children }: { readonly on: boolean; readonly style?: StyleProp<ViewStyle>; readonly children: React.ReactNode }) {
    const [box, setBox] = useState<Box | null>(null);
    const measure = ({ nativeEvent: { layout } }: LayoutChangeEvent) =>
        setBox((old) => (old && old.w === layout.width && old.h === layout.height ? old : { w: layout.width, h: layout.height }));
    return (
        <View onLayout={measure} style={style}>
            {on && box ? <Ray box={box} /> : null}
            {children}
        </View>
    );
}

const styles = StyleSheet.create({
    // Placed in left-to-right points: a transform does not mirror with the layout.
    layer: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, direction: 'ltr', pointerEvents: 'none' },
    rider: { position: 'absolute', top: 0, left: 0 },
});
