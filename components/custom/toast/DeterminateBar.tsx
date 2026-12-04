import React from 'react';
import { View } from 'react-native';
import { useColors } from '@/lib/theme/tokens';

export interface DeterminateBarProps {
    /** Explicit, in points, like IndeterminateBar: a toast shrinks to content, so a share would measure zero. */
    width: number;
    /** 0..1; anything outside is clamped. */
    fraction: number;
    height?: number;
    color?: string;
    trackColor?: string;
    testID?: string;
}

/** Work with a known share done: a filled track, no motion, so Reduce Motion and Lite need no case. */
export default function DeterminateBar({ width, fraction, height = 3, color, trackColor, testID }: DeterminateBarProps) {
    const c = useColors();
    const share = Math.min(1, Math.max(0, fraction));
    return (
        <View
            testID={testID}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{ width, height, borderRadius: height / 2, overflow: 'hidden', backgroundColor: trackColor ?? c.surfaceRaised }}
        >
            <View
                testID={testID ? `${testID}-fill` : undefined}
                style={{ width: Math.round(width * share), height, borderRadius: height / 2, backgroundColor: color ?? c.ink2 }}
            />
        </View>
    );
}
