// The rows a pick offers (boards 53 and 57). `floating` is the follow dropdown: a card over the chips with
// a faint line on top. `inline` is the fact's versions: plain rows under the blank. Rows are 52 high with a
// hairline between them; one tap picks. Rows shimmer while Mera writes (`pending`); the last row, the
// reader's own words, is always there and never waits for Mera.
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';
import Shimmer from './Shimmer';

export interface PickRowItem {
    key: string;
    label: string;
    onPress: () => void;
    /** Mera's version: screen readers hear "Suggested by Mera" (no mark on the row, one mark per screen). */
    fromMera?: boolean;
    testID: string;
}

interface PickListProps {
    variant: 'floating' | 'inline';
    rows: readonly PickRowItem[];
    /** Shimmer rows ahead of `rows` while Mera writes. */
    pending?: number;
    /** The faint line over a floating card. */
    line?: string;
    /** The floating card reports its height so the page can keep room for it. */
    onHeight?: (height: number) => void;
    testID: string;
}

const SHADOW_COLOR = '#000'; // a shadow is not a theme colour; ContinueButton does the same

export default function PickList({ variant, rows, pending = 0, line, onHeight, testID }: PickListProps) {
    const { t } = useTranslation();
    const colors = useColors();
    const dir = useOnboardingDirection();
    const floating = variant === 'floating';
    const total = pending + rows.length;
    const rowStyle = (i: number) => [styles.row, i < total - 1 && { borderBottomWidth: 1, borderBottomColor: colors.line }];
    return (
        <View
            onLayout={onHeight ? (e) => onHeight(e.nativeEvent.layout.height) : undefined}
            style={floating ? [styles.card, { backgroundColor: colors.surface, borderColor: colors.line, shadowColor: SHADOW_COLOR }] : undefined}
            testID={testID}
        >
            {floating && line ? <Text style={[styles.line, { color: colors.ink3 }, dir.text]}>{line}</Text> : null}
            {Array.from({ length: pending }, (_, i) => (
                <View key={`pending-${i}`} style={rowStyle(i)}>
                    <View style={styles.flex}>
                        <Shimmer label={t('onboarding.v2.news.writing')} bars={['80%']} barHeight={16} testID={`${testID}-pending-${i}`} />
                    </View>
                </View>
            ))}
            {rows.map((row, i) => (
                <Pressable
                    key={row.key}
                    onPress={row.onPress}
                    accessibilityRole="button"
                    accessibilityLabel={row.fromMera ? `${row.label}, ${t('onboarding.v2.facts.suggestedByMera')}` : row.label}
                    style={rowStyle(pending + i)}
                    testID={row.testID}
                >
                    <Text style={[styles.label, { color: colors.ink }, dir.text]}>{row.label}</Text>
                </Pressable>
            ))}
        </View>
    );
}

const styles = StyleSheet.create({
    flex: { flex: 1 },
    card: {
        position: 'absolute',
        top: 4,
        start: -12,
        end: -12,
        zIndex: 2,
        borderWidth: 1,
        borderRadius: 16,
        paddingTop: 12,
        paddingHorizontal: 16,
        paddingBottom: 4,
        shadowOffset: { width: 0, height: 12 },
        shadowOpacity: 0.35,
        shadowRadius: 32,
        elevation: 12,
    },
    line: { fontSize: 14, lineHeight: 20 },
    row: { minHeight: 52, justifyContent: 'center' },
    label: { fontSize: 17, lineHeight: 24 },
});
