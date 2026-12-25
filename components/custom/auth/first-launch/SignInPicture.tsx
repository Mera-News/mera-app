// The sign-in page's picture: a grain field, a phone made of points, and in it the Mera mark over a small
// profile. Finished pictures (assets/images/sign-in, 3x), cross-faded on one clock; still after 3.4 s.
// Decoration only, so no screen reader reads it.
import React, { useState } from 'react';
import { Image, type ImageSourcePropType, StyleSheet, View } from 'react-native';
import Animated, { ReduceMotion, type SharedValue, useAnimatedStyle, withTiming } from 'react-native-reanimated';

import { APPEAR } from '@/components/ui/appear/tokens';
import { useColors, useThemeMode } from '@/lib/theme/tokens';

export const END_MS = 3400;
/** The area's full height, under the status bar; less room and the field moves up and the phone shrinks. */
export const AREA_HEIGHT = 436;
const FIELD_WIDTH = 440;
const SCENE = { width: 155, height: 316 };
/** The room under the status bar the phone needs at full size. */
const FULL_ROOM = 374;
const STEP_MS = 220;

const FIELD = require('@/assets/images/sign-in/field.png') as ImageSourcePropType;

/** Back to front. `frames` are the points on their way home, the last one the finished shape. */
const SHAPES = [
    {
        id: 'phone', from: 1700, box: { left: -45, top: -70, width: 245, height: 410 },
        frames: [
            require('@/assets/images/sign-in/phone-1.png'),
            require('@/assets/images/sign-in/phone-2.png'),
            require('@/assets/images/sign-in/phone-3.png'),
            require('@/assets/images/sign-in/phone-4.png'),
            require('@/assets/images/sign-in/phone.png'),
        ] as ImageSourcePropType[],
    },
    {
        id: 'logo', from: 750, box: { left: -10, top: 15, width: 175, height: 225 },
        frames: [
            require('@/assets/images/sign-in/logo-1.png'),
            require('@/assets/images/sign-in/logo-2.png'),
            require('@/assets/images/sign-in/logo-3.png'),
            require('@/assets/images/sign-in/logo-4.png'),
            require('@/assets/images/sign-in/logo.png'),
        ] as ImageSourcePropType[],
    },
    {
        id: 'you', from: 1200, box: { left: 20, top: 170, width: 115, height: 130 },
        frames: [
            require('@/assets/images/sign-in/you-1.png'),
            require('@/assets/images/sign-in/you-2.png'),
            require('@/assets/images/sign-in/you-3.png'),
            require('@/assets/images/sign-in/you-4.png'),
            require('@/assets/images/sign-in/you.png'),
        ] as ImageSourcePropType[],
    },
] as const;

/** Each style reads the clock in its own body: Reanimated does not see a shared value through a helper. */
export function Fade({ clock, from, ms, style, children, testID }: { clock: SharedValue<number>; from: number; ms: number; style?: React.ComponentProps<typeof Animated.View>['style']; children?: React.ReactNode; testID?: string }) {
    const fading = useAnimatedStyle(() => ({ opacity: Math.min(1, Math.max(0, (clock.get() - from) / ms)) }));
    return <Animated.View style={[style, fading]} testID={testID}>{children}</Animated.View>;
}

/** One stage: up over a step, down over the next; the finished shape stays. */
function Stage({ clock, from, last, children }: { clock: SharedValue<number>; from: number; last: boolean; children: React.ReactNode }) {
    const fading = useAnimatedStyle(() => {
        const a = (clock.get() - from) / STEP_MS;
        return { opacity: Math.max(0, last ? Math.min(1, a) : 1 - Math.abs(a - 1)) };
    });
    return <Animated.View style={[StyleSheet.absoluteFill, fading]}>{children}</Animated.View>;
}

/** `height` is the area measured; `running` keeps the in-between stages mounted (about 21 MB decoded). */
export default function SignInPicture({ clock, width, height, safeTop, running }: { clock: SharedValue<number>; width: number; height: number; safeTop: number; running: boolean }) {
    const c = useColors();
    const dark = useThemeMode() === 'dark';
    const fieldWidth = Math.max(width, FIELD_WIDTH);
    const fieldHeight = (fieldWidth * AREA_HEIGHT) / FIELD_WIDTH;
    // The wipe: a window slides down while its content slides up as far, so the picture stands still.
    const slide = useAnimatedStyle(() => {
        const p = Math.min(1, Math.max(0, (clock.get() - 150) / 950));
        return { transform: [{ translateY: -fieldHeight * (1 - p * p * (3 - 2 * p)) }] };
    });
    const hold = useAnimatedStyle(() => {
        const p = Math.min(1, Math.max(0, (clock.get() - 150) / 950));
        return { transform: [{ translateY: fieldHeight * (1 - p * p * (3 - 2 * p)) }] };
    });
    // With no motion nothing fades on the clock, so the four finished pictures wait for each other.
    const [loaded, setLoaded] = useState(0);
    const oneLoaded = () => setLoaded((n) => n + 1);
    const ready = running || loaded >= 1 + SHAPES.length;
    const together = useAnimatedStyle(() => ({ opacity: ready ? withTiming(1, { duration: APPEAR.in, reduceMotion: ReduceMotion.Never }) : 0 }), [ready]);
    const scale = Math.min(1, Math.max(0, (height - safeTop) / FULL_ROOM));
    // The pictures are drawn for the dark page; the light one tints them.
    const tint = (color: string) => (dark ? null : { tintColor: color });
    return (
        <Animated.View style={[StyleSheet.absoluteFill, together]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none" testID="sign-in-picture">
            <Animated.View style={[styles.clip, { left: (width - fieldWidth) / 2, top: height - fieldHeight, width: fieldWidth, height: fieldHeight }, slide]}>
                <Animated.View style={hold}>
                    <Image source={FIELD} fadeDuration={0} onLoadEnd={oneLoaded} style={[{ width: fieldWidth, height: fieldHeight }, tint(c.ink), !dark && styles.faint]} />
                </Animated.View>
            </Animated.View>
            {/* Scaling is about the centre, so the top edge is put back where it belongs. */}
            <View style={[styles.scene, { left: (width - SCENE.width) / 2, top: safeTop + 30 * scale - (SCENE.height / 2) * (1 - scale), transform: [{ scale }] }]}>
                <Fade clock={clock} from={1900} ms={700} style={[styles.inside, { backgroundColor: c.base }]} />
                {SHAPES.map(({ id, from, box, frames }) =>
                    frames.map((source, n) => {
                        const last = n === frames.length - 1;
                        if (!last && !running) return null;
                        return (
                            <View key={`${id}-${n}`} style={[styles.shape, box]} testID={last ? `sign-in-${id}` : `sign-in-${id}-${n + 1}`}>
                                <Stage clock={clock} from={from + n * STEP_MS} last={last}>
                                    <Image source={source} fadeDuration={0} onLoadEnd={last ? oneLoaded : undefined} style={[{ width: box.width, height: box.height }, tint(id === 'you' ? c.accentMark : c.ink)]} />
                                </Stage>
                            </View>
                        );
                    }),
                )}
            </View>
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    clip: { position: 'absolute', overflow: 'hidden' },
    // shortcut: the drawing is dark only; on the light page the field is this much of the ink, set by eye.
    faint: { opacity: 0.2 },
    scene: { position: 'absolute', ...SCENE },
    inside: { ...StyleSheet.absoluteFill, borderRadius: 28 },
    shape: { position: 'absolute' },
});
