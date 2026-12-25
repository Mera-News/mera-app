// The Stories tab's one page: "+ Follow a story" (the Follow a story sheet),
// every followed story live via `observeActive` (unseen first, newest next),
// then Trending now: today's hottest stories (the Follow sheet's source), and under
// it Trending this year: the country's long-running ones, not already above. One
// tap opens the follow preview (Cancel / Done); once done the story moves up into the followed list.
//
// A row: the story's own title (Mera's headline, else its topic; never the
// article it was followed from) with a tinted "N new" (members since the last
// visit, the seen watermark) and an unfollow ⊘ on the right, its latest
// headline (the newest CURRENT member, translated from its original), then
// "updated 1h ago" ("Followed since <date>" while it has no article yet). No publication: a story is not the outlet it was
// followed from. ⊘, a long press (a sheet with Stop following) and the
// screen-reader action all ask on the gluestack ConfirmDialog first. One AI line under the rows says whether every title is
// AI-written or only some (owner default F2: never claim all unless true).

import AiDisclosureCaption from '@/components/custom/AiDisclosureCaption';
import { ActionSheetRow } from '@/components/custom/cards/ArticleOverflowMenu';
import PressableCard from '@/components/custom/cards/PressableCard';
import AddRow from '@/components/custom/for-you/AddRow';
import ForYouEmptyState from '@/components/custom/for-you/ForYouEmptyState';
import { useTrendingNow, useTrendingThisYear } from '@/components/custom/onboarding/flow/hot-topics';
import { openFollowSheet } from '@/components/custom/sheets/sheet-store';
import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import { openTutorial } from '@/components/custom/tutorials/open-tutorial';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { HStack } from '@/components/ui/hstack';
import { Text } from '@/components/ui/text';
import { readKeepFor } from '@/lib/tracking/story-keep';
import { VStack } from '@/components/ui/vstack';
import type TrackedStoryModel from '@/lib/database/models/TrackedStory';
import { hapticLight } from '@/lib/haptics';
import { useListEndClearance } from '@/lib/navigation/tab-bar';
import { storiesNotTrending } from '@/lib/onboarding-data/hot-topics';
import { useOnboardingCounts } from '@/lib/onboarding-data/progress';
import { useColors } from '@/lib/theme/tokens';
import { formatTimeAgo } from '@/lib/algorithms/time-ago';
import { formatDayMonth } from '@/lib/stats/visited-publications';
import { notifyScrollTick } from '@/lib/visibility-tick';
import React, { useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { type ListRenderItem, Pressable, StyleSheet, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import Animated, { useAnimatedScrollHandler } from 'react-native-reanimated';
import { latestMember } from './merge-timeline';
import { useShownHeadline } from '@/lib/headline-titles/use-shown-headline';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { markStoriesOpened } from './use-stories-unopened';
import { useTrackedStoriesScreen } from './useTrackedStoriesScreen';
import { PAGE_CONTENT_GAP, PAGE_SIDE_INSET } from '@/components/custom/nav/page-registry';
import { usePageScrollTarget } from '@/components/custom/nav/page-scroll';
import { useTrackedScroll } from '@/components/custom/nav/use-tracked-scroll';

interface TrackedStoriesScreenProps {
    /** The tab's collapsing-header scroll handler (an Animated.FlatList's). */
    readonly scrollHandler?: ReturnType<typeof useAnimatedScrollHandler>;
    /** The tab header's height: the list's top padding. */
    readonly headerHeight?: number;
    /** False while this is not the visible page of the focused Stories tab. */
    readonly active?: boolean;
}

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

const TrackedStoriesScreen: React.FC<TrackedStoriesScreenProps> = ({
    scrollHandler,
    headerHeight = 0,
    active = true,
}) => {
    const { t, i18n } = useTranslation();
    const appLanguage = i18n?.language ?? 'en';
    useEffect(() => {
        if (active) void markStoriesOpened();
    }, [active]);
    // The tab's re-tap scrolls this page to the top (nav/page-scroll).
    const listRef = useRef<Animated.FlatList<TrackedStoryModel>>(null);
    const tracked = useTrackedScroll(scrollHandler);
    usePageScrollTarget(listRef, { getOffset: tracked.getOffset });
    const c = useColors();
    const listEndClearance = useListEndClearance();
    const {
        stories,
        menuTarget,
        setMenuTarget,
        confirmTarget,
        setConfirmTarget,
        stopPicked,
        openTimeline,
        handleConfirmUntrack,
        aiNote,
        followTrending,
        isTrendingFollowed,
    } = useTrackedStoriesScreen();
    // The country Trending asks about, as the Follow a story sheet does: null until read.
    const counts = useOnboardingCounts();

    const renderItem: ListRenderItem<TrackedStoryModel> = useCallback(
        ({ item }) => {
            // The story's own label (Mera's headline, else its topic), never
            // the headline of the article it was followed from; only legacy
            // (pre-topic) rows still fall back to that.
            const title = item.llmHeadline ?? item.topicText ?? item.fallbackTitle;
            const isLlmHeadline = !!(item.llmHeadline ?? item.topicText);
            // Only an 'en' stamp is a fact: chat-staged labels carry the app language but are English.
            // Anything else (and a fallback title, an article's in any language) is detected.
            const titleLanguage = isLlmHeadline && item.labelLanguage === 'en' ? 'en' : null;
            const unseen = item.unseenCount ?? 0;
            const latest = latestMember(item.memberSnapshots, item.memberArticleIds);
            // "Just now" stands alone elsewhere; inside this line it takes a small letter, unless it leads it (tr).
            const ago = formatTimeAgo(t, item.lastUpdateAt ?? item.createdAt);
            const line = t('trackedStories.updatedAgo', { time: ago });
            // With no article yet there was no update to report.
            const updated = !latest
                ? t('trackedStories.followedSince', { date: formatDayMonth(item.createdAt.getTime(), appLanguage) })
                : line.startsWith(ago)
                  ? line
                  : t('trackedStories.updatedAgo', { time: ago.charAt(0).toLowerCase() + ago.slice(1) });
            // The keep setting shows only when it is not the 2-day default.
            const keep = readKeepFor(item.keepFor);
            const keepTag = keep === '2d' ? null : KEEP_TAG[keep];
            const meta = keepTag ? `${updated} · ${t(keepTag.label)}` : updated;
            return (
                <PressableCard
                    onPress={() => openTimeline(item)}
                    onLongPress={() => {
                        hapticLight();
                        setMenuTarget(item);
                    }}
                    // The row is ONE accessibility element; Stop following
                    // reaches screen readers as its action.
                    accessibilityActions={[{ name: 'untrack', label: t('trackedStories.stopFollowing') }]}
                    onAccessibilityAction={(e) => {
                        if (e.nativeEvent.actionName === 'untrack') setConfirmTarget(item);
                    }}
                    accessibilityRole="button"
                    // Visual order: title (with its AI flag for a reader who
                    // lands mid-list and never hears the list's AI line), new
                    // count, latest headline, meta.
                    accessibilityLabel={[
                        title,
                        isLlmHeadline ? t('aiDisclosure.short') : null,
                        unseen > 0 ? t('trackedStories.updatesBadge', { count: unseen }) : null,
                        latest ? latest.title : null,
                        updated,
                        keepTag ? t(keepTag.a11y) : null,
                    ]
                        .filter(Boolean)
                        .join(', ')}
                >
                    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.line }]}>
                        <VStack style={{ flex: 1, minWidth: 0, gap: 4 }}>
                            <HStack className="items-start" style={{ gap: 8 }}>
                                <View style={{ flex: 1, minWidth: 0 }}>
                                    <TranslatableDynamic
                                        text={title}
                                        textLanguage={titleLanguage}
                                        numberOfLines={2}
                                        style={{ color: c.ink, fontSize: 17, lineHeight: 23, fontWeight: '600' }}
                                    />
                                </View>
                                {unseen > 0 ? (
                                    <View style={styles.badge}>
                                        <View style={[styles.dot, { backgroundColor: c.accentMark }]} />
                                        <Text style={{ color: c.ink, fontSize: 12, lineHeight: 16, fontWeight: '700' }}>
                                            {t('trackedStories.updatesBadge', { count: unseen })}
                                        </Text>
                                    </View>
                                ) : null}
                                {item.status === 'ended' ? (
                                    <View style={[styles.badge, { backgroundColor: c.surfaceRaised }]}>
                                        <Text style={{ color: c.ink3, fontSize: 12, lineHeight: 16, fontWeight: '600' }}>
                                            {t('trackedStories.endedLabel')}
                                        </Text>
                                    </View>
                                ) : null}
                            </HStack>
                            {latest ? (
                                <LatestHeadline member={latest} color={c.ink2} />
                            ) : null}
                            <Text numberOfLines={1} style={{ color: c.ink3, fontSize: 12, lineHeight: 17 }}>
                                {meta}
                            </Text>
                        </VStack>
                        {/* Unfollow: the same confirm as Stop following. Inside
                            the row's one accessibility element, so screen
                            readers use its 'untrack' action instead. */}
                        <Pressable
                            onPress={() => setConfirmTarget(item)}
                            accessible={false}
                            importantForAccessibility="no"
                            style={styles.unfollow}
                            testID={`tracked-story-unfollow-${item.id}`}
                        >
                            <MaterialIcons name="remove-circle-outline" size={20} color={c.ink3} />
                        </Pressable>
                    </View>
                </PressableCard>
            );
        },
        [t, appLanguage, c, openTimeline, setMenuTarget, setConfirmTarget],
    );

    const keyExtractor = useCallback((item: TrackedStoryModel) => item.id, []);

    return (
        <View style={{ flex: 1 }}>
            <Animated.FlatList
                ref={listRef}
                testID="tracked-stories-list"
                data={stories}
                renderItem={renderItem}
                keyExtractor={keyExtractor}
                ListHeaderComponent={
                    <View style={{ marginBottom: 12 }}>
                        <AddRow label={t('meraHints.stories.follow')} onPress={openFollowSheet} testID="stories-follow-story" />
                    </View>
                }
                ListEmptyComponent={
                    <View style={{ paddingTop: 12, paddingBottom: 12 }}>
                        <ForYouEmptyState
                            animationId="following-what-it-is"
                            title={t('trackedStories.emptyTitle')}
                            body={t('trackedStories.emptyBodyMera')}
                            action={{
                                label: t('trackedStories.learnAbout'),
                                onPress: () => openTutorial('following'),
                                testID: 'tracked-stories-learn',
                            }}
                            testID="tracked-stories-empty"
                        />
                    </View>
                }
                ListFooterComponent={
                    <>
                        {aiNote ? (
                            <View style={{ alignItems: 'center', paddingTop: 4 }}>
                                <AiDisclosureCaption variant="compact" align="left" text={aiNote} />
                            </View>
                        ) : null}
                        {/* Mounted once the country is read, so it never asks without one first. */}
                        {counts ? (
                            <Trending
                                country={counts.country}
                                isFollowed={isTrendingFollowed}
                                onFollow={followTrending}
                            />
                        ) : null}
                    </>
                }
                contentContainerStyle={{
                    paddingTop: headerHeight + PAGE_CONTENT_GAP,
                    // The same inset as the Feed's list, so the title row
                    // lines up with the rows under it.
                    paddingHorizontal: PAGE_SIDE_INSET,
                    paddingBottom: listEndClearance,
                    flexGrow: 1,
                }}
                showsVerticalScrollIndicator={false}
                onScroll={scrollHandler ? tracked.onScroll : notifyScrollTick}
                onContentSizeChange={active ? notifyScrollTick : undefined}
                scrollEventThrottle={16}
            />

            <BottomSheet
                open={!!menuTarget}
                onClose={() => setMenuTarget(null)}
                // The confirm opens once the sheet has fully gone: iOS refuses a
                // second modal over one still leaving.
                onClosed={() => {
                    const picked = stopPicked.current;
                    stopPicked.current = null;
                    if (picked) setConfirmTarget(picked);
                }}
                testID="tracked-stories-menu"
            >
                <ActionSheetRow
                    testID="tracked-stories-stop"
                    label={t('trackedStories.stopFollowing')}
                    icon="remove-circle-outline"
                    destructive
                    onPress={() => {
                        stopPicked.current = menuTarget;
                        setMenuTarget(null);
                    }}
                />
            </BottomSheet>

            <ConfirmDialog
                open={!!confirmTarget}
                title={t('trackedStories.stopFollowingConfirmTitle')}
                body={t('trackedStories.stopFollowingConfirmBody')}
                confirmLabel={t('trackedStories.stopFollowing')}
                destructive
                onConfirm={handleConfirmUntrack}
                onCancel={() => setConfirmTarget(null)}
                testID="untrack-confirm"
            />
        </View>
    );
};

