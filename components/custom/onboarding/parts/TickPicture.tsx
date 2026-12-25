// The last setup page's tick: twelve layers of points (white on clear, tinted here; assets/images/setup-ending)
// that come in from the upper side and gather. Decoration only, so no screen reader reads it.
import React from 'react';
import { Image, type ImageSourcePropType, StyleSheet, View } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';
import { Cue } from './TrialPicture';

const LAYERS = [
    require('@/assets/images/setup-ending/tick-0.png'),
    require('@/assets/images/setup-ending/tick-1.png'),
    require('@/assets/images/setup-ending/tick-2.png'),
    require('@/assets/images/setup-ending/tick-3.png'),
    require('@/assets/images/setup-ending/tick-4.png'),
    require('@/assets/images/setup-ending/tick-5.png'),
    require('@/assets/images/setup-ending/tick-6.png'),
    require('@/assets/images/setup-ending/tick-7.png'),
    require('@/assets/images/setup-ending/tick-8.png'),
    require('@/assets/images/setup-ending/tick-9.png'),
    require('@/assets/images/setup-ending/tick-10.png'),
    require('@/assets/images/setup-ending/tick-11.png'),
] as ImageSourcePropType[];
const SIZE = { width: 140, height: 100 };

export function TickPicture({ clock, top }: { clock: SharedValue<number>; top: number }) {
    const c = useColors();
    const { mirror } = useOnboardingDirection();
    return (
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none" style={[styles.wrap, { top }]} testID="setup-ending-tick">
            <View style={SIZE}>
                {LAYERS.map((source, i) => (
                    <Cue
                        key={i}
                        clock={clock}
                        from={1350 + ((i * 5) % 12) * 25}
                        dx={(70 + ((i * 7) % 12) * 6) * mirror}
                        dy={-130 - ((i * 5) % 12) * 7}
                        style={StyleSheet.absoluteFill}
                    >
                        <Image source={source} fadeDuration={0} style={[SIZE, { tintColor: c.ink }]} />
                    </Cue>
                ))}
            </View>
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
});
