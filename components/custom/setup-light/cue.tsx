// The two full pages' arrivals: one clock, done within 4 s, and parts that fade in on it.
import React, { useEffect } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Animated, { Easing, type SharedValue, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { useMotionAllowed } from '@/lib/motion-gate';

const END_MS = 3750;

export function useCueClock(): SharedValue<number> {
    const motion = useMotionAllowed();
    const clock = useSharedValue(motion ? 0 : END_MS);
    useEffect(() => {
        clock.set(motion ? withTiming(END_MS, { duration: END_MS, easing: Easing.linear }) : END_MS);
    }, [clock, motion]);
    return clock;
}

/** Fades in at `from` ms. The style reads the clock itself: Reanimated does not look inside a helper. */
export function Cue({ clock, from, style, children }: { clock: SharedValue<number>; from: number; style?: StyleProp<ViewStyle>; children: React.ReactNode }) {
    const fading = useAnimatedStyle(() => ({ opacity: Math.min(1, Math.max(0, (clock.get() - from) / 400)) }));
    return <Animated.View style={[style, fading]}>{children}</Animated.View>;
}
