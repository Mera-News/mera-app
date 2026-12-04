// The Feed tab's Stories page (FinalFeedStatus #6-8): every followed story,
// live via `observeActive` (unseen first, newest next).
//
// A row: the story's own title (Mera's headline, else its topic; never the
// article it was followed from) with a tinted "N new" (members since the last
// visit, the seen watermark) and an unfollow ⊘ on the right, its latest
// headline (the newest CURRENT member, translated from its original), then
// "updated 1h ago". No publication: a story is not the outlet it was
// followed from. ⊘, a long press (a sheet with Stop following) and the
// screen-reader action all ask on the gluestack ConfirmDialog first. One AI line under the rows says whether every title is
// AI-written or only some (owner default F2: never claim all unless true).

import AiDisclosureCaption from '@/components/custom/AiDisclosureCaption';
import { ActionSheetRow } from '@/components/custom/cards/ArticleOverflowMenu';
import PressableCard from '@/components/custom/cards/PressableCard';
import TapPressable from '@/components/custom/cards/TapPressable';
import ChatSample from '@/components/custom/floating-chat/ChatSample';
import { chatContextFor } from '@/components/custom/mera-button/mera-pages';
import { openMeraChat } from '@/components/custom/mera-button/open-mera-chat';
import ForYouEmptyState from '@/components/custom/for-you/ForYouEmptyState';
import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import { openTutorial } from '@/components/custom/tutorials/open-tutorial';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { HStack } from '@/components/ui/hstack';
import { Text } from '@/components/ui/text';
import { VStack } from '@/components/ui/vstack';
import type TrackedStoryModel from '@/lib/database/models/TrackedStory';
import { hapticLight } from '@/lib/haptics';
import { useListEndClearance, useTabBarClearance } from '@/lib/navigation/tab-bar';
import { useColors } from '@/lib/theme/tokens';
import { formatTimeAgo } from '@/lib/algorithms/time-ago';
import { notifyScrollTick } from '@/lib/visibility-tick';
import React, { useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { type ListRenderItem, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import Animated, { useAnimatedScrollHandler } from 'react-native-reanimated';
import { latestMember } from './merge-timeline';
import { markStoriesOpened } from './use-stories-unopened';
import { useTrackedStoriesScreen } from './useTrackedStoriesScreen';
import { PAGE_CONTENT_GAP, PAGE_SIDE_INSET, PAGE_TITLE_GAP } from '@/components/custom/nav/page-registry';
import { usePageScrollTarget } from '@/components/custom/nav/page-scroll';
import { useTrackedScroll } from '@/components/custom/nav/use-tracked-scroll';

interface TrackedStoriesScreenProps {
    /** The tab's collapsing-header scroll handler (an Animated.FlatList's). */
    readonly scrollHandler?: ReturnType<typeof useAnimatedScrollHandler>;
    /** The tab header's height: the list's top padding. */
    readonly headerHeight?: number;
    /** False while this is not the visible page of the focused Feed tab. */
    readonly active?: boolean;
    /** The page's title row ("Followed stories" + ?), the list's first item. */
    readonly listHeader?: React.ReactElement;
}

const TrackedStoriesScreen: React.FC<TrackedStoriesScreenProps> = ({
    scrollHandler,
    headerHeight = 0,
    active = true,
    listHeader,
}) => {
    const { t } = useTranslation();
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
    } = useTrackedStoriesScreen();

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
            const updated = t('trackedStories.updatedAgo', {
                time: formatTimeAgo(t, item.lastUpdateAt ?? item.createdAt),
            });
            const meta = updated;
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
                        meta,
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
                                // The snapshot's `title` is ENGLISH; the original
                                // is `titleOriginal` (absent on older snapshots).
                                <TranslatableDynamic
                                    text={latest.title}
                                    originalText={latest.titleOriginal}
                                    originalLanguage={latest.languageCode ?? null}
                                    numberOfLines={2}
                                    style={{ color: c.ink2, fontSize: 14, lineHeight: 19 }}
                                />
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
        [t, c, openTimeline, setMenuTarget, setConfirmTarget],
    );

    const keyExtractor = useCallback((item: TrackedStoryModel) => item.id, []);
    // The empty page's tap area runs from the header to the tab bar (a list gives its empty
    // item no height). It carries the list's end padding itself, so the strip beside the
    // Mera button is part of the tap too.
    const tabBarClearance = useTabBarClearance();
    const emptyHeight = useWindowDimensions().height - headerHeight - PAGE_CONTENT_GAP - tabBarClearance;

    return (
        <View style={{ flex: 1 }}>
            <Animated.FlatList
                ref={listRef}
                testID="tracked-stories-list"
                data={stories}
                renderItem={renderItem}
                keyExtractor={keyExtractor}
                ListHeaderComponent={listHeader ? <View style={{ marginBottom: PAGE_TITLE_GAP }}>{listHeader}</View> : undefined}
                ListEmptyComponent={
                    // A story is added in the chat, so a tap anywhere on the empty page
                    // opens it (owner). Not one accessible element: that would hide the
                    // Learn link from VoiceOver, which opens the chat from the Mera button.
                    <TapPressable
                        testID="tracked-stories-empty-open"
                        accessible={false}
                        onPress={() => openMeraChat(chatContextFor('stories'))}
                        style={{ minHeight: emptyHeight, gap: 28, paddingTop: 24, paddingBottom: listEndClearance - tabBarClearance }}
                    >
                        <ChatSample kind="stories" />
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
                    </TapPressable>
                }
                ListFooterComponent={
                    aiNote ? (
                        <View style={{ alignItems: 'center', paddingTop: 4 }}>
                            <AiDisclosureCaption variant="compact" align="left" text={aiNote} />
                        </View>
                    ) : undefined
                }
                contentContainerStyle={{
                    paddingTop: headerHeight + PAGE_CONTENT_GAP,
                    // The same inset as the Feed's list, so the title row
                    // lines up with the rows under it.
                    paddingHorizontal: PAGE_SIDE_INSET,
                    paddingBottom: stories.length === 0 ? tabBarClearance : listEndClearance,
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
    // A 44pt frame given back by negative margins, never hitSlop.
    unfollow: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});

export default TrackedStoriesScreen;
