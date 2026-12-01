// A winning moment (round 2): one line at the top of the question area that fades in over 200 ms,
// holds, and fades out, about 2 s in all, with no movement. It takes its height only while shown.
// Lite and Reduce Motion show it at once. `onEnd` fires when the 2 s are up; unmounting cancels it.
import React, { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';

import { useMotionAllowed } from '@/lib/motion-gate';
import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';

export const MOMENT_MS = 2000;
const FADE_MS = 200;

export default function WinningMoment({ text, onEnd }: { text: string; onEnd: () => void }) {
    const colors = useColors();
    const dir = useOnboardingDirection();
    const moves = useMotionAllowed();
    const opacity = useSharedValue(moves ? 0 : 1);

    useEffect(() => {
        if (moves)
            opacity.value = withSequence(
                withTiming(1, { duration: FADE_MS }),
                withTiming(1, { duration: MOMENT_MS - 2 * FADE_MS }),
                withTiming(0, { duration: FADE_MS }),
            );
        const timer = setTimeout(onEnd, MOMENT_MS);
        return () => clearTimeout(timer);
        // The moment is keyed by the flow: a new one remounts, so these run once per moment.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const style = useAnimatedStyle(() => ({ opacity: opacity.value }));
    return (
        <Animated.Text style={[styles.line, { color: colors.ink }, dir.text, style]} testID="onboarding-moment">
            {text}
        </Animated.Text>
    );
}

const styles = StyleSheet.create({
    line: { fontSize: 17, lineHeight: 24, fontWeight: '600', paddingBottom: 8 },
});
