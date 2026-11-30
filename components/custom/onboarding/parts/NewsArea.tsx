// The news area: ONE running list for the whole onboarding. Each answer's group sits on top under its
// own small heading, earlier groups below, the world's headlines last (the data area orders them).
// Followed stories share one section heading with a subheading per story. A new group on top is
// announced (decision 15). Cards open nothing during onboarding (NewsCard).
import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';

import { useColors } from '@/lib/theme/tokens';

import { useAppLanguage } from '@/lib/stores/app-language-store';

import { countryInSentence } from '../flow/country-name';
import type { OnboardingNewsGroup } from '../flow/deps';
import { useOnboardingDirection } from '../flow/direction';
import { cardKey, CompactNewsCard, FullNewsCard } from './NewsCard';
import Shimmer from './Shimmer';

/** The country group's subject is its alpha-2 code; the heading names it in the app language. */
export function groupHeading(t: TFunction, group: OnboardingNewsGroup, language = 'en'): string {
    switch (group.kind) {
        case 'world':
            return t('onboarding.v2.news.world');
        case 'country':
            return t('onboarding.v2.news.country', { country: group.subject ? countryInSentence(group.subject, language) : '' });
        case 'follow':
            return group.subject ?? t('onboarding.v2.news.follow');
        case 'fact':
            return t('onboarding.v2.news.fact', { fact: group.subject ?? '' });
        case 'sources':
            return t('onboarding.v2.news.sources');
    }
}

interface NewsAreaProps {
    groups: OnboardingNewsGroup[];
    onRetry: () => void;
}

export default function NewsArea({ groups, onRetry }: NewsAreaProps) {
    const { t } = useTranslation();
    const colors = useColors();
    const dir = useOnboardingDirection();
    const language = useAppLanguage();

    const topKey = groups[0]?.key;
    const announced = useRef(topKey);
    useEffect(() => {
        if (!topKey || announced.current === topKey) return;
        announced.current = topKey;
        AccessibilityInfo.announceForAccessibility(t('onboarding.v2.news.newGroup', { heading: groupHeading(t, groups[0], language) }));
    }, [topKey, groups, t, language]);

    const faint = [styles.faint, { color: colors.ink3 }, dir.text];
    return (
        <View style={styles.root} testID="onboarding-news">
            {groups.map((group, i) => {
                const startsFollowRun = group.kind === 'follow' && groups[i - 1]?.kind !== 'follow';
                const timedOut = group.cards.some((c) => c.kind === 'fact' && c.why === 'timedOut');
                return (
                    <View key={group.key} style={styles.group} testID={`onboarding-news-${group.kind}`}>
                        {startsFollowRun ? (
                            <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink2 }, dir.text]}>
                                {t('onboarding.v2.news.follow')}
                            </Text>
                        ) : null}
                        <Text
                            accessibilityRole={group.kind === 'follow' ? 'text' : 'header'}
                            style={[group.kind === 'follow' ? styles.subheading : styles.heading, { color: colors.ink2 }, dir.text]}
                        >
                            {groupHeading(t, group, language)}
                        </Text>
                        {group.cards.map((card) =>
                            card.kind === 'fact' ? (
                                <FullNewsCard key={cardKey(card)} card={card} />
                            ) : (
                                <CompactNewsCard key={cardKey(card)} card={card} />
                            ),
                        )}
                        {group.status === 'loading' && group.cards.length === 0 ? (
                            <Shimmer label={t('onboarding.v2.news.reading')} bars={['100%', '80%', '60%']} barHeight={14} />
                        ) : group.status === 'empty' ? (
                            <Text style={faint}>{t(group.kind === 'follow' ? 'onboarding.v2.news.followEmpty' : 'onboarding.v2.news.empty')}</Text>
                        ) : group.status === 'offline' ? (
                            <Text style={faint}>{t('onboarding.v2.news.offline')}</Text>
                        ) : group.status === 'error' ? (
                            <View style={[styles.errorRow, { flexDirection: dir.row }]}>
                                <Text style={faint}>{t('onboarding.v2.news.error')}</Text>
                                <Pressable onPress={onRetry} accessibilityRole="button" style={styles.retry} testID="onboarding-news-retry">
                                    <Text style={[styles.retryText, { color: colors.ink }]}>{t('onboarding.v2.news.retry')}</Text>
                                </Pressable>
                            </View>
                        ) : null}
                        {timedOut ? <Text style={faint}>{t('onboarding.v2.news.stillReading')}</Text> : null}
                    </View>
                );
            })}
            {groups.length > 0 ? <Text style={[faint, styles.more]}>{t('onboarding.v2.news.more')}</Text> : null}
        </View>
    );
}

const styles = StyleSheet.create({
    root: { gap: 20 },
    group: { gap: 8 },
    heading: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
    subheading: { fontSize: 13, lineHeight: 18, fontWeight: '500' },
    faint: { fontSize: 13, lineHeight: 18 },
    errorRow: { alignItems: 'center', gap: 8, flexWrap: 'wrap' },
    retry: { minHeight: 44, minWidth: 44, justifyContent: 'center', paddingHorizontal: 8 },
    retryText: { fontSize: 13, fontWeight: '600', textDecorationLine: 'underline' },
    more: { textAlign: 'center', paddingVertical: 8 },
});
