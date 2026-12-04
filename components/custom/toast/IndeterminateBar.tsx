import React, { useEffect } from 'react';
import { View } from 'react-native';
import Animated, {
    Easing,
    ReduceMotion,
    cancelAnimation,
    useAnimatedStyle,
    useSharedValue,
    withRepeat,
    withTiming,
} from 'react-native-reanimated';
import { useColors } from '@/lib/theme/tokens';
import { systemReduceMotion } from '@/lib/motion-gate';

/** One pass, left end to right end; it then comes back. */
const SWEEP_MS = 900;
/** The moving segment, as a share of the track. */
const SEGMENT_SHARE = 0.35;

export interface IndeterminateBarProps {
    /**
     * REQUIRED and explicit, in points: the transform sweep needs the track's
     * length, and a `%` width would only be known after layout.
     */
    width: number;
    height?: number;
    /** The moving segment's colour. Default: the toast's body ink. */
    color?: string;
    /** The track's colour. Default: the raised surface. */
    trackColor?: string;
    /** No default: a reusable primitive's shared id would collide. The moving
     *  segment takes `${testID}-segment`. */
    testID?: string;
}

/**
 * Work in flight with no measurable progress: a segment going back and forth
 * along a track, forever, on the UI thread (reanimated `withRepeat` reversing, a
 * transform only). It runs on Lite phones too (owner: a still bar reads as
 * stuck), so the timing says ReduceMotion.Never past LiteMotionConfig. Only the
 * OS Reduce Motion setting holds the segment still in the middle.
 */
export default function IndeterminateBar({ width, height = 3, color, trackColor, testID }: IndeterminateBarProps) {
    const c = useColors();
    const reduceMotion = systemReduceMotion();
    const segment = Math.round(width * SEGMENT_SHARE);
    const restX = Math.round((width - segment) / 2);
    const x = useSharedValue(restX);

    useEffect(() => {
        if (reduceMotion) {
            cancelAnimation(x);
            x.value = restX;
            return;
        }
        x.value = 0;
        x.value = withRepeat(
            withTiming(width - segment, { duration: SWEEP_MS, easing: Easing.inOut(Easing.quad), reduceMotion: ReduceMotion.Never }),
            -1,
            true,
            undefined,
            ReduceMotion.Never,
        );
        return () => cancelAnimation(x);
    }, [reduceMotion, width, segment, restX, x]);

    const segmentStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));

    return (
        <View
            testID={testID}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{
                width,
                height,
                borderRadius: height / 2,
                overflow: 'hidden',
                backgroundColor: trackColor ?? c.surfaceRaised,
            }}
        >
            <Animated.View
                testID={testID ? `${testID}-segment` : undefined}
                style={[
                    { width: segment, height, borderRadius: height / 2, backgroundColor: color ?? c.ink2 },
                    segmentStyle,
                ]}
            />
        </View>
    );
}
