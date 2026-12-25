// A setup question's suggestions. They lie over the tabs from the question's bottom edge and take no room;
// with a tight window they take two rows of the layout instead. It must be a SIBLING of the question:
// Android gives no touches to a child that hangs outside its parent.
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type LayoutChangeEvent, type LayoutRectangle } from 'react-native';

import { flagForAlpha2 } from '@/components/custom/locations/location-display';
import { Appear } from '@/components/ui/appear';
import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';
import { isTight } from '../flow/tight';
import { useKeyboardHeight } from '../flow/use-keyboard-up';
import { SHEET_MAX_SCALE } from './BlankSentence';

const ROW = 44;

/** The question's frame, for `anchor`. */
export function useAnchor(): [LayoutRectangle | null, (e: LayoutChangeEvent) => void] {
    const [anchor, setAnchor] = useState<LayoutRectangle | null>(null);
    return [anchor, (e) => setAnchor(e.nativeEvent.layout)];
}

export default function SuggestOverlay({ anchor, testID, children }: { anchor: LayoutRectangle | null; testID: string; children: React.ReactNode }) {
    const colors = useColors();
    const { height } = useWindowDimensions();
    const tight = isTight(height, useKeyboardHeight());
    // Whole rows only: a town row is taller than a country row, and grows with the text size.
    const [heights, setHeights] = useState<Record<string, number>>({});
    const rows = React.Children.toArray(children) as React.ReactElement[];
    const maxHeight = rows.slice(0, tight ? 2 : 6).reduce((sum, row) => sum + (heights[String(row.key)] ?? ROW), 0);
    const over = anchor ? { position: 'absolute' as const, top: anchor.y + anchor.height, left: anchor.x, width: anchor.width } : null;
    if (!tight && !over) return null;
    return (
        <Appear testID={testID} style={[tight ? null : [over, styles.over], styles.list, { backgroundColor: colors.base, borderColor: colors.line }]}>
            <ScrollView style={{ maxHeight }} keyboardShouldPersistTaps="handled" nestedScrollEnabled testID={`${testID}-scroll`}>
                {rows.map((row, i) => (
                    <View
                        key={row.key}
                        testID={`${testID}-row-${i}`}
                        onLayout={({ nativeEvent }) => {
                            const h = nativeEvent.layout.height;
                            setHeights((all) => (all[String(row.key)] === h ? all : { ...all, [String(row.key)]: h }));
                        }}
                    >
                        {row}
                    </View>
                ))}
            </ScrollView>
        </Appear>
    );
}

export function SuggestRow({ flagAlpha2, label, onPress, testID, children }: { flagAlpha2: string; label: string; onPress: () => void; testID: string; children: React.ReactNode }) {
    const colors = useColors();
    const dir = useOnboardingDirection();
    return (
        <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={[styles.row, { flexDirection: dir.row }]} testID={testID}>
            <Text accessibilityElementsHidden importantForAccessibility="no-hide-descendants" maxFontSizeMultiplier={SHEET_MAX_SCALE} style={styles.flag}>
                {flagForAlpha2(flagAlpha2)}
            </Text>
            <Text maxFontSizeMultiplier={SHEET_MAX_SCALE} numberOfLines={1} style={[styles.name, { color: colors.ink }, dir.text]}>
                {children}
            </Text>
        </Pressable>
    );
}

export function SuggestNote({ children }: { children: string }) {
    const colors = useColors();
    const dir = useOnboardingDirection();
    return (
        <View style={styles.row}>
            <Text accessibilityLiveRegion="polite" maxFontSizeMultiplier={SHEET_MAX_SCALE} style={[styles.note, { color: colors.ink3 }, dir.text]}>
                {children}
            </Text>
        </View>
    );
}

const styles = StyleSheet.create({
    over: { zIndex: 10, elevation: 10 },
    list: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 12 },
    row: { minHeight: ROW, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12 },
    flag: { fontSize: 22, lineHeight: 33, width: 30, textAlign: 'center' },
    name: { flex: 1, fontSize: 17, lineHeight: 26, fontWeight: '500' },
    note: { flex: 1, fontSize: 14, lineHeight: 21 },
});