interface TrendingProps {
    readonly country: string | null;
    readonly isFollowed: (text: string) => boolean;
    readonly onFollow: (label: string, search: string) => void;
}

/** Trending now (today's most covered stories) and Trending this year (the long-running ones), without
 *  what is followed. A story in both shows in Trending now. The year's list waits until Trending now
 *  has settled, so it is never pushed down after it appears. */
const Trending: React.FC<TrendingProps> = ({ country, isFollowed, onFollow }) => {
    const { t } = useTranslation();
    const { rows: today, settled } = useTrendingNow(country);
    const year = useTrendingThisYear(country);
    return (
        <>
            <TrendingRows
                title={t('trackedStories.trendingNow')}
                id="trending"
                rows={today.filter((label) => !isFollowed(label)).map((label) => ({ name: label, searchText: label }))}
                onFollow={onFollow}
            />
            {settled ? (
                <TrendingRows
                    title={t('trackedStories.trendingThisYear')}
                    id="year"
                    rows={storiesNotTrending(year, today).filter((s) => !isFollowed(s.name) && !isFollowed(s.searchText))}
                    onFollow={onFollow}
                />
            ) : null}
        </>
    );
};

interface TrendingRowsProps {
    readonly title: string;
    readonly id: 'trending' | 'year';
    readonly rows: readonly { name: string; searchText: string }[];
    readonly onFollow: TrendingProps['onFollow'];
}

