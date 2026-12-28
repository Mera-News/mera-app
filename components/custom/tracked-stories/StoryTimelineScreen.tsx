import { ActionSheetRow } from '@/components/custom/cards/ArticleOverflowMenu';
import { articleHref } from '@/lib/navigation/article-href';
import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import { ArticleStandaloneCompactCard } from '@/components/custom/cards/ArticleStandaloneCompactCard';
import ExportWizardModal from '@/components/custom/saved-suggestions/ExportWizardModal';
import KeepArticlesChoice from '@/components/custom/sheets/KeepArticlesChoice';
import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Appear } from '@/components/ui/appear';
import { Box } from '@/components/ui/box';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { HStack } from '@/components/ui/hstack';
import { Pressable } from '@/components/ui/pressable';
import { Spinner } from '@/components/ui/spinner';
import { Text } from '@/components/ui/text';
import { VStack } from '@/components/ui/vstack';
import { hapticLight } from '@/lib/haptics';
import { formatDayMonth } from '@/lib/stats/visited-publications';
import { useColors } from '@/lib/theme/tokens';
import { timelineCardToArticle, type TimelineEntry } from './merge-timeline';
import { OriginalToggle, OriginalViewScope } from '@/components/custom/original-view/OriginalView';
import { type TimelineRow, useStoryTimelineScreen } from './useStoryTimelineScreen';
import StoryFilterSheet, { useFilterNames } from './StoryFilterSheet';
import WideNetNote from './WideNetNote';
import { MaterialIcons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import React, { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, ListRenderItem, RefreshControl, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MERA_BUTTON_BAR_GAP, MERA_BUTTON_SIZE } from '@/lib/navigation/tab-bar';
import { useCollapsibleHeader } from '@/lib/hooks/use-collapsible-header';
import { notifyScrollTick } from '@/lib/visibility-tick';

/** A 44pt header button, numeric (never hitSlop). */
const HEADER_BUTTON = { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' } as const;
/** The title with its i: at least a 44pt target, the i level with the title's last line. */
const TITLE_BUTTON = { minHeight: 44, justifyContent: 'center' } as const;

interface StoryTimelineScreenProps {
    trackedStoryId: string;
    onBack: () => void;
    onDeleted: () => void;
}

/**
 * A tracked story's timeline — the coverage gathered under its tracked topic,
 * newest-first. A followed story is just a topic: its members are the local
 * snapshots seeded at track time and grown by the topic reconcile each fetch
 * cycle (there is no server archive). Marks the story seen on every focus
 * (clears its unseen badge) and re-reads the local row on focus +
 * pull-to-refresh. The header renders the display label / headline (falling back
 * to the tracked title). Until the reconcile adds more members, a freshly
 * followed story shows only its originating article; a quiet note stands in when
 * empty.
 *
 * After each SUCCESSFUL load, the newest pubDate on screen is stamped as the
 * story's seen watermark (schema v44) so the reconcile counts only members
 * published after it toward the "N new" badge — backfilled OLD articles no
 * longer inflate the count.
 */
const StoryTimelineScreen: React.FC<StoryTimelineScreenProps> = ({ trackedStoryId, onBack, onDeleted }) => {
    const { t, i18n } = useTranslation();
    const appLanguage = i18n?.language ?? 'en';
    const insets = useSafeAreaInsets();
    const colors = useColors();
    const { scrollHandler } = useCollapsibleHeader();
    const {
        headline,
        headlineLanguage,
        stableClusterId,
        entries,
        filter,
        setFilter,
        clearFilter,
        filtered,
        isFiltered,
        isLoading,
        refreshing,
        emptyReason,
        followedSinceMs,
        menuOpen,
        setMenuOpen,
        stopPicked,
        confirmDelete,
        setConfirmDelete,
        confirmRemove,
        setConfirmRemove,
        exportOpen,
        setExportOpen,
        exportPicked,
        newAtOpen,
        handleConfirmDelete,
        handleConfirmRemove,
        load,
        onFocus,
        handleArticlePress,
        exportRows,
        buildExport,
        handleExportFailed,
        rows,
        keepFor,
        onKeepForChanged,
    } = useStoryTimelineScreen({ trackedStoryId, onBack, onDeleted });

    const [noteOpen, setNoteOpen] = useState(false);
    const [filterOpen, setFilterOpen] = useState(false);
    const filterNames = useFilterNames(filter);
    const listRef = useRef<FlatList<TimelineRow>>(null);
    // A new list starts at its top: iOS keeps the old offset when a list gets shorter than it.
    const toTop = () => listRef.current?.scrollToOffset({ offset: 0, animated: false });

    useFocusEffect(
        onFocus,
    );


    const renderCard = useCallback(
        (entry: TimelineEntry) => {
            const item = entry.head;
            const article = timelineCardToArticle(item);
            const askRemove = () => {
                hapticLight();
                setConfirmRemove(entry);
            };
            return (
                <ArticleStandaloneCompactCard
                    testID={`story-timeline-card-${item.articleId}`}
                    article={article}
                    similarCount={entry.copies.length}
                    onPress={() => handleArticlePress(item.articleId, stableClusterId)}
                    zoomHref={articleHref({ articleId: item.articleId, stableClusterId, trackedStoryId })}
                    // Disowning a card: long-press (kept, matching the
                    // Followed-stories list one screen up) and the ••• menu's
                    // "Not part of this story", both through the same confirm.
                    onLongPress={askRemove}
                    menuExtraItems={[
                        {
                            key: 'remove-from-story',
                            label: t('trackedStories.removeMemberAction'),
                            icon: 'remove-circle-outline',
                            testID: 'menu-remove-from-story',
                            run: askRemove,
                        },
                    ]}
                    subjectExtras={{
                        surface: 'tracked',
                        stableClusterId: stableClusterId ?? undefined,
                    }}
                />
            );
        },
        [handleArticlePress, stableClusterId, trackedStoryId, t],
    );

    const renderItem: ListRenderItem<TimelineRow> = useCallback(
        ({ item }) => {
            if (item.kind === 'day') {
                return (
                    <Text
                        accessibilityRole="header"
                        style={{ color: colors.ink3, fontSize: 13, fontWeight: '600', marginTop: 8, marginBottom: 8 }}
                    >
                        {item.label}
                    </Text>
                );
            }
            if (item.kind === 'gap') {
                // A stretch the device could not check: articles from it may be missing.
                return (
                    <HStack className="items-center py-3" space="sm" testID={`story-timeline-${item.key}`}>
                        <MaterialIcons name="sync-problem" size={18} color={colors.ink3} accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
                        <Text style={{ color: colors.ink3, fontSize: 13, lineHeight: 18, flex: 1 }}>
                            {t('trackedStories.checkGap', {
                                from: formatDayMonth(item.fromMs, appLanguage),
                                to: formatDayMonth(item.toMs, appLanguage),
                            })}
                        </Text>
                    </HStack>
                );
            }
            return renderCard(item.entry);
        },
        [renderCard, colors.ink3, t, appLanguage],
    );

    const keyExtractor = useCallback(
        (item: TimelineRow, index: number) =>
            item.kind === 'card' ? item.entry.head.articleId || `snap-${index}` : item.key,
        [],
    );

    // What comes next (FinalRead #16): under the coverage, and on its own
    // when there is none yet.
    const nextNote = (
        <HStack className="items-center px-1 py-4" space="sm" testID="story-timeline-next">
            <MaterialIcons name="history" size={18} color={colors.ink3} accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
            <Text size="sm" style={{ color: colors.ink3, flex: 1 }}>
                {t('trackedStories.nextNote')}
            </Text>
        </HStack>
    );

    const ListEmpty = isLoading ? (
        <Box className="items-center justify-center py-20">
            <Spinner size="large" />
        </Box>
    ) : isFiltered ? (
        <Box className="items-center py-20 px-8" testID="story-timeline-no-match">
            <Text style={{ color: colors.ink, fontSize: 17, lineHeight: 24, fontWeight: '600', textAlign: 'center' }}>
                {t('sources.noArticlesFound')}
            </Text>
            <Pressable
                testID="story-filter-show-all"
                onPress={clearFilter}
                accessibilityRole="button"
                style={[styles.showAll, { borderColor: colors.line }]}
            >
                <Text style={{ color: colors.ink, fontSize: 15, lineHeight: 21, fontWeight: '600', textAlign: 'center' }}>
                    {t('trackedStories.filter.showAll')}
                </Text>
            </Pressable>
        </Box>
    ) : emptyReason === 'quiet' ? (
        nextNote
    ) : (
        <Box className="items-center justify-center py-20 px-8" testID={`story-timeline-${emptyReason}`}>
            <MaterialIcons name="error-outline" size={40} color={colors.ink2} />
            <Text size="sm" className="text-ink-3 text-center mt-4">
                {emptyReason === 'gone'
                    ? t('articleDetail.storyUnavailable')
                    : t('trackedStories.timelineLoadFailed')}
            </Text>
        </Box>
    );

    // The title sits in a button: the button speaks what the title shows, and its failure.
    const [shown, setShown] = useState<{ text: string; failed: boolean } | null>(null);
    const titleLabel = [shown?.text || headline, shown?.failed ? t('feed.translationFailed') : null].filter(Boolean).join(', ');

    const title = headline ? (
        <TranslatableDynamic
            text={headline}
            textLanguage={headlineLanguage}
            as="heading"
            size="xl"
            // With the i the title is unclamped: an ellipsis would take the i with it.
            numberOfLines={entries.length > 0 ? undefined : 2}
            trailing={
                entries.length > 0 ? (
                    // The no-break space keeps the i on the last word's line.
                    <>
                        {'\u00A0'}
                        <MaterialIcons {...DECORATIVE_ICON_A11Y} testID="story-wide-net-icon" name="info-outline" size={18} color={colors.ink3} />
                    </>
                ) : null
            }
            className="text-ink shrink"
            failedGlyph={entries.length > 0 ? 'spokenByHost' : 'button'}
            onDisplayChange={(d) => setShown({ text: d.displayedText, failed: d.translationFailed })}
        />
    ) : null;

    return (
        // No fill of its own: the stack paints the page colour.
        <Box className="flex-1">
            <VStack style={{ paddingTop: insets.top + 8 }}>
                <HStack className="items-center px-2 pb-2" space="sm">
                    <Pressable
                        onPress={onBack}
                        accessibilityRole="button"
                        accessibilityLabel={t('common.back')}
                        style={HEADER_BUTTON}
                    >
                        <MaterialIcons name="arrow-back" size={24} color={colors.ink} />
                    </Pressable>
                    <Box className="flex-1 min-w-0 pr-3">
                        {entries.length > 0 ? (
                            // The title and its i are one button for the wide-net note.
                            <Pressable
                                testID="story-wide-net-info"
                                onPress={() => setNoteOpen((o) => !o)}
                                accessibilityRole="header"
                                accessibilityLabel={titleLabel}
                                accessibilityState={{ expanded: noteOpen }}
                                accessibilityHint={t('trackedStories.wideNetTitle')}
                                style={TITLE_BUTTON}
                            >
                                {title}
                            </Pressable>
                        ) : (
                            title
                        )}
                        {/* Followed since, article and new counts. No "Headlines written
                            by Mera" here (owner); the Stories list carries the AI line, and
                            an export still labels AI headlines. Wraps, never truncates. */}
                        {followedSinceMs || entries.length > 0 ? (
                            <Text size="xs" style={{ color: colors.ink3, marginTop: 2 }} testID="story-timeline-meta">
                                {(isFiltered ? [
                                    t('trackedStories.filter.shown', { shown: filtered.entries.length, count: entries.length }),
                                    filterNames,
                                ] : [
                                    followedSinceMs
                                        ? t('trackedStories.followedSince', {
                                              date: formatDayMonth(followedSinceMs, appLanguage),
                                          })
                                        : null,
                                    entries.length > 0 ? t('trackedStories.articlesCount', { count: entries.length }) : null,
                                    newAtOpen > 0 ? t('trackedStories.updatesBadge', { count: newAtOpen }) : null,
                                ])
                                    .filter(Boolean)
                                    .join(' · ')}
                            </Text>
                        ) : null}
                    </Box>
                    {/* Stopping is the ONLY way to unfollow a story (Q13): it
                        destroys everything saved here, hence the confirm. */}
                    <OriginalToggle compact />
                    <Pressable
                        testID="story-timeline-more"
                        onPress={() => setMenuOpen(true)}
                        accessibilityRole="button"
                        accessibilityLabel={t('articleMenu.openA11y')}
                        style={HEADER_BUTTON}
                    >
                        <MaterialIcons name="more-horiz" size={24} color={colors.ink} />
                    </Pressable>
                </HStack>
                {/* Always shown, whatever the entry count (an empty story still has a setting). */}
                <View style={styles.keepRow}>
                    <KeepArticlesChoice
                        storyId={trackedStoryId}
                        value={keepFor ?? undefined}
                        onChange={onKeepForChanged}
                        grouped
                        testID="story-timeline-keep-for"
                    />
                    {entries.length > 0 ? (
                        <Pressable
                            testID="story-filter-open"
                            onPress={() => setFilterOpen(true)}
                            accessibilityRole="button"
                            accessibilityLabel={t('trackedStories.filter.open')}
                            accessibilityState={{ selected: isFiltered }}
                            style={styles.filterButton}
                        >
                            <View
                                style={[
                                    styles.filterCircle,
                                    isFiltered
                                        ? { backgroundColor: colors.accent, borderColor: colors.accent }
                                        : { backgroundColor: colors.surface, borderColor: colors.line },
                                ]}
                            >
                                <MaterialIcons {...DECORATIVE_ICON_A11Y} name="filter-list" size={20} color={isFiltered ? colors.onAccent : colors.ink} />
                            </View>
                        </Pressable>
                    ) : null}
                </View>
                <Appear show={noteOpen && entries.length > 0}>
                    <WideNetNote />
                </Appear>
            </VStack>

            <BottomSheet
                open={menuOpen}
                onClose={() => setMenuOpen(false)}
                // The confirm opens once the sheet has fully gone: iOS refuses
                // a second modal over one still leaving.
                onClosed={() => {
                    if (exportPicked.current) {
                        exportPicked.current = false;
                        setExportOpen(true);
                        return;
                    }
                    if (!stopPicked.current) return;
                    stopPicked.current = false;
                    setConfirmDelete(true);
                }}
                testID="story-timeline-menu"
            >
                {/* Export, moved here from the header (owner). Only when there
                    is something to export, so it never opens an empty wizard. */}
                {!isLoading && exportRows.length > 0 ? (
                    <ActionSheetRow
                        testID="story-timeline-share"
                        label={t('storyExport.shareA11y')}
                        icon="ios-share"
                        onPress={() => {
                            exportPicked.current = true;
                            setMenuOpen(false);
                        }}
                    />
                ) : null}
                <ActionSheetRow
                    testID="story-timeline-stop"
                    label={t('trackedStories.stopFollowing')}
                    icon="remove-circle-outline"
                    destructive
                    onPress={() => {
                        stopPicked.current = true;
                        setMenuOpen(false);
                    }}
                />
            </BottomSheet>

            <StoryFilterSheet
                visible={filterOpen}
                onClose={() => setFilterOpen(false)}
                filter={filter}
                countries={filtered.countries}
                languages={filtered.languages}
                publications={filtered.publications}
                count={filtered.entries.length}
                onChange={(next) => {
                    toTop();
                    setFilter(next);
                }}
                onClear={() => {
                    if (isFiltered) toTop();
                    clearFilter();
                }}
            />

            <ConfirmDialog
                open={confirmDelete}
                title={t('trackedStories.stopFollowingConfirmTitle')}
                body={t('trackedStories.stopFollowingConfirmBody')}
                confirmLabel={t('trackedStories.stopFollowing')}
                destructive
                onConfirm={handleConfirmDelete}
                onCancel={() => setConfirmDelete(false)}
                testID="story-timeline-delete"
            />

            {/* "Not part of this story": drops ONE article and leaves the
                story followed. */}
            <ConfirmDialog
                open={!!confirmRemove}
                title={t('trackedStories.removeMemberConfirmTitle')}
                body={t('trackedStories.removeMemberConfirmBody')}
                confirmLabel={t('trackedStories.removeMemberAction')}
                destructive
                onConfirm={handleConfirmRemove}
                onCancel={() => setConfirmRemove(null)}
                testID="story-timeline-card-remove"
            />

            <ExportWizardModal
                isOpen={exportOpen}
                onClose={() => setExportOpen(false)}
                rows={exportRows}
                buildContent={buildExport}
                onFailed={handleExportFailed}
                dialogTitle={t('storyExport.shareDialogTitle')}
                reasonHint={t('storyExport.includeReasonHint')}
                testIDPrefix="story-export"
                initiallyAllSelected
                fileBaseName="mera-story"
            />

            <View style={{ flex: 1 }}>
            <Animated.FlatList
                ref={listRef}
                // Rows below the first screen ask for their translation only
                // when a scroll tick finds them on screen (lib/visibility-tick).
                onScroll={scrollHandler}
                scrollEventThrottle={16}
                onContentSizeChange={notifyScrollTick}
                data={rows}
                renderItem={renderItem}
                keyExtractor={keyExtractor}
                ListEmptyComponent={ListEmpty}
                ListFooterComponent={rows.length > 0 ? nextNote : undefined}
                refreshControl={
                    <RefreshControl
                        refreshing={refreshing}
                        onRefresh={() => load({ isRefresh: true })}
                        tintColor={colors.accent}
                        colors={[colors.accent]}
                    />
                }
                contentContainerStyle={{
                    paddingTop: 8,
                    // F35: the same 16pt side margins as Explore's list; the
                    // cards ran edge to edge.
                    paddingHorizontal: 16,
                    // The last card clears the Mera button (the detail screens' rule).
                    paddingBottom: insets.bottom + MERA_BUTTON_BAR_GAP + MERA_BUTTON_SIZE + 12,
                    flexGrow: 1,
                }}
                showsVerticalScrollIndicator={false}
            />
            </View>
        </Box>
    );
};

const styles = StyleSheet.create({
    // 44pt high for the filter's target, in the 42pt the 34pt chip and its 8pt gap take: nothing below moves.
    keepRow: { flexDirection: 'row', alignItems: 'center', minHeight: 44, marginTop: -5, marginBottom: 3, gap: 8, paddingStart: 16, paddingEnd: 11 },
    // At the row's end also while the keep choice still draws nothing.
    filterButton: { width: 44, height: 44, marginStart: 'auto', alignItems: 'center', justifyContent: 'center' },
    filterCircle: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
    showAll: { minHeight: 44, marginTop: 16, paddingHorizontal: 20, paddingVertical: 10, borderRadius: 22, borderWidth: 1, justifyContent: 'center' },
});

/** With its own View original state, off again once the reader leaves. */
const StoryTimelineScreenWithOriginal: React.FC<React.ComponentProps<typeof StoryTimelineScreen>> = (props) => (
    <OriginalViewScope>
        <StoryTimelineScreen {...props} />
    </OriginalViewScope>
);

export default StoryTimelineScreenWithOriginal;
