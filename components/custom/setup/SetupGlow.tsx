// The light round a thing that works in setup. What stands still in the window is lit by the host (SetupFocus);
// what scrolls, or lies in a sheet's own window, carries a `GlowHere`.
import React, { useEffect } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { cancelAnimation, Easing, FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withRepeat, withTiming, type SharedValue } from 'react-native-reanimated';

import { useAnimationsActive } from '@/lib/hooks/use-is-focused-safe';
import { loopRuns, useMotionAllowed } from '@/lib/motion-gate';
import { useSetupAsked, useSetupBubble, useSetupOn, type SetupLevel } from '@/lib/setup/setup-store';

import { useSetupLook } from './setup-look';

const FADE_MS = 200;
const BREATH_MS = 2800;

/** The one clock of everything that is next at once: down to half and back. */
export function useBreath(on: boolean): SharedValue<number> {
    const moves = loopRuns(useAnimationsActive(), useMotionAllowed());
    const breath = useSharedValue(1);
    useEffect(() => {
        if (!moves) breath.set(1);
        // Off, it keeps its value while the glow fades out.
        if (!moves || !on) return undefined;
        breath.set(1);
        breath.set(withRepeat(withTiming(0.5, { duration: BREATH_MS / 2, easing: Easing.inOut(Easing.ease) }), -1, true));
        return () => cancelAnimation(breath);
    }, [breath, moves, on]);
    return breath;
}

function Breathing({ breath, style }: { readonly breath: SharedValue<number>; readonly style: StyleProp<ViewStyle> }) {
    const breathing = useAnimatedStyle(() => ({ opacity: breath.get() }));
    return <Animated.View style={[style, breathing]} />;
}

interface GlowProps {
    readonly level: SetupLevel | null;
    /** The corner of the thing. */
    readonly r: number;
    readonly breath: SharedValue<number>;
    /** Absent, it lies over its parent. */
    readonly style?: StyleProp<ViewStyle>;
    readonly name: string;
}

/** Cross-fades between levels. */
export default function SetupGlow({ level, r, breath, style, name }: GlowProps) {
    const { glow } = useSetupLook();
    if (!level) return null;
    const light = [StyleSheet.absoluteFill, { borderRadius: r, boxShadow: glow(level) }];
    return (
        <Animated.View
            key={level}
            entering={FadeIn.duration(FADE_MS)}
            exiting={FadeOut.duration(FADE_MS)}
            style={[StyleSheet.absoluteFill, style, styles.untouched]}
            testID={`setup-glow-${name}-${level}`}
        >
            {level === 'next' ? <Breathing breath={breath} style={light} /> : <View style={light} />}
        </Animated.View>
    );
}

type HereProps = Pick<GlowProps, 'level' | 'r' | 'style' | 'name'>;

/** Round its parent, or `style`'s place in it. Nothing outside setup, and nothing at "are you sure". */
export function GlowHere(props: HereProps) {
    return useSetupOn() ? <Here {...props} /> : null;
}

function Here({ level, ...rest }: HereProps) {
    const asked = useSetupAsked();
    // Beside the bubble only what is next is lit.
    const bubble = useSetupBubble() !== null;
    const shown = asked || (bubble && level === 'quiet') ? null : level;
    return <SetupGlow {...rest} level={shown} breath={useBreath(shown === 'next')} />;
}

const styles = StyleSheet.create({
    untouched: { pointerEvents: 'none' },
});
