// The trial page's points, as finished pictures (white on clear, tinted here; assets/images/setup-trial):
// a field of everything published, the 2,500 of Mera News and the 200 of Mera AI. Decoration only, so no
// screen reader reads it. One clock, done within 4 s; only transform and opacity move.
import React, { useEffect } from 'react';
import { Image, type ImageSourcePropType, type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, { Easing, type SharedValue, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';

import { useMotionAllowed } from '@/lib/motion-gate';
import { useColors, useThemeMode } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';

const END_MS = 3750;
/** The drawing's gather curve, cubic-bezier(.5,0,.1,1), at every tenth. */
const GATHER = [0, 0.017, 0.091, 0.321, 0.641, 0.807, 0.897, 0.95, 0.98, 0.996, 1];
/** Which part arrives when (ms): the field, the number, the line under it, then the two groups. */
export const CUE = { field: 150, number: 550, never: 950, news: 1500, newsText: 2050, ai: 2750, aiText: 3350 } as const;

export function useTrialClock(): SharedValue<number> {
    const motion = useMotionAllowed();
    const clock = useSharedValue(motion ? 0 : END_MS);
    useEffect(() => {
        clock.set(motion ? withTiming(END_MS, { duration: END_MS, easing: Easing.linear }) : END_MS);
    }, [clock, motion]);
    return clock;
}

/** Fades in at `from`; with `dx`/`dy` it first appears that far away, then travels home from `from`. */
export function Cue({ clock, from, dx = 0, dy = 0, style, children }: { clock: SharedValue<number>; from: number; dx?: number; dy?: number; style?: StyleProp<ViewStyle>; children: React.ReactNode }) {
    const travels = dx !== 0 || dy !== 0;
    const moving = useAnimatedStyle(() => {
        const at = (start: number, ms: number) => Math.min(1, Math.max(0, (clock.get() - start) / ms));
        const p = at(from, 800);
        const i = Math.min(9, Math.floor(p * 10));
        const left = travels ? 1 - GATHER[i] - (GATHER[i + 1] - GATHER[i]) * (p * 10 - i) : 0;
        return { opacity: at(travels ? from - 300 : from, travels ? 300 : 400), transform: [{ translateX: dx * left }, { translateY: dy * left }] };
    });
    return <Animated.View style={[style, moving]}>{children}</Animated.View>;
}

const HIDDEN = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants', pointerEvents: 'none' } as const;

/** The field as drawn (trial-time/final-parts): 440x432 pt, the lighter top, the thinner part behind the
 *  number and the fade at the bottom already in it. Scaled up only on a wider screen. */
const FIELD = require('@/assets/images/setup-trial/field.png') as ImageSourcePropType;
const FIELD_WIDTH = 440;
const FIELD_HEIGHT = 432;
/** On a small phone the number sits higher, so the picture goes up with it. */
const SMALL_LIFT = -66;
const WIPE_MS = 950;
/** The points' colour in the drawing. */
const POINT = { dark: '#66666C', light: '#A2A2AA' } as const;
/** Mera AI's points: brighter than the app's crimson on the dark ground, as drawn. */
const AI_POINT = { dark: '#F07068', light: '#D93A3A' } as const;

/** The field behind the number, wiping in from the top. */
export function TrialField({ clock, width, height }: { clock: SharedValue<number>; width: number; height: number }) {
    const mode = useThemeMode();
    // The wipe: a window slides down while its content slides up as far, so the picture stands still.
    // Both read the clock themselves: Reanimated does not see a shared value through a helper function.
    const slide = useAnimatedStyle(() => {
        const p = Math.min(1, Math.max(0, (clock.get() - CUE.field) / WIPE_MS));
        return { transform: [{ translateY: -height * (1 - p * p * (3 - 2 * p)) }] };
    });
    const hold = useAnimatedStyle(() => {
        const p = Math.min(1, Math.max(0, (clock.get() - CUE.field) / WIPE_MS));
        return { transform: [{ translateY: height * (1 - p * p * (3 - 2 * p)) }] };
    });
    const pictureWidth = Math.max(width, FIELD_WIDTH);
    return (
        <View {...HIDDEN} style={[styles.field, { height }]} testID="setup-trial-field">
            <Animated.View style={[styles.clip, slide]}>
                <Animated.View style={hold}>
                    <Image
                        source={FIELD}
                        fadeDuration={0}
                        style={{
                            width: pictureWidth,
                            height: (pictureWidth * FIELD_HEIGHT) / FIELD_WIDTH,
                            marginLeft: (width - pictureWidth) / 2,
                            marginTop: height < FIELD_HEIGHT ? SMALL_LIFT : 0,
                            tintColor: POINT[mode],
                        }}
                    />
                </Animated.View>
            </Animated.View>
        </View>
    );
}

const NEWS = [
    require('@/assets/images/setup-trial/news-0.png'),
    require('@/assets/images/setup-trial/news-1.png'),
    require('@/assets/images/setup-trial/news-2.png'),
    require('@/assets/images/setup-trial/news-3.png'),
    require('@/assets/images/setup-trial/news-4.png'),
    require('@/assets/images/setup-trial/news-5.png'),
    require('@/assets/images/setup-trial/news-6.png'),
    require('@/assets/images/setup-trial/news-7.png'),
    require('@/assets/images/setup-trial/news-8.png'),
    require('@/assets/images/setup-trial/news-9.png'),
    require('@/assets/images/setup-trial/news-10.png'),
    require('@/assets/images/setup-trial/news-11.png'),
    require('@/assets/images/setup-trial/news-12.png'),
    require('@/assets/images/setup-trial/news-13.png'),
    require('@/assets/images/setup-trial/news-14.png'),
    require('@/assets/images/setup-trial/news-15.png'),
    require('@/assets/images/setup-trial/news-16.png'),
    require('@/assets/images/setup-trial/news-17.png'),
    require('@/assets/images/setup-trial/news-18.png'),
    require('@/assets/images/setup-trial/news-19.png'),
    require('@/assets/images/setup-trial/news-20.png'),
    require('@/assets/images/setup-trial/news-21.png'),
    require('@/assets/images/setup-trial/news-22.png'),
    require('@/assets/images/setup-trial/news-23.png'),
] as ImageSourcePropType[];
const AI = [
    require('@/assets/images/setup-trial/ai-0.png'),
    require('@/assets/images/setup-trial/ai-1.png'),
    require('@/assets/images/setup-trial/ai-2.png'),
    require('@/assets/images/setup-trial/ai-3.png'),
    require('@/assets/images/setup-trial/ai-4.png'),
    require('@/assets/images/setup-trial/ai-5.png'),
    require('@/assets/images/setup-trial/ai-6.png'),
    require('@/assets/images/setup-trial/ai-7.png'),
    require('@/assets/images/setup-trial/ai-8.png'),
    require('@/assets/images/setup-trial/ai-9.png'),
] as ImageSourcePropType[];
/** Where layer `i` starts, scattered over the field: [across, from -0.45 to 0.45 of the width; pt up]. */
const from = (i: number): readonly [number, number] => [((i * 0.618) % 1) * 0.9 - 0.45, 30 + ((i * 0.414) % 1) * 350];

/** One group of points, gathering from the field into its round. */
export function TrialGroup({ clock, group, width }: { clock: SharedValue<number>; group: 'news' | 'ai'; width: number }) {
    const c = useColors();
    const { mirror } = useOnboardingDirection();
    const mode = useThemeMode();
    const news = group === 'news';
    const size = news ? { width: 126, height: 80 } : { width: 28, height: 28 };
    return (
        <View {...HIDDEN} style={size} testID={`setup-trial-${group}`}>
            {(news ? NEWS : AI).map((source, i) => (
                <Cue key={i} clock={clock} from={news ? CUE.news : CUE.ai} dx={from(i)[0] * width * mirror} dy={-from(i)[1] - (news ? 0 : 100)} style={StyleSheet.absoluteFill}>
                    <Image source={source} fadeDuration={0} style={[size, { tintColor: news ? c.ink : AI_POINT[mode] }]} />
                </Cue>
            ))}
        </View>
    );
}

const styles = StyleSheet.create({
    field: { position: 'absolute', top: 0, left: 0, right: 0, overflow: 'hidden' },
    clip: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
});