/** One headed section of stories to follow, each one tap opens its follow preview; nothing with no rows. */
const TrendingRows: React.FC<TrendingRowsProps> = ({ title, id, rows, onFollow }) => {
    const { t } = useTranslation();
    const c = useColors();
    if (rows.length === 0) return null;
    return (
        <View style={{ paddingTop: 16 }}>
            <Text
                accessibilityRole="header"
                testID={`stories-${id}-title`}
                style={{ color: c.ink3, fontSize: 13, lineHeight: 18, fontWeight: '600', paddingBottom: 8, paddingHorizontal: 2 }}
            >
                {title}
            </Text>
            {rows.map(({ name, searchText }, i) => {
                return (
                    <PressableCard
                        key={searchText}
                        onPress={() => onFollow(name, searchText)}
                        accessibilityRole="button"
                        accessibilityLabel={`${t('trackedStories.followStoryA11y', { story: name })}, ${t('onboarding.v2.facts.suggestedByMera')}`}
                        testID={`stories-${id}-${i}`}
                    >
                        <View style={[styles.card, styles.trendingCard, { backgroundColor: c.surface, borderColor: c.line }]}>
                            <Text numberOfLines={2} style={{ flex: 1, minWidth: 0, color: c.ink, fontSize: 17, lineHeight: 23, fontWeight: '600' }}>
                                {name}
                            </Text>
                            <View style={[styles.followPill, { borderColor: c.line, backgroundColor: c.surfaceRaised }]}>
                                <Text style={{ color: c.ink, fontSize: 13, lineHeight: 18, fontWeight: '600' }}>
                                    {t('trackedStories.follow')}
                                </Text>
                            </View>
                        </View>
                    </PressableCard>
                );
            })}
        </View>
    );
};

const styles = StyleSheet.create({
    card: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginBottom: 12,
        borderRadius: 14,
        borderWidth: StyleSheet.hairlineWidth,
        paddingLeft: 16,
        paddingRight: 6,
        paddingVertical: 12,
    },
    badge: { flexDirection: 'row', alignItems: 'center', gap: 5, borderRadius: 999, paddingHorizontal: 4, paddingVertical: 3, marginTop: 2 },
    dot: { width: 6, height: 6, borderRadius: 3 },
    trendingCard: { paddingRight: 12 },
    followPill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
    // A 44pt frame given back by negative margins, never hitSlop.
    unfollow: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});

export default TrackedStoriesScreen;
