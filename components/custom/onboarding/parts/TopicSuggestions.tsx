// Mera's topic suggestions for a fact (board 12b): "Mera will keep an eye out for news regarding",
// the fact's topics as chips in two rows that scroll sideways, then two dashed chips, "+ Add your own"
// and "Suggest more". A chip's x removes that topic. The writes are the model area's hook
// (useFactTopicSuggestions); this part only draws and calls it.
import { MaterialIcons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { useColors } from '@/lib/theme/tokens';
import { notifyScrollTick } from '@/lib/visibility-tick';

import { useFactTopicSuggestions } from '../flow/deps';
import { useOnboardingDirection } from '../flow/direction';
import Shimmer from './Shimmer';

const CHIP_HEIGHT = 44;

/** Two rows, filled alternately, so the sideways scroll keeps both rows the same length. */
export function twoRows<T>(items: readonly T[]): [T[], T[]] {
    return [items.filter((_, i) => i % 2 === 0), items.filter((_, i) => i % 2 === 1)];
}

/** `skillId` is the route that wrote the fact (the row does not keep it): Suggest more uses it. */
export default function TopicSuggestions({ factId, skillId }: { factId: string | null; skillId?: string }) {
    const { t } = useTranslation();
    const colors = useColors();
    const dir = useOnboardingDirection();
    const { topics, status, remove, addOwn, suggestMore } = useFactTopicSuggestions(factId, skillId);
    const [adding, setAdding] = useState(false);
    const [own, setOwn] = useState('');

    const submitOwn = () => {
        const text = own.trim();
        if (text) addOwn(text);
        setOwn('');
        setAdding(false);
    };

    const chip = [styles.chip, { borderColor: colors.line, backgroundColor: colors.surface, flexDirection: dir.row }];
    const dashed = [styles.chip, styles.dashed, { borderColor: colors.ink3, flexDirection: dir.row }];

    const topicChips = topics.map((topic) => (
        <View key={topic.id} style={chip}>
            <TranslatableDynamic text={topic.text} style={{ ...styles.chipText, color: colors.ink }} failedGlyph="decorative" />
            <Pressable
                onPress={() => remove(topic.id)}
                accessibilityRole="button"
                accessibilityLabel={t('onboarding.v2.facts.removeTopic', { topic: topic.text })}
                style={styles.remove}
                testID={`onboarding-topic-remove-${topic.id}`}
            >
                <MaterialIcons {...DECORATIVE_ICON_A11Y} name="close" size={16} color={colors.ink3} />
            </Pressable>
        </View>
    ));
    const addChip = adding ? (
        <View key="own" style={dashed}>
            <TextInput
                autoFocus
                value={own}
                onChangeText={setOwn}
                onSubmitEditing={submitOwn}
                onBlur={submitOwn}
                returnKeyType="done"
                placeholder={t('onboarding.v2.facts.addOwnField')}
                placeholderTextColor={colors.ink3}
                accessibilityLabel={t('onboarding.v2.facts.addOwnField')}
                selectionColor={colors.accentMark}
                cursorColor={colors.accentMark}
                style={[styles.ownInput, { color: colors.ink }, dir.text]}
                testID="onboarding-topic-own-input"
            />
        </View>
    ) : (
        <Pressable key="own" onPress={() => setAdding(true)} accessibilityRole="button" style={dashed} testID="onboarding-topic-add-own">
            <Text style={[styles.chipText, { color: colors.ink2 }]}>{`+ ${t('onboarding.v2.facts.addOwn')}`}</Text>
        </Pressable>
    );
    const moreChip = (
        <Pressable key="more" onPress={suggestMore} accessibilityRole="button" style={dashed} testID="onboarding-topic-suggest-more">
            <Text style={[styles.chipText, { color: colors.ink2 }]}>{t('onboarding.v2.facts.suggestMore')}</Text>
        </Pressable>
    );
    const [top, bottom] = twoRows([...topicChips, addChip, moreChip]);

    return (
        <View style={styles.root} testID="onboarding-topics">
            <Text style={[styles.label, { color: colors.ink2 }, dir.text]}>{t('onboarding.v2.facts.topicsLabel')}</Text>
            {status === 'loading' && topics.length === 0 ? (
                <Shimmer label={t('onboarding.v2.news.writing')} bars={['70%', '50%']} barHeight={CHIP_HEIGHT - 12} />
            ) : (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.rows} onScroll={notifyScrollTick} scrollEventThrottle={16} onContentSizeChange={notifyScrollTick}>
                    <View style={[styles.row, { flexDirection: dir.row }]}>{top}</View>
                    <View style={[styles.row, { flexDirection: dir.row }]}>{bottom}</View>
                </ScrollView>
            )}
            {status === 'error' ? (
                <View style={[styles.error, { flexDirection: dir.row }]}>
                    <MaterialIcons {...DECORATIVE_ICON_A11Y} name="error-outline" size={16} color={colors.negative} />
                    <Text style={[styles.errorText, { color: colors.ink2 }, dir.text]}>{t('onboarding.v2.facts.suggestFailed')}</Text>
                    <Pressable onPress={suggestMore} accessibilityRole="button" style={styles.retry} testID="onboarding-topic-retry">
                        <Text style={[styles.retryText, { color: colors.ink }]}>{t('onboarding.v2.news.retry')}</Text>
                    </Pressable>
                </View>
            ) : null}
        </View>
    );
}

const styles = StyleSheet.create({
    root: { gap: 10 },
    label: { fontSize: 15, lineHeight: 22 },
    rows: { gap: 8 },
    row: { gap: 8 },
    chip: { minHeight: CHIP_HEIGHT, alignItems: 'center', borderRadius: CHIP_HEIGHT / 2, borderWidth: 1, paddingHorizontal: 14, gap: 2 },
    dashed: { borderStyle: 'dashed', backgroundColor: 'transparent' },
    chipText: { fontSize: 15, fontWeight: '500' },
    remove: { width: 44, height: CHIP_HEIGHT, alignItems: 'center', justifyContent: 'center', marginEnd: -14 },
    ownInput: { minWidth: 140, fontSize: 15, paddingVertical: 0 },
    error: { alignItems: 'center', gap: 6, flexWrap: 'wrap' },
    errorText: { fontSize: 13 },
    retry: { minHeight: 44, minWidth: 44, justifyContent: 'center', paddingHorizontal: 6 },
    retryText: { fontSize: 13, fontWeight: '600', textDecorationLine: 'underline' },
});
