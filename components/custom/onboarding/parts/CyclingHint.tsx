// The names in the empty "Publications I trust" blank, one at a time. Decorative: the field keeps its own name.
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text } from 'react-native';
import Animated from 'react-native-reanimated';

import { appearIn } from '@/components/ui/appear/presets';
import { useMotionAllowed } from '@/lib/motion-gate';
import { useDisplayPublication } from '@/lib/stores/publication-display-store';
import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';
import { SHEET_MAX_SCALE } from './BlankSentence';

const EACH_MS = 1800;

export default function CyclingHint({ names }: { names: readonly string[] }) {
    const colors = useColors();
    const dir = useOnboardingDirection();
    const motion = useMotionAllowed();
    const [index, setIndex] = useState(0);
    useEffect(() => {
        const timer = setInterval(() => setIndex((i) => i + 1), EACH_MS);
        return () => clearInterval(timer);
    }, []);
    const name = names[index % names.length] ?? '';
    const shown = useDisplayPublication(name) || name;
    return (
        <Animated.View key={name} entering={motion ? appearIn() : undefined} testID="onboarding-trust-hint-frame">
            <Text numberOfLines={1} maxFontSizeMultiplier={SHEET_MAX_SCALE} style={[styles.text, { color: colors.ink3 }, dir.text]} testID="onboarding-trust-hint">
                {shown}
            </Text>
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    text: { fontSize: 30, lineHeight: 45, fontWeight: '600' },
});
