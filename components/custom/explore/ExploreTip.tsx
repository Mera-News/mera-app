// Setup's tooltip at Explore's add button, after the first pick of a side. It never takes a touch.
import React from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/ui/text';
import type { ExploreSide } from '@/lib/navigation/page-order';
import { useColors } from '@/lib/theme/tokens';

const WIDTH: Record<ExploreSide, number> = { places: 162, publications: 178 };
const END = 14;
/** The width the tooltip covers at the chip row's end. */
export const tipRoom = (side: ExploreSide) => WIDTH[side] + END;

export default function ExploreTip({ side }: { readonly side: ExploreSide }) {
    const { t } = useTranslation();
    const colors = useColors();
    const insets = useSafeAreaInsets();
    const look = { backgroundColor: colors.panel, borderColor: colors.panelBorder };
    return (
        // Under the header's first row (56 below the status bar).
        <View pointerEvents="none" style={[styles.at, { top: insets.top + 56, width: WIDTH[side] }]} testID="explore-tip">
            <View style={[styles.box, look]}>
                <Text accessibilityLiveRegion="polite" style={[styles.words, { color: colors.ink }]}>
                    {t(side === 'places' ? 'onboarding.v2.card.morePlaces' : 'onboarding.v2.card.morePublications')}
                </Text>
            </View>
            {/* A rotated square half over the top edge, as the Mera button's tooltip points. */}
            <View style={[styles.pointer, look]} />
        </View>
    );
}

const styles = StyleSheet.create({
    at: { position: 'absolute', end: END, zIndex: 11, elevation: 11 },
    box: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 14, paddingTop: 11, paddingBottom: 12, boxShadow: '0 6px 18px rgba(0,0,0,0.3)' },
    words: { fontSize: 17, lineHeight: 24, fontWeight: '600' },
    pointer: { position: 'absolute', top: -8, end: 7, width: 16, height: 16, borderTopWidth: 1, borderStartWidth: 1, transform: [{ rotate: '45deg' }] },
});
