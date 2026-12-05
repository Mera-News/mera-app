// Rows Mera is still writing or reading. The app's shared placeholder bars where motion is allowed;
// in Lite mode and under Reduce Motion the label shows as plain faint text instead (decision 15).
// Either way a screen reader hears the label once ("Mera is writing").
import React from 'react';
import { StyleSheet, Text, View, type DimensionValue } from 'react-native';

import { Shimmer as Bar } from '@/components/ui/shimmer';
import { useMotionAllowed } from '@/lib/motion-gate';
import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';

interface ShimmerProps {
    label: string;
    /** Bar widths, one bar per entry. */
    bars?: DimensionValue[];
    barHeight?: number;
    testID?: string;
}

export default function Shimmer({ label, bars = ['90%', '60%'], barHeight = 12, testID }: ShimmerProps) {
    const colors = useColors();
    const dir = useOnboardingDirection();
    const motion = useMotionAllowed();
    if (!motion) {
        return (
            <Text style={[styles.still, { color: colors.ink3 }, dir.text]} testID={testID}>
                {label}
            </Text>
        );
    }
    return (
        <View accessible accessibilityLabel={label} style={styles.wrap} testID={testID}>
            {bars.map((width, i) => (
                <Bar key={i} width={width} height={barHeight} radius={4} style={{ alignSelf: dir.rtl ? 'flex-end' : 'flex-start' }} />
            ))}
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: { gap: 6, paddingVertical: 2 },
    still: { fontSize: 13, lineHeight: 20 },
});
