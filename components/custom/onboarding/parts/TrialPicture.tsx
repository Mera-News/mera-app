// The trial page's points, as finished pictures (white on clear, tinted here; assets/images/setup-trial):
// a field of everything published, the 2,500 of Mera News and the 200 of Mera AI. Decoration only, so no
// screen reader reads it. One clock, done within 4 s; only transform and opacity move.
import React, { useEffect } from 'react';
import { Image, type ImageSourcePropType, type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, { Easing, type SharedValue, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';

import { useMotionAllowed } from '@/lib/motion-gate';
import { useColors } from '@/lib/theme/tokens';

const END_MS = 3750;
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
        const left = travels ? 1 - p * p * (3 - 2 * p) : 0;
        return { opacity: at(travels ? from - 300 : from, travels ? 300 : 400), transform: [{ translateX: dx * left }, { translateY: dy * left }] };
    });
    return <Animated.View style={[style, moving]}>{children}</Animated.View>;
}

const HIDDEN = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants', pointerEvents: 'none' } as const;

const TILE = { source: require('@/assets/images/setup-trial/field.png') as ImageSourcePropType, width: 134, height: 144 };

/** The field behind the number, wiping in from the top, faded at both ends, darkened behind the number. */
export function TrialField({ clock, width, height, numberY }: { clock: SharedValue<number>; width: number; height: number; numberY: number }) {
    const c = useColors();
    const hidden = (): number => {
        'worklet';
        const p = Math.min(1, Math.max(0, (clock.get() - CUE.field) / 950));
        return height * (1 - p * p * (3 - 2 * p));
    };
    const window = useAnimatedStyle(() => ({ transform: [{ translateY: -hidden() }] }));
    const content = useAnimatedStyle(() => ({ transform: [{ translateY: hidden() }] }));
    const cols = Math.ceil(width / TILE.width);
    const tiles = cols * Math.ceil(height / TILE.height);
    return (
        <View {...HIDDEN} style={[styles.field, { height }]} testID="setup-trial-field">
            <Animated.View style={[styles.clip, window]}>
                <Animated.View style={[styles.tiles, { width: cols * TILE.width }, content]}>
                    {Array.from({ length: tiles }, (_, i) => (
                        <Image key={i} source={TILE.source} fadeDuration={0} style={{ width: TILE.width, height: TILE.height, tintColor: c.ink, opacity: 0.42 }} />
                    ))}
                </Animated.View>
            </Animated.View>
            <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
                <Defs>
                    <LinearGradient id="top" x1="0" y1="0" x2="0" y2="1">
                        <Stop offset="0" stopColor={c.base} stopOpacity={0.65} />
                        <Stop offset="1" stopColor={c.base} stopOpacity={0} />
                    </LinearGradient>
                    <LinearGradient id="bottom" x1="0" y1="0" x2="0" y2="1">
                        <Stop offset="0" stopColor={c.base} stopOpacity={0} />
                        <Stop offset="1" stopColor={c.base} stopOpacity={1} />
                    </LinearGradient>
                    <RadialGradient id="halo" cx="50%" cy="50%" rx="50%" ry="50%">
                        <Stop offset="0.3" stopColor={c.base} stopOpacity={0.8} />
                        <Stop offset="0.62" stopColor={c.base} stopOpacity={0.5} />
                        <Stop offset="1" stopColor={c.base} stopOpacity={0} />
                    </RadialGradient>
                </Defs>
                <Rect x={0} y={0} width={width} height={60} fill="url(#top)" />
                <Rect x={0} y={height - 46} width={width} height={46} fill="url(#bottom)" />
                <Rect x={-0.16 * width} y={numberY - 0.37 * height} width={1.32 * width} height={0.74 * height} fill="url(#halo)" />
            </Svg>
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
] as ImageSourcePropType[];
const AI = [
    require('@/assets/images/setup-trial/ai-0.png'),
    require('@/assets/images/setup-trial/ai-1.png'),
    require('@/assets/images/setup-trial/ai-2.png'),
    require('@/assets/images/setup-trial/ai-3.png'),
] as ImageSourcePropType[];
/** Where each layer of points starts: [across the screen's width, pt up into the field]. */
const FROM: readonly (readonly [number, number])[] = [[-0.05, 330], [0.6, 250], [0.25, 120], [0.45, 370], [0.02, 190], [0.7, 90], [0.15, 280], [0.55, 40]];

/** One group of points, gathering from the field into its round. */
export function TrialGroup({ clock, group, width }: { clock: SharedValue<number>; group: 'news' | 'ai'; width: number }) {
    const c = useColors();
    const news = group === 'news';
    const size = news ? { width: 126, height: 80 } : { width: 28, height: 28 };
    return (
        <View {...HIDDEN} style={size} testID={`setup-trial-${group}`}>
            {(news ? NEWS : AI).map((source, i) => (
                <Cue key={i} clock={clock} from={news ? CUE.news : CUE.ai} dx={FROM[i][0] * width} dy={-FROM[i][1] - (news ? 0 : 100)} style={StyleSheet.absoluteFill}>
                    <Image source={source} fadeDuration={0} style={[size, { tintColor: news ? c.ink : c.accentMark }]} />
                </Cue>
            ))}
        </View>
    );
}

const styles = StyleSheet.create({
    field: { position: 'absolute', top: 0, left: 0, right: 0, overflow: 'hidden' },
    clip: { ...StyleSheet.absoluteFill, overflow: 'hidden' },
    tiles: { flexDirection: 'row', flexWrap: 'wrap' },
});
