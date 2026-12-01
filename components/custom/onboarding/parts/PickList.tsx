// The matches a pick offers (boards 53 and 57): plain rows under the blank, where the cycling examples sit
// (no overlay, owner), with an optional faint line on top. Rows are 52 high with a hairline between them;
// one tap fills the blank. Rows shimmer while Mera writes (`pending`); the last row, the reader's own words,
// is always there and never waits for Mera.
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';
import Shimmer from './Shimmer';

/** When the follow and fact pages ask Mera for matches: this long after the last key, from this many characters. */
export const MATCH_PAUSE_MS = 500;
export const MATCH_MIN_CHARS = 3;

export interface PickRowItem {
    key: string;
    label: string;
    onPress: () => void;
    /** Mera's version: screen readers hear "Suggested by Mera" (no mark on the row, one mark per screen). */
    fromMera?: boolean;
    testID: string;
}

interface PickListProps {
    rows: readonly PickRowItem[];
    /** Shimmer rows ahead of `rows` while Mera writes. */
    pending?: number;
    /** A faint line over the rows. */
    line?: string;
    testID: string;
}


export default function PickList({ rows, pending = 0, line, testID }: PickListProps) {
    const { t } = useTranslation();
    const colors = useColors();
    const dir = useOnboardingDirection();
    const total = pending + rows.length;
    const rowStyle = (i: number) => [styles.row, i < total - 1 && { borderBottomWidth: 1, borderBottomColor: colors.line }];
    return (
        <View testID={testID}>
            {line ? <Text style={[styles.line, { color: colors.ink3 }, dir.text]}>{line}</Text> : null}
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
    line: { fontSize: 14, lineHeight: 20 },
    row: { minHeight: 52, justifyContent: 'center' },
    label: { fontSize: 17, lineHeight: 24 },
});
