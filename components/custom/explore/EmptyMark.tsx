// The Mera mark with nothing in it, over an empty tab: the frame, a crimson point, and the light looking for news.
// Layers as in MeraLogo, so the light is a view moved on the UI thread and no SVG is drawn again.
import React, { useCallback, useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useFrameCallback, useSharedValue, type FrameInfo } from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';

import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { APEX_BELOW_CENTRE, DOT, HEX_D, SPOTLIGHT_D, VIEW_BOX } from '@/components/custom/mera-logo-geometry';
import { useAnimationsActive } from '@/lib/hooks/use-is-focused-safe';
import { loopRuns, useMotionAllowed } from '@/lib/motion-gate';
import { useColors } from '@/lib/theme/tokens';

import { emptyMarkPose } from './empty-mark-pose';

const SIZE = 156;
const APEX = APEX_BELOW_CENTRE * SIZE;

/** `active`: its tab is the open one (the pager mounts the neighbours too). */
export default function EmptyMark({ active }: { readonly active: boolean }) {
    const colors = useColors();
    const onScreen = useAnimationsActive() && active;
    const moving = loopRuns(onScreen, useMotionAllowed());
    const seconds = useSharedValue(0);
    // A frame after a pause has no previous one, so the light goes on from where it stopped.
    const clock = useFrameCallback(
        useCallback(
            (frame: FrameInfo) => {
                'worklet';
                seconds.set(seconds.get() + (frame.timeSincePreviousFrame ?? 0) / 1000);
            },
            [seconds],
        ),
        false,
    );
    useEffect(() => {
        clock.setActive(moving);
    }, [clock, moving]);

    const light = useAnimatedStyle(() => {
        const { angle, scale, opacity } = emptyMarkPose(seconds.get());
        return { opacity, transform: [{ translateY: APEX }, { rotate: `${angle}deg` }, { scale }, { translateY: -APEX }] };
    });

    return (
        <View style={styles.box} testID="explore-empty-mark" {...DECORATIVE_ICON_A11Y}>
            <Animated.View style={[StyleSheet.absoluteFill, light]}>
                <Svg width={SIZE} height={SIZE} viewBox={VIEW_BOX}>
                    <Path d={SPOTLIGHT_D} fill={colors.ink} />
                </Svg>
            </Animated.View>
            <Svg width={SIZE} height={SIZE} viewBox={VIEW_BOX}>
                <Path d={HEX_D} fill="none" stroke={colors.ink} strokeWidth="24" strokeLinejoin="round" />
                <Circle cx={DOT.x} cy={DOT.y} r={19} fill={colors.accentMark} />
            </Svg>
        </View>
    );
}

const styles = StyleSheet.create({
    box: { width: SIZE, height: SIZE },
});
