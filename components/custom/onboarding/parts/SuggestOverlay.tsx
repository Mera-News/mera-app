// A setup question's suggestions. They lie over the tabs from the question's bottom edge and take no room;
// with a tight window they take two rows of the layout instead. It must be a SIBLING of the question:
// Android gives no touches to a child that hangs outside its parent. Explore's add field gives it a place of
// its own under the tabs, and says how much `room` is there.
import { MaterialIcons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type LayoutChangeEvent, type LayoutRectangle } from 'react-native';

import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { flagForAlpha2 } from '@/components/custom/locations/location-display';
import { Appear } from '@/components/ui/appear';
import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';
import { isTight } from '../flow/tight';
import { useKeyboardHeight } from '../flow/use-keyboard-up';
import { SHEET_MAX_SCALE } from './BlankSentence';

const ROW = 46;
const MOST_ROWS = 8;

/** The question's frame, for `anchor`. */
export function useAnchor(): [LayoutRectangle | null, (e: LayoutChangeEvent) => void] {
    const [anchor, setAnchor] = useState<LayoutRectangle | null>(null);
    return [anchor, (e) => setAnchor(e.nativeEvent.layout)];
}

export type SuggestPlace =
    | { readonly anchor: LayoutRectangle | null; readonly room?: undefined }
    /** The height free where the caller puts it. */
    | { readonly room: number; readonly anchor?: undefined };

export default function SuggestOverlay({ anchor, room, testID, children }: SuggestPlace & { testID: string; children: React.ReactNode }) {
    const colors = useColors();
    const { height } = useWindowDimensions();
    const tight = isTight(height, useKeyboardHeight()) && room === undefined;
    // Whole rows only: a town row is taller than a country row, and grows with the text size.
    const [heights, setHeights] = useState<Record<string, number>>({});
    const rows = React.Children.toArray(children) as React.ReactElement[];
    let maxHeight = 0;
    for (const row of rows.slice(0, tight ? 2 : MOST_ROWS)) {
        const next = maxHeight + (heights[String(row.key)] ?? ROW);
        if (room !== undefined && maxHeight > 0 && next > room) break;
        maxHeight = next;
    }
    const over = anchor ? { position: 'absolute' as const, top: anchor.y + anchor.height, left: anchor.x, width: anchor.width } : null;
    if (!tight && !over && room === undefined) return null;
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

export function SuggestRow({
    flagAlpha2,
    label,
    checked,
    onPress,
    testID,
    children,
}: {
    flagAlpha2: string;
    label: string;
    /** It has a tab already. */
    checked?: boolean;
    onPress: () => void;
    testID: string;
    children: React.ReactNode;
}) {
    const colors = useColors();
    const dir = useOnboardingDirection();
    return (
        <Pressable
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={checked ? { selected: true } : undefined}
            style={[styles.row, styles.ruled, { flexDirection: dir.row, borderBottomColor: colors.line }]}
            testID={testID}
        >
            <Text accessibilityElementsHidden importantForAccessibility="no-hide-descendants" maxFontSizeMultiplier={SHEET_MAX_SCALE} style={styles.flag}>
                {flagForAlpha2(flagAlpha2)}
            </Text>
            <Text maxFontSizeMultiplier={SHEET_MAX_SCALE} numberOfLines={1} style={[styles.name, { color: colors.ink }, dir.text]}>
                {children}
            </Text>
            <MaterialIcons {...DECORATIVE_ICON_A11Y} name={checked ? 'check' : 'add'} size={22} color={checked ? colors.ink : colors.ink3} />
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
    ruled: { marginHorizontal: 12, paddingHorizontal: 0, borderBottomWidth: StyleSheet.hairlineWidth },
    flag: { fontSize: 22, lineHeight: 33, width: 30, textAlign: 'center' },
    name: { flex: 1, fontSize: 17, lineHeight: 26, fontWeight: '500' },
    note: { flex: 1, fontSize: 14, lineHeight: 21 },
});
