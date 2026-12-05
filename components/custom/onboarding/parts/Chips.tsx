// A wrapping row of chips (boards 53, 55, 57, 59): 36 high, radius 18, a 1 px line border, 15 pt text.
// With `onPress` each chip is a button that picks (today's topics, fact ideas); without it they are
// read-only and filled with ink (the topics Mera will track). Labels show in the app language; the text
// itself stays the retrieval key (as in the chat's topic chips).
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import TranslatableDynamic from '@/components/custom/TranslatableDynamic';

import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';

export interface ChipItem {
    key: string;
    label: string;
    testID?: string;
}

interface ChipsProps {
    items: readonly ChipItem[];
    /** Omitted: read-only chips. */
    onPress?: (item: ChipItem) => void;
    /** What the group is, for screen readers. */
    groupLabel?: string;
    testID?: string;
}

export default function Chips({ items, onPress, groupLabel, testID }: ChipsProps) {
    const colors = useColors();
    const dir = useOnboardingDirection();
    const on = !onPress;
    return (
        <View
            accessibilityRole="list"
            accessibilityLabel={groupLabel}
            style={[styles.row, { flexDirection: dir.row }]}
            testID={testID}
        >
            {items.map((item) => {
                const chip = [
                    styles.chip,
                    on ? { backgroundColor: colors.ink, borderColor: colors.ink } : { borderColor: colors.line },
                ];
                const label = (
                    <TranslatableDynamic
                        text={item.label}
                        textLanguage="en"
                        style={{ ...styles.text, color: on ? colors.base : colors.ink, ...dir.text }}
                        numberOfLines={1}
                        failedGlyph="decorative"
                    />
                );
                return onPress ? (
                    <Pressable key={item.key} onPress={() => onPress(item)} accessibilityRole="button" style={chip} testID={item.testID}>
                        {label}
                    </Pressable>
                ) : (
                    <View key={item.key} style={chip} testID={item.testID}>
                        {label}
                    </View>
                );
            })}
        </View>
    );
}

const styles = StyleSheet.create({
    row: { flexWrap: 'wrap', gap: 8 },
    chip: { height: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
    text: { fontSize: 15, lineHeight: 22 },
});
