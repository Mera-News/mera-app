import { HStack } from '@/components/ui/hstack';
import { Text } from '@/components/ui/text';
import { relevanceLabelKey } from '@/lib/relevance-utils';
import { bandOf } from '@/lib/news-harness/feed-select/ownership';
import { useColors } from '@/lib/theme/tokens';
import { MaterialIcons } from '@expo/vector-icons';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { relevanceSpokenLabel } from '@/components/custom/relevance-spoken-label';

interface RelevanceChipProps {
    relevance: number;
}

/**
 * The level pill (board `.lv`): its WORD ("High", "Med", "Low") in 11pt 700
 * spaced capitals, never colour alone. High is `ink` after a 5pt crimson dot,
 * Medium `ink2`, Low and below `ink3`, all on no fill. Emergency is a crimson
 * fill with a white label and the `warning` glyph: crimson is a mark, never
 * the label's own colour. Reads the band from `bandOf` (feed-select/ownership.ts),
 * the one band source. The box keeps the old pill's padding, so it holds its
 * place in every row.
 */
const RelevanceChip: React.FC<RelevanceChipProps> = ({ relevance }) => {
    const { t } = useTranslation();
    const c = useColors();
    const band = relevance < 0 ? null : bandOf(relevance);
    const emergency = band === 'EMERGENCY';
    const ink = emergency ? '#FFFFFF' : band === 'HIGH' ? c.ink : band === 'MEDIUM' ? c.ink2 : c.ink3;

    return (
        <View
            testID="relevance-chip"
            className="px-2 py-1"
            style={emergency ? { backgroundColor: c.accentMark, borderRadius: 4 } : undefined}
            // One spoken label for the whole chip: "High priority", not "High".
            accessible
            accessibilityLabel={relevanceSpokenLabel(t, relevance)}
        >
            <HStack className="items-center" space="xs">
                {band === 'HIGH' ? (
                    <View testID="relevance-chip-dot" style={{ width: 5, height: 5, borderRadius: 2.5, backgroundColor: c.accentMark }} />
                ) : null}
                {emergency ? <MaterialIcons name="warning" size={11} color={ink} /> : null}
                {/* `size="2xs"` is 11/16: on the type scale, so it honours Dynamic
                    Type and the text-size control, with room for any script. */}
                <Text
                    testID="relevance-chip-label"
                    size="2xs"
                    style={{ color: ink, fontWeight: '700', letterSpacing: 0.8, textTransform: 'uppercase' }}
                >
                    {t(relevanceLabelKey(relevance))}
                </Text>
            </HStack>
        </View>
    );
};

export default RelevanceChip;
