// Removable chips in a wrapping row: Follow's picked stories under the sentence and Sources'
// publications inside the blank. Each chip is a 44 pt target whose x removes it.
import { MaterialIcons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';

export interface ChipItem {
    key: string;
    label: string;
}

interface ChipFieldProps {
    items: readonly ChipItem[];
    onRemove: (item: ChipItem) => void;
    /** The screen-reader label of a chip's x ("Remove {{label}}"). */
    removeLabel: (item: ChipItem) => string;
    testID?: string;
}

export default function ChipField({ items, onRemove, removeLabel, testID }: ChipFieldProps) {
    const colors = useColors();
    const dir = useOnboardingDirection();
    if (items.length === 0) return null;
    return (
        <View style={[styles.wrap, { flexDirection: dir.row }]} testID={testID}>
            {items.map((item) => (
                <View
                    key={item.key}
                    style={[styles.chip, { flexDirection: dir.row, borderColor: colors.line, backgroundColor: colors.surface }]}
                    testID={`${testID ?? 'chip'}-${item.key}`}
                >
                    <Text style={[styles.text, { color: colors.ink }, dir.text]} numberOfLines={1}>
                        {item.label}
                    </Text>
                    <Pressable
                        onPress={() => onRemove(item)}
                        accessibilityRole="button"
                        accessibilityLabel={removeLabel(item)}
                        style={styles.remove}
                        testID={`${testID ?? 'chip'}-remove-${item.key}`}
                    >
                        <MaterialIcons {...DECORATIVE_ICON_A11Y} name="close" size={16} color={colors.ink3} />
                    </Pressable>
                </View>
            ))}
        </View>
    );
}

const CHIP_HEIGHT = 44;
const styles = StyleSheet.create({
    wrap: { flexWrap: 'wrap', gap: 8 },
    chip: { minHeight: CHIP_HEIGHT, maxWidth: '100%', alignItems: 'center', borderRadius: CHIP_HEIGHT / 2, borderWidth: 1, paddingStart: 14, gap: 2 },
    text: { flexShrink: 1, fontSize: 15, fontWeight: '500' },
    remove: { width: 44, height: CHIP_HEIGHT, alignItems: 'center', justifyContent: 'center' },
});
