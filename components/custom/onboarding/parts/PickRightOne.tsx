// Pick the right one (boards 12a, 13a): after the arrow Mera asks which version the reader meant,
// shows what they wrote, up to three clean versions as large rows and a last row that keeps the text
// as written. One tap saves (decision 5: no fact choice card). Rows shimmer while Mera writes; a
// place row says what kind of place it is; Mera's own rows carry her mark.
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import MeraLogo from '@/components/custom/MeraLogo';
import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { useColors } from '@/lib/theme/tokens';

import { useOnboardingDirection } from '../flow/direction';
import MeraLine from './MeraLine';
import Shimmer from './Shimmer';

export interface PickRow {
    key: string;
    title: string;
    /** "A district of Amsterdam". */
    detail?: string;
    fromMera?: boolean;
}

interface PickRightOneProps {
    question: string;
    typed: string;
    rows: PickRow[];
    loading: boolean;
    /** A save is running: rows take no second tap. */
    saving: boolean;
    onPick: (row: PickRow) => void;
    onKeep: () => void;
}

export default function PickRightOne({ question, typed, rows, loading, saving, onPick, onKeep }: PickRightOneProps) {
    const { t } = useTranslation();
    const colors = useColors();
    const dir = useOnboardingDirection();
    const rowStyle = [styles.row, { flexDirection: dir.row, borderColor: colors.line, backgroundColor: colors.surface }];

    return (
        <View style={styles.root} testID="onboarding-pick">
            <MeraLine text={question} working={loading} />
            <Text style={[styles.wrote, { color: colors.ink3 }, dir.text]}>{t('onboarding.v2.facts.youWrote', { text: typed })}</Text>

            {loading
                ? [0, 1, 2].map((i) => (
                      <View key={i} style={rowStyle}>
                          <View style={styles.flex}>
                              <Shimmer label={t('onboarding.v2.news.writing')} bars={['80%', '45%']} barHeight={16} />
                          </View>
                      </View>
                  ))
                : rows.map((row) => (
                      <Pressable
                          key={row.key}
                          onPress={() => onPick(row)}
                          disabled={saving}
                          accessibilityRole="button"
                          accessibilityLabel={[row.title, row.detail, row.fromMera ? t('onboarding.v2.facts.suggestedByMera') : null].filter(Boolean).join(', ')}
                          style={rowStyle}
                          testID={`onboarding-pick-${row.key}`}
                      >
                          {row.fromMera ? (
                              <View {...DECORATIVE_ICON_A11Y} style={styles.mark}>
                                  <MeraLogo size={18} />
                              </View>
                          ) : null}
                          <View style={styles.flex}>
                              <Text style={[styles.title, { color: colors.ink }, dir.text]}>{row.title}</Text>
                              {row.detail ? <Text style={[styles.detail, { color: colors.ink3 }, dir.text]}>{row.detail}</Text> : null}
                          </View>
                      </Pressable>
                  ))}

            <Pressable
                onPress={onKeep}
                disabled={saving}
                accessibilityRole="button"
                style={[styles.row, styles.keep, { flexDirection: dir.row, borderColor: colors.line }]}
                testID="onboarding-pick-keep"
            >
                <Text style={[styles.keepText, { color: colors.ink2 }, dir.text]}>{t('onboarding.v2.facts.keep', { text: typed })}</Text>
            </Pressable>
        </View>
    );
}

const styles = StyleSheet.create({
    root: { gap: 10 },
    flex: { flex: 1 },
    wrote: { fontSize: 15, lineHeight: 21 },
    row: { minHeight: 56, alignItems: 'center', gap: 12, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16, paddingVertical: 12 },
    mark: { width: 20, alignItems: 'center' },
    title: { fontSize: 20, lineHeight: 26, fontWeight: '600' },
    detail: { fontSize: 14, lineHeight: 19, marginTop: 2 },
    keep: { borderStyle: 'dashed' },
    keepText: { flex: 1, fontSize: 16, lineHeight: 22 },
});
