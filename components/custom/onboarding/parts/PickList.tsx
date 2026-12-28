// The matches a pick offers (boards 53 and 57): plain rows under the blank, where the cycling examples sit
// (no overlay, owner), with an optional faint line on top. Rows are 52 high (more for a long name) with a hairline between them;
// one tap fills the blank. While Mera writes, a skeleton holds the place of the whole list to come.
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { GlowHere } from '@/components/custom/setup/SetupGlow';
import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';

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
    /** A faint line over the rows. */
    line?: string;
    /** The line has nothing to say now (one row, no choice): its space stays, so the rows do not move. */
    lineHidden?: boolean;
    /** Mera is still writing its matches: a skeleton holds the whole list's place. */
    loading?: boolean;
    testID: string;
}


export default function PickList({ rows, line, lineHidden = false, loading = false, testID }: PickListProps) {
    const { t } = useTranslation();
    const colors = useColors();
    const dir = useOnboardingDirection();
    const total = rows.length;
    const rowStyle = (i: number) => [styles.row, (i < total - 1 || loading) && { borderBottomWidth: 1, borderBottomColor: colors.line }];
    return (
        <View testID={testID}>
            <GlowHere level={total ? 'next' : null} r={16} style={styles.glow} name="rows" />
            {line ? (
                <Text
                    style={[styles.line, { color: colors.ink3 }, dir.text, lineHidden && styles.hidden]}
                    accessibilityElementsHidden={lineHidden}
                    importantForAccessibility={lineHidden ? 'no-hide-descendants' : 'auto'}
                >
                    {line}
                </Text>
            ) : null}
            {rows.map((row, i) => (
                <Pressable
                    key={row.key}
                    onPress={row.onPress}
                    accessibilityRole="button"
                    accessibilityLabel={row.fromMera ? `${row.label}, ${t('onboarding.v2.facts.suggestedByMera')}` : row.label}
                    style={rowStyle(i)}
                    testID={row.testID}
                >
                    <Text style={[styles.label, { color: colors.ink }, dir.text]}>{row.label}</Text>
                </Pressable>
            ))}
            {loading ? (
                <View testID={`${testID}-loading`} accessible accessibilityRole="progressbar" accessibilityLabel={t('common.loading')}>
                    {[0, 1, 2].map((i) => (
                        <View
                            key={`skeleton-${i}`}
                            style={[styles.skeletonRow, { borderBottomColor: colors.line }]}
                        >
                            <View style={[styles.skeletonBar, { backgroundColor: colors.line, width: i === 0 ? '92%' : i === 1 ? '76%' : '60%' }]} />
                        </View>
                    ))}
                </View>
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    // The rows have no side padding: the light keeps clear of the words.
    glow: { left: -10, right: -10 },
    line: { fontSize: 14, lineHeight: 20 },
    hidden: { opacity: 0 },
    // One line and the hairline come to 52 with this padding, so a name of two lines has the same space around it.
    row: { minHeight: 52, justifyContent: 'center', paddingVertical: 13 },
    label: { fontSize: 17, lineHeight: 24 },
    skeletonRow: { minHeight: 52, justifyContent: 'center', borderBottomWidth: StyleSheet.hairlineWidth },
    skeletonBar: { height: 14, borderRadius: 7 },
});
