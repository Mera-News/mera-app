// The list glyph, centred over the page while Mera finds topics. It holds still under Lite and Reduce
// Motion. The step keeps it up for at least THINKING_MIN_MS so it never flashes.
import React, { useEffect, useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';

import StateGlyph from '@/components/custom/state-glyph/StateGlyph';
import { useColors } from '@/lib/theme/tokens';

export const THINKING_MIN_MS = 800;

/** True once `ready` and at least THINKING_MIN_MS have passed since `active` began. */
export function useThinkingDone(active: boolean, ready: boolean): boolean {
    const [waited, setWaited] = useState(false);
    useEffect(() => {
        if (!active) {
            setWaited(false);
            return undefined;
        }
        const id = setTimeout(() => setWaited(true), THINKING_MIN_MS);
        return () => clearTimeout(id);
    }, [active]);
    return active && ready && waited;
}

/**
 * The mark sits centred over the page, but the step lives under the top bar inside a scroll view: while
 * it thinks the step takes the page's height, so the centre is the page's centre.
 */
export function useThinkingFrame(active: boolean): { minHeight: number } | undefined {
    const { height } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    return active ? { minHeight: height - insets.top - insets.bottom - TOP_BAR_AND_PADDING } : undefined;
}
const TOP_BAR_AND_PADDING = 60;

export default function ThinkingMark() {
    const { t } = useTranslation();
    const colors = useColors();
    return (
        <View
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel={t('onboarding.v2.topics.thinking')}
            pointerEvents="none"
            style={styles.root}
            testID="onboarding-thinking"
        >
            <StateGlyph kind="list" size={56} color={colors.ink2} moving />
        </View>
    );
}

const styles = StyleSheet.create({
    root: { position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, alignItems: 'center', justifyContent: 'center' },
});
