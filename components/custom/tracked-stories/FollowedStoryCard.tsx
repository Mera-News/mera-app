// One followed story, as the Stories tab and setup draw it: its own title (Mera's headline, else its
// topic; never the article it was followed from), a tinted "N new" (members since the last visit), a
// remove ⊘, the latest headline, then the number of articles the phone holds and "updated 1h ago"
// ("Followed since <date>" while it has none). No publication: a story is not the outlet it was
// followed from. `folded` is the title on one line and ⊘.

import PressableCard from '@/components/custom/cards/PressableCard';
import { useOnboardingDirection } from '@/components/custom/onboarding/flow/direction';
import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import { HStack } from '@/components/ui/hstack';
import { Text } from '@/components/ui/text';
import { VStack } from '@/components/ui/vstack';
import { formatTimeAgo } from '@/lib/algorithms/time-ago';
import type TrackedStoryModel from '@/lib/database/models/TrackedStory';
import { useShownHeadline } from '@/lib/headline-titles/use-shown-headline';
import { formatDayMonth } from '@/lib/stats/visited-publications';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { useColors } from '@/lib/theme/tokens';
import { readKeepFor } from '@/lib/tracking/story-keep';
import { MaterialIcons } from '@expo/vector-icons';
import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { latestMember, timelineCount } from './merge-timeline';

/** The row tag for each keep setting other than the default. */
const KEEP_TAG = {
    '1w': { label: 'trackedStories.keepFor.oneWeek', a11y: 'trackedStories.keepFor.tagA11y.oneWeek' },
    '1m': { label: 'trackedStories.keepFor.oneMonth', a11y: 'trackedStories.keepFor.tagA11y.oneMonth' },
    always: { label: 'trackedStories.keepFor.always', a11y: 'trackedStories.keepFor.tagA11y.always' },
} as const;

/** The newest article's headline under a followed story: the story's own name is personal and never has a server title. */
function LatestHeadline({ member, color }: { member: NonNullable<ReturnType<typeof latestMember>>; color: string }) {
    const serverTitle = useShownHeadline(member.articleId, 'hold').title;
    const appLanguage = useAppLanguage();
    return (
        // The snapshot's `title` is ENGLISH; the original is `titleOriginal` (absent on older snapshots).
        <TranslatableDynamic
            text={serverTitle ?? member.title}
            textLanguage={serverTitle ? appLanguage : undefined}
            originalText={member.titleOriginal}
            originalLanguage={member.languageCode ?? null}
            numberOfLines={2}
            style={{ color, fontSize: 14, lineHeight: 19 }}
        />
    );
}

interface FollowedStoryCardProps {
    readonly story: TrackedStoryModel;
    readonly folded?: boolean;
    readonly showCount?: boolean;
    /** Without it the card is not a button. */
    readonly onPress?: () => void;
    readonly onLongPress?: () => void;
    readonly onRemove: () => void;
}

