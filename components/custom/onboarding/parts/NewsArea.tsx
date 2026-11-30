// The news area: ONE running list for the whole onboarding. Each answer's group sits on top under its
// own small heading, earlier groups below, the world's headlines last (the data area orders them).
// Followed stories share one section heading with a subheading per story. A new group on top is
// announced (decision 15). Cards open nothing during onboarding (NewsCard).
//
// A pick shows as its group here, not as a chip (owner): a follow's or a source's heading carries the
// × that removes it. A new group slides down in from the top while the earlier ones move down under
// it, so each answer visibly lands in the list (200 to 250 ms, ease out); Lite and Reduce Motion get a
// plain fade. A removed group fades out. Groups on screen at mount are drawn at rest.
import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { LayoutAnimationConfig, LinearTransition } from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';

import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { appearExiting, useAppearEntering } from '@/components/ui/appear/presets';
import { useMotionAllowed } from '@/lib/motion-gate';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { useColors } from '@/lib/theme/tokens';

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

/** The × label for a group the reader can take back: a followed story, or one picked source. */
export function removeLabel(t: TFunction, group: OnboardingNewsGroup): string | null {
    if (!group.subject) return null;
    if (group.kind === 'follow') return t('onboarding.v2.news.stopFollowing', { story: group.subject });
    if (group.kind === 'sources') return t('onboarding.v2.news.removeSource', { source: group.subject });
    return null;
}

/** How far a new group slides down from. */
const ENTER_FROM = -24;
const MOVE = LinearTransition.duration(220);

interface NewsAreaProps {
    groups: OnboardingNewsGroup[];
    onRetry: () => void;
    /** The × on a follow's or a source's heading. */
    onRemove?: (group: OnboardingNewsGroup) => void;
}

export default function NewsArea({ groups, onRetry, onRemove }: NewsAreaProps) {
    const { t } = useTranslation();
    const colors = useColors();
    const dir = useOnboardingDirection();
    const language = useAppLanguage();
    const moves = useMotionAllowed();
    const entering = useAppearEntering({ rise: ENTER_FROM });

    const topKey = groups[0]?.key;
    const announced = useRef(topKey);
    useEffect(() => {
        if (!topKey || announced.current === topKey) return;
        announced.current = topKey;
        AccessibilityInfo.announceForAccessibility(t('onboarding.v2.news.newGroup', { heading: groupHeading(t, groups[0], language) }));
    }, [topKey, groups, t, language]);

    const faint = [styles.faint, { color: colors.ink3 }, dir.text];
    return (
        <LayoutAnimationConfig skipEntering>
            <View style={styles.root} testID="onboarding-news">
                {groups.map((group, i) => {
                    const startsFollowRun = group.kind === 'follow' && groups[i - 1]?.kind !== 'follow';
                    const timedOut = group.cards.some((c) => c.kind === 'fact' && c.why === 'timedOut');
                    const remove = onRemove ? removeLabel(t, group) : null;
                    return (
                        <Animated.View
                            key={group.key}
                            entering={entering}
                            exiting={appearExiting}
                            layout={moves ? MOVE : undefined}
                            style={styles.group}
                            testID={`onboarding-news-${group.kind}`}
                        >
                            {startsFollowRun ? (
                                <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink2 }, dir.text]}>
                                    {t('onboarding.v2.news.follow')}
                                </Text>
                            ) : null}
                            <View style={[styles.headingRow, { flexDirection: dir.row }]}>
                                <View style={styles.flex}>
                                    {group.kind === 'fact' ? (
                                        <>
                                            <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink2 }, dir.text]}>
                                                {t('onboarding.v2.news.factHeading')}
                                            </Text>
                                            <TranslatableDynamic text={group.subject ?? ''} style={{ ...styles.heading, color: colors.ink2, ...dir.text }} failedGlyph="decorative" />
                                        </>
                                    ) : group.kind === 'follow' && group.subject ? (
                                        <TranslatableDynamic text={group.subject} style={{ ...styles.subheading, color: colors.ink2, ...dir.text }} failedGlyph="decorative" />
                                    ) : (
                                        <Text accessibilityRole="header" style={[styles.heading, { color: colors.ink2 }, dir.text]}>
                                            {groupHeading(t, group, language)}
                                        </Text>
                                    )}
                                </View>
                                {remove ? (
                                    <Pressable
                                        onPress={() => onRemove?.(group)}
                                        accessibilityRole="button"
                                        accessibilityLabel={remove}
                                        style={styles.remove}
                                        testID={`onboarding-news-remove-${group.key}`}
                                    >
                                        <MaterialIcons {...DECORATIVE_ICON_A11Y} name="close" size={16} color={colors.ink3} />
                                    </Pressable>
                                ) : null}
                            </View>
                            {/* No gap of our own between cards: the Feed's rows sit on their hairlines. */}
                            <View>
                                {group.cards.map((card) =>
                                    card.kind === 'fact' ? (
                                        <FullNewsCard key={cardKey(card)} card={card} />
                                    ) : (
                                        <CompactNewsCard key={cardKey(card)} card={card} />
                                    ),
                                )}
                            </View>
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
                        </Animated.View>
                    );
                })}
            </View>
        </LayoutAnimationConfig>
    );
}

const styles = StyleSheet.create({
    root: { gap: 20 },
    group: { gap: 6 },
    flex: { flex: 1 },
    headingRow: { alignItems: 'center', minHeight: 44 },
    remove: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginEnd: -14 },
    heading: { fontSize: 13, lineHeight: 20, fontWeight: '600' },
    subheading: { fontSize: 13, lineHeight: 20, fontWeight: '500' },
    faint: { fontSize: 13, lineHeight: 20 },
    errorRow: { alignItems: 'center', gap: 8, flexWrap: 'wrap' },
    retry: { minHeight: 44, minWidth: 44, justifyContent: 'center', paddingHorizontal: 8 },
    retryText: { fontSize: 13, fontWeight: '600', textDecorationLine: 'underline' },
});