const FollowedStoryCard: React.FC<FollowedStoryCardProps> = ({
    story,
    folded = false,
    showCount = true,
    onPress,
    onLongPress,
    onRemove,
}) => {
    // The record mutates in place: the compiler would cache what it read the first time.
    'use no memo';
    const { t } = useTranslation();
    const appLanguage = useAppLanguage();
    const dir = useOnboardingDirection();
    const c = useColors();
    // Up to 2000 members: parse and count once per change of the stored JSON.
    const raw = story._getRaw('member_snapshots_json');
    const { snapshots, count } = useMemo(() => {
        const parsed = story.memberSnapshots;
        return { snapshots: parsed, count: timelineCount({ memberSnapshots: parsed }) };
    }, [story, raw]); // eslint-disable-line react-hooks/exhaustive-deps

    // Only legacy (pre-topic) rows fall back to the article's title.
    const title = story.llmHeadline ?? story.topicText ?? story.fallbackTitle;
    const isLlmHeadline = !!(story.llmHeadline ?? story.topicText);
    // Only an 'en' stamp is a fact: chat-staged labels carry the app language but are English.
    // Anything else (and a fallback title, an article's in any language) is detected.
    const titleLanguage = isLlmHeadline && story.labelLanguage === 'en' ? 'en' : null;
    const unseen = story.unseenCount ?? 0;
    const latest = latestMember(snapshots, story.memberArticleIds);
    // "Just now" stands alone elsewhere; inside this line it takes a small letter, unless it leads it (tr).
    const ago = formatTimeAgo(t, story.lastUpdateAt ?? story.createdAt);
    const line = t('trackedStories.updatedAgo', { time: ago });
    // With no article yet there was no update to report.
    const updated = !latest
        ? t('trackedStories.followedSince', { date: formatDayMonth(story.createdAt.getTime(), appLanguage) })
        : line.startsWith(ago)
          ? line
          : t('trackedStories.updatedAgo', { time: ago.charAt(0).toLowerCase() + ago.slice(1) });
    const articles = showCount && count > 0 ? t('trackedStories.articlesCount', { count }) : null;
    // The keep setting shows only when it is not the 2-day default.
    const keep = readKeepFor(story.keepFor);
    const keepTag = keep === '2d' ? null : KEEP_TAG[keep];
    const meta = [articles, updated, keepTag ? t(keepTag.label) : null].filter(Boolean).join(' · ');

    // Visual order: title (with its AI flag for a reader who lands mid-list and never hears the
    // list's AI line), new count, latest headline, meta.
    const label = [
        title,
        isLlmHeadline ? t('aiDisclosure.short') : null,
        ...(folded
            ? []
            : [
                  unseen > 0 ? t('trackedStories.updatesBadge', { count: unseen }) : null,
                  latest ? latest.title : null,
                  articles,
                  updated,
                  keepTag ? t(keepTag.a11y) : null,
              ]),
    ]
        .filter(Boolean)
        .join(', ');

    const body = (
        <VStack style={{ flex: 1, minWidth: 0, gap: 4 }}>
            <HStack className="items-start" style={{ flexDirection: dir.row, gap: 8 }}>
                <View style={{ flex: 1, minWidth: 0 }}>
                    <TranslatableDynamic
                        text={title}
                        textLanguage={titleLanguage}
                        numberOfLines={folded ? 1 : 2}
                        style={{ color: c.ink, fontSize: 17, lineHeight: 23, fontWeight: '600', ...dir.text }}
                    />
                </View>
                {!folded && unseen > 0 ? (
                    <View style={[styles.badge, { flexDirection: dir.row }]}>
                        <View style={[styles.dot, { backgroundColor: c.accentMark }]} />
                        <Text style={{ color: c.ink, fontSize: 12, lineHeight: 16, fontWeight: '700' }}>
                            {t('trackedStories.updatesBadge', { count: unseen })}
                        </Text>
                    </View>
                ) : null}
                {!folded && story.status === 'ended' ? (
                    <View style={[styles.badge, { backgroundColor: c.surfaceRaised }]}>
                        <Text style={{ color: c.ink3, fontSize: 12, lineHeight: 16, fontWeight: '600' }}>
                            {t('trackedStories.endedLabel')}
                        </Text>
                    </View>
                ) : null}
            </HStack>
            {folded ? null : (
                <>
                    {latest ? <LatestHeadline member={latest} color={c.ink2} /> : null}
                    <Text numberOfLines={1} style={[{ color: c.ink3, fontSize: 12, lineHeight: 17 }, dir.text]}>
                        {meta}
                    </Text>
                </>
            )}
        </VStack>
    );

    const card = (
        <View
            style={[
                styles.card,
                { flexDirection: dir.row, backgroundColor: c.surface, borderColor: c.line },
                dir.flip && styles.flipped,
            ]}
        >
            {onPress ? (
                body
            ) : (
                <View accessible accessibilityLabel={label} style={{ flex: 1, minWidth: 0 }}>
                    {body}
                </View>
            )}
            {/* Inside a button row the whole row is one accessibility element, so screen readers use
                its 'untrack' action instead. */}
            <Pressable
                onPress={onRemove}
                accessible={!onPress}
                importantForAccessibility={onPress ? 'no' : 'yes'}
                accessibilityRole="button"
                accessibilityLabel={`${t('trackedStories.stopFollowing')}, ${title}`}
                style={styles.remove}
                testID={`tracked-story-unfollow-${story.id}`}
            >
                <MaterialIcons name="remove-circle-outline" size={20} color={c.ink3} />
            </Pressable>
        </View>
    );

    if (!onPress) return card;
    return (
        <PressableCard
            onPress={onPress}
            onLongPress={onLongPress}
            // The row is ONE accessibility element; Stop following reaches screen readers as its action.
            accessibilityActions={[{ name: 'untrack', label: t('trackedStories.stopFollowing') }]}
            onAccessibilityAction={(e) => {
                if (e.nativeEvent.actionName === 'untrack') onRemove();
            }}
            accessibilityRole="button"
            accessibilityLabel={label}
        >
            {card}
        </PressableCard>
    );
};

const styles = StyleSheet.create({
    card: {
        alignItems: 'center',
        gap: 8,
        marginBottom: 12,
        borderRadius: 14,
        borderWidth: StyleSheet.hairlineWidth,
        paddingLeft: 16,
        paddingRight: 6,
        paddingVertical: 12,
    },
    flipped: { paddingLeft: 6, paddingRight: 16 },
    badge: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 999, paddingHorizontal: 4, paddingVertical: 3, marginTop: 2 },
    dot: { width: 6, height: 6, borderRadius: 3 },
    // A 44pt frame given back by negative margins, never hitSlop.
    remove: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});

export default FollowedStoryCard;
