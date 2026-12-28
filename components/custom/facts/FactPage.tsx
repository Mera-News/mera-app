// The ONE page for a fact: the fact in the header, then Articles, Topics and Config. Every way in
// opens it inside the For you stack, on Articles.
//
// Counts are STORIES everywhere (owner Y1), from this fact's row of the Feed's own selector. Turning a topic down happens only here: its trash button or the
// Show less of field.
import { StatusIndicator } from '@/components/custom/chat/StatusIndicator';
import DrillDownHeader from '@/components/custom/config-panel/DrillDownHeader';
import ForYouEmptyState from '@/components/custom/for-you/ForYouEmptyState';
import { useFactStories } from '@/components/custom/for-you/useFactStories';
import InlineChoiceChip from '@/components/custom/nav/InlineChoiceChip';
import { clearHeaderBottom, reportHeaderBottom } from '@/components/custom/nav/current-surface';
import { navigateToPage } from '@/components/custom/nav/navigate-to-page';
import StateGlyph from '@/components/custom/state-glyph/StateGlyph';
import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import { useHubFacts } from '@/components/custom/you/use-hub-data';
import { Group, GroupLabel, Row } from '@/components/custom/you/rows';
import { appearIn } from '@/components/ui/appear/presets';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Pressable } from '@/components/ui/pressable';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Switch } from '@/components/ui/switch';
import { Text } from '@/components/ui/text';
import { formatTimeAgo } from '@/lib/algorithms/time-ago';
import { useRestartHold } from '@/lib/app-restart';
import { retryTopicGeneration } from '@/lib/chat-tools/tool-handlers';
import { factStartsAt, isFactWaiting } from '@/lib/database/services/fact-expiry';
import { isFactTopicsAuto, setFactTopicsAuto, type FactFeedLevel } from '@/lib/database/services/fact-service';
import { useCollapsibleHeader } from '@/lib/hooks/use-collapsible-header';
import { OriginalToggle, OriginalViewScope } from '@/components/custom/original-view/OriginalView';
import { useIsFocusedSafe } from '@/lib/hooks/use-is-focused-safe';
import logger from '@/lib/logger';
import { primaryStatement } from '@/lib/stores/fact-rows-selector';
import { useSchedulerStore } from '@/lib/scheduler/scheduler-store';
import { useListEndClearance } from '@/lib/navigation/tab-bar';
import { useColors, useThemeMode } from '@/lib/theme/tokens';
import { toastManager } from '@/lib/toast-manager';
import { notifyScrollTick } from '@/lib/visibility-tick';
import { MaterialIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, findNodeHandle, TextInput, View, type ViewInstance } from 'react-native';
import Animated from 'react-native-reanimated';
import { create } from 'zustand';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AddTopicModal from './AddTopicModal';
import { dayLabel, FactEndRow } from './FactEndRow';
import { FactPlacesRow } from './FactPlacesRow';
import { FactStartRow } from './FactStartRow';
import { factStats } from './fact-stats';
import type { StorySort } from '@/components/custom/feed/story-order';
import type { FactListItem } from '@/components/custom/for-you/fact-list-rows';
import { listItems, storiesPerTopic } from './fact-page-model';
import { sentenceCase } from './sentence-case';
import { useFactPage, type TopicRow } from './useFactPage';
import { useFactCardOf } from './use-fact-cards';
import { useFactRows } from './use-fact-rows';
import { useFactWork } from './use-fact-work';

export interface FactPageProps {
    readonly factId: string;
    /** Title shown before the facts load (no flash). */
    readonly statement?: string;
    /** Arrived through the previous fact's Next row: screen-reader focus moves to the title. */
    readonly arrivedFromNext?: boolean;
}

/** How long "Mera is finding stories" may promise before the honest line. */
const FINDING_STORIES_MS = 15_000;

const FEED_LEVELS: readonly FactFeedLevel[] = ['low', 'medium', 'high'];
const FEED_LEVEL_LABEL = {
    low: 'facts.page.filterAll',
    medium: 'facts.page.feedLevelMedium',
    high: 'facts.page.feedLevelHigh',
} as const satisfies Record<FactFeedLevel, string>;
const SORTS: readonly StorySort[] = ['priority', 'newest'];
const SORT_LABEL = {
    priority: 'facts.page.sortPriority',
    newest: 'relatedSort.newest',
} as const satisfies Record<StorySort, string>;
/** Held for the run, so the choice stays from one fact to the next; never stored. */
export const useFactSort = create<{ sort: StorySort }>(() => ({ sort: 'priority' }));
type Item = FactListItem | { kind: 'topic'; key: string; topic: TopicRow };

const FactPage: React.FC<FactPageProps> = ({ factId, statement = '', arrivedFromNext = false }) => {
    const { t, i18n } = useTranslation();
    const colors = useColors();
    const themeMode = useThemeMode();
    const insets = useSafeAreaInsets();
    const listEndClearance = useListEndClearance();
    const { scrollHandler } = useCollapsibleHeader();
    const active = useIsFocusedSafe();
    const {
        tab,
        setTab,
        fact,
        topics,
        displayStatement,
        setMenuOpen,
        menuOpen,
        pendingMenu,
        onMenuClosed,
        feedLevel,
        setFeedLevel,
        confirmTopic,
        setConfirmTopic,
        dontAsk,
        setDontAsk,
        askDeleteTopic,
        confirmDeleteTopic,
        addOpen,
        setAddOpen,
        addText,
        setAddText,
        adding,
        confirmAdd,
        suggesting,
        suggestMore,
        askRemoval,
        seeWhatToSave,
        emptyLine,
        knownIds,
        status,
        retrying,
        setRetrying,
        chips,
        phrase,
        setPhrase,
        addPhrase,
    } = useFactPage({ factId, statement, active });
    const startsAt = fact && isFactWaiting(fact) ? factStartsAt(fact) : null;
    // An unsent "Show less of" phrase is lost to a reload.
    useRestartHold(phrase.trim() !== '', 'draft:show-less', 'hard');

    // ── Header bottom for the Mera button's top corners ────────────────────
    const [headerBottom, setHeaderBottom] = useState(0);
    const headerOwner = `interest:${factId}`;
    useEffect(() => {
        if (active && headerBottom > 0) reportHeaderBottom(headerOwner, headerBottom);
        return active ? () => clearHeaderBottom(headerOwner) : undefined;
    }, [active, headerBottom, headerOwner]);

    // ── Stories ────────────────────────────────────────────────────────────
    const factRows = useFactRows(factId, active);
    const row = factRows?.rows.get(factId);
    const { groups, discarded, items, renderItem: renderStory, holdLine, holdReason } = useFactStories({ factId, row });
    const sort = useFactSort((st) => st.sort);
    const [discardedOnly, setDiscardedOnly] = useState(false);
    const topicStories = useMemo(() => storiesPerTopic(groups), [groups]);
    const total = groups.length + discarded.length;
    // The unread sit last by priority, so "below" is true there only.
    const hold = discardedOnly ? null : sort === 'priority' ? holdLine : holdReason;
    const lastNewMs = factRows ? (factStats(row, factRows.read, factRows.topics.get(factId))?.lastNewMs ?? null) : null;
    const ago = lastNewMs === null ? null : formatTimeAgo(t, lastNewMs);
    // "Just now" stands alone elsewhere; inside this line it takes a small letter, unless it leads it (tr).
    const updated = ago && t('trackedStories.updatedAgo', { time: ago });
    // The count of the list on screen. No number until the rows are read, and no zero one after.
    const listed = discardedOnly ? discarded.length : groups.length;
    const counted = !!factRows && listed > 0;
    const statLine =
        startsAt && total === 0
            ? t('you.fact.starts.on', { date: dayLabel(startsAt, i18n.language) })
            : counted && [
                  t('trackedStories.articlesCount', { count: listed }),
                  !updated || updated.startsWith(ago) ? updated : t('trackedStories.updatedAgo', { time: ago.charAt(0).toLowerCase() + ago.slice(1) }),
              ]
                  .filter(Boolean)
                  .join(' · ');

    // While this fact is being worked on the line says its card's words instead. 'empty' is settled: the
    // list below says it.
    const cardOf = useFactCardOf(factRows, active);
    const work = useFactWork(fact ? cardOf(fact).props : null);
    const doing = work.step === 'empty' ? null : work.words;
    const syncing = useSchedulerStore((s) => s.taskCurrentStatus['feed-sync'] === 'running');
    const heard = useRef<string | null>(null);
    useEffect(() => {
        if (!active || tab !== 'articles' || !doing || doing === heard.current) return;
        heard.current = doing;
        AccessibilityInfo.announceForAccessibilityWithOptions(doing, { queue: true });
    }, [active, tab, doing]);
    const line = doing ?? statLine;

    // A fact still waiting for its first stories says so for 15s, then the honest line.
    const waiting = row?.emptyReason === 'awaiting-first-run';
    const [findingExpired, setFindingExpired] = useState(false);
    useEffect(() => {
        const timer = setTimeout(() => setFindingExpired(true), FINDING_STORIES_MS);
        return () => clearTimeout(timer);
    }, []);

    // The next fact in Profile's order that has stories.
    const facts = useHubFacts();
    const nextFact = useMemo(() => {
        const idx = facts?.findIndex((f) => f.id === factId) ?? -1;
        return idx === -1 ? null : (facts?.slice(idx + 1).find((f) => factRows?.rows.get(f.id)?.groups.length) ?? null);
    }, [facts, factRows, factId]);

    // Screen-reader focus moves to the new title after a Next hop.
    const titleRef = useRef<ViewInstance>(null);
    useEffect(() => {
        if (!arrivedFromNext) return;
        const handle = findNodeHandle(titleRef.current);
        if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
    }, [arrivedFromNext, factId]);

    // ── List ───────────────────────────────────────────────────────────────
    const data: Item[] = useMemo(() => {
        if (tab === 'articles') return listItems(discardedOnly, sort, items);
        if (tab === 'topics') return topics.map((topic) => ({ kind: 'topic' as const, key: topic.id, topic }));
        return [];
    }, [tab, discardedOnly, sort, items, topics]);

    const renderItem = useCallback(
        ({ item }: { item: Item }) => {
            if (item.kind === 'topic') {
                const storyCount = topicStories(item.topic).length;
                const isNew = knownIds !== null && !knownIds.has(item.topic.id);
                const row = (
                    <View style={{ marginHorizontal: 14, flexDirection: 'row', alignItems: 'center' }}>
                        <View style={{ flex: 1 }}>
                            <Row
                                testID={`fact-topic-${item.topic.id}`}
                                title={sentenceCase(item.topic.text)}
                                translatable
                                subtitle={startsAt && storyCount === 0 ? undefined : t('facts.page.storyCount', { count: storyCount })}
                                trailing={isNew ? <NewPill label={t('facts.page.new')} /> : null}
                                onPress={() =>
                                    router.push({
                                        pathname: '/logged-in/persona-articles',
                                        params: { topicTexts: JSON.stringify([item.topic.text]), factId, topicId: item.topic.id },
                                    })
                                }
                                hideChevron
                            />
                        </View>
                        <Pressable
                            testID={`topic-delete-${item.topic.id}`}
                            onPress={() => void askDeleteTopic(item.topic)}
                            accessibilityRole="button"
                            accessibilityLabel={t('facts.page.deleteTopicA11y', { topic: item.topic.text })}
                            style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
                        >
                            <MaterialIcons name="delete-outline" size={18} color={colors.ink3} />
                        </Pressable>
                    </View>
                );
                return isNew ? <Animated.View entering={appearIn()}>{row}</Animated.View> : row;
            }
            return <View style={{ marginHorizontal: 12 }}>{renderStory(item)}</View>;
        },
        [factId, knownIds, topicStories, startsAt, colors, t, renderStory, askDeleteTopic],
    );

    const header = (
        <View style={{ paddingHorizontal: 14, gap: 12, paddingBottom: 12 }}>
            <SegmentedControl
                testID="fact-tabs"
                stretch
                accessibilityLabel={t('facts.page.title')}
                value={tab}
                onChange={setTab}
                options={[
                    { value: 'articles', label: factRows ? `${t('common.articles')} ${groups.length}` : t('common.articles') },
                    { value: 'topics', label: `${t('facts.page.topicsTab')} ${topics.length}` },
                    { value: 'config', label: t('nav.page.config') },
                ]}
            />
            {tab === 'articles' ? (
                <>
                    {/* The row keeps the toggle's height, so the list never jumps as its words change. */}
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 }}>
                        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                            {doing && work.glyph ? <StateGlyph kind={work.glyph} size={14} color={colors.ink2} moving={work.moving} /> : null}
                            {line ? (
                                <Text testID="fact-reach" numberOfLines={2} style={{ flexShrink: 1, color: colors.ink2, fontSize: 13, lineHeight: 18 }}>
                                    {line}
                                </Text>
                            ) : null}
                        </View>
                        {factRows && total > 0 && !discardedOnly ? (
                            <InlineChoiceChip<StorySort>
                                testID="fact-sort"
                                rowRole="radio"
                                options={SORTS}
                                value={sort}
                                labelOf={(o) => t(SORT_LABEL[o])}
                                a11yLabelOf={(o) => t(SORT_LABEL[o])}
                                onChange={(next) => useFactSort.setState({ sort: next })}
                            />
                        ) : null}
                        {/* While on it stays, so it can always be turned off. */}
                        {factRows && (total > 0 || discardedOnly) ? (
                            <Pressable
                                testID="fact-discarded"
                                onPress={() => setDiscardedOnly((on) => !on)}
                                accessibilityRole="button"
                                accessibilityLabel={t('facts.page.filterDiscarded')}
                                accessibilityState={{ selected: discardedOnly }}
                                style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
                            >
                                <View
                                    style={{
                                        width: 34,
                                        height: 34,
                                        borderRadius: 17,
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        backgroundColor: discardedOnly ? colors.accent : colors.surfaceRaised,
                                    }}
                                >
                                    <MaterialIcons name="visibility-off" size={18} color={discardedOnly ? colors.onAccent : colors.ink2} />
                                </View>
                            </Pressable>
                        ) : null}
                    </View>
                    {hold ? (
                        <Text size="sm" className="text-ink-2" testID="fact-feed-hold-line">
                            {hold}
                        </Text>
                    ) : null}
                </>
            ) : null}
            {tab === 'topics' && fact ? (
                <Row
                    testID="fact-topics-auto-row"
                    title={t('facts.page.topicsAuto')}
                    trailing={
                        <Switch
                            testID="fact-topics-auto"
                            value={isFactTopicsAuto(fact)}
                            onToggle={(on: boolean) => {
                                // A paired pod can refuse the write; the switch snaps back, so say why.
                                setFactTopicsAuto(fact.id, on).catch(() => toastManager.showInfo(t('you.sources.saveError')));
                            }}
                            size="md"
                            accessibilityLabel={t('facts.page.topicsAuto')}
                        />
                    }
                />
            ) : null}
            {tab === 'topics' && status === 'error' ? (
                <Pressable
                    testID="fact-topics-retry"
                    onPress={() => {
                        if (retrying || !fact) return;
                        setRetrying(true);
                        void retryTopicGeneration(fact.id, fact.statement);
                    }}
                    disabled={retrying}
                    accessibilityRole="button"
                    accessibilityLabel={`${t('chatTopics.failed')} ${t('configPanel.retryTopicGeneration')}`}
                    style={{ minHeight: 44, justifyContent: 'center' }}
                >
                    <StatusIndicator status="error" label={`${t('chatTopics.failed')} ${t('configPanel.retryTopicGeneration')}`} />
                </Pressable>
            ) : null}
            {tab === 'config' ? (
                <>
                    {/* Laid out as DayChoiceRow, the Starts and Ends rows under it. */}
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <Text style={{ color: colors.ink, fontSize: 16, fontWeight: '600' }}>{t('facts.page.showMe')}</Text>
                        <InlineChoiceChip<FactFeedLevel>
                            testID="fact-feed-level"
                            options={FEED_LEVELS}
                            value={feedLevel}
                            labelOf={(level) => t(FEED_LEVEL_LABEL[level])}
                            a11yLabelOf={(level) => `${t('facts.page.showMe')}: ${t(FEED_LEVEL_LABEL[level])}`}
                            onChange={(level) => void setFeedLevel(level)}
                        />
                    </View>
                    {fact ? <FactStartRow factId={factId} fact={fact} /> : null}
                    {fact ? <FactEndRow factId={factId} fact={fact} /> : null}
                    {fact ? <FactPlacesRow factId={factId} fact={fact} /> : null}
                </>
            ) : null}
        </View>
    );

    const topicsFooter = (
        <View style={{ paddingHorizontal: 14, paddingTop: 10, gap: 12 }}>
            {suggesting || status === 'pending' ? (
                <Row testID="fact-topics-looking" title={t('facts.page.stillLooking')} titleColor={colors.ink2} />
            ) : null}
            <View style={{ flexDirection: 'row', gap: 10 }}>
                <Pill testID="fact-add-topic" label={t('configPanel.addTopic')} icon="add" onPress={() => setAddOpen(true)} />
                {suggesting ? (
                    <View
                        testID="fact-suggesting"
                        accessible
                        accessibilityLabel={t('chatTopics.finding')}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 8 }}
                    >
                        <StateGlyph kind="list" size={16} color={colors.ink2} moving />
                        <Text style={{ color: colors.ink2, fontSize: 14 }}>{t('chatTopics.finding')}</Text>
                    </View>
                ) : askRemoval ? null : (
                    <Pill testID="fact-suggest-more" label={topics.length === 0 ? t('chatTopics.findTopics') : t('facts.page.suggestMore')} icon="auto-awesome" filled onPress={suggestMore} />
                )}
            </View>
            {askRemoval ? (
                <Pill
                    testID="fact-see-what-to-save"
                    label={t('chatTopics.seeWhatToSave')}
                    accessibilityLabel={t('chatTopics.seeWhatToSaveA11y', { statement: fact?.statement ?? '' })}
                    icon="auto-awesome"
                    filled
                    onPress={() => void seeWhatToSave()}
                />
            ) : null}
            <GroupLabel>{t('facts.page.showLessOf')}</GroupLabel>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {chips.map((chip) => (
                    <View
                        key={chip.key}
                        style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            height: 40,
                            paddingLeft: 14,
                            borderRadius: 999,
                            backgroundColor: 'transparent',
                            borderWidth: 1,
                            borderColor: colors.line,
                        }}
                    >
                        <Text style={{ color: colors.ink, fontSize: 15 }}>{sentenceCase(chip.text)}</Text>
                        <Pressable
                            onPress={() => {
                                chip.remove().catch((error) => logger.error('[FactPage] remove chip failed', error, { factId }));
                            }}
                            accessibilityRole="button"
                            accessibilityLabel={t('facts.page.removeChipA11y', { text: chip.text })}
                            style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
                        >
                            <MaterialIcons name="close" size={16} color={colors.ink2} />
                        </Pressable>
                    </View>
                ))}
            </View>
            <TextInput
                testID="fact-show-less-input"
                keyboardAppearance={themeMode}
                value={phrase}
                onChangeText={setPhrase}
                onSubmitEditing={addPhrase}
                placeholder={t('facts.page.showLessPlaceholder')}
                placeholderTextColor={colors.ink3}
                returnKeyType="done"
                accessibilityLabel={t('facts.page.showLessPlaceholder')}
                style={{
                    minHeight: 44,
                    borderRadius: 12,
                    paddingHorizontal: 14,
                    color: colors.ink,
                    backgroundColor: colors.surface,
                    borderWidth: 1,
                    borderColor: colors.line,
                    fontSize: 15,
                }}
            />
        </View>
    );

    // Nothing until the rows are read, so "no stories" never flashes before the stories.
    const articlesFooter = (
        <>
            {factRows && data.length === 0 ? (
                waiting && total === 0 && !discardedOnly ? (
                    <ForYouEmptyState
                        glyph={<StateGlyph kind="tray" size={56} color={colors.ink2} moving={syncing} />}
                        body={findingExpired ? t('forYou.emptySection.awaiting') : t('interests.findingStories')}
                        testID="fact-feed-empty-section"
                    />
                ) : (
                    <View style={{ paddingHorizontal: 18, paddingTop: 24 }} testID={discardedOnly ? 'fact-discarded-empty' : 'fact-stories-empty'}>
                        <Text style={{ color: colors.ink2, fontSize: 14, lineHeight: 20, textAlign: 'center' }}>
                            {t(discardedOnly ? 'facts.page.discardedEmpty' : 'facts.page.impactfulEmpty')}
                        </Text>
                    </View>
                )
            ) : null}
            {nextFact ? (
                <View style={{ paddingHorizontal: 14, paddingTop: 16 }}>
                    <Row
                        testID="fact-next-interest"
                        title={sentenceCase(primaryStatement(nextFact.statement))}
                        translatable
                        subtitle={t('facts.page.nextInterest')}
                        // `replace`: hopping from fact to fact must not build a back stack.
                        onPress={() =>
                            router.replace({
                                pathname: '/logged-in/app_container/feed/interest',
                                params: { factId: nextFact.id, statement: nextFact.statement, via: 'next' },
                            })
                        }
                    />
                </View>
            ) : null}
        </>
    );

    return (
        <View style={{ flex: 1, backgroundColor: colors.base }}>
            <View
                style={{ paddingTop: insets.top }}
                onLayout={(e) => setHeaderBottom(e.nativeEvent.layout.y + e.nativeEvent.layout.height)}
            >
                <DrillDownHeader
                    title={displayStatement}
                    border={false}
                    titleContent={
                        <View ref={titleRef} accessible accessibilityRole="header" style={{ paddingVertical: 8 }}>
                            <TranslatableDynamic
                                text={displayStatement}
                                style={{ color: colors.ink, fontSize: 17, lineHeight: 23, fontWeight: '600' }}
                            />
                        </View>
                    }
                    onBack={() => (router.canGoBack() ? router.back() : navigateToPage('feed'))}
                    rightAction={
                        <>
                        <OriginalToggle compact />
                        <Pressable
                            testID="fact-menu"
                            onPress={() => setMenuOpen(true)}
                            accessibilityRole="button"
                            accessibilityLabel={t('facts.page.menuA11y')}
                            style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
                        >
                            <MaterialIcons name="more-horiz" size={24} color={colors.ink} />
                        </Pressable>
                        </>
                    }
                />
            </View>
            <View style={{ flex: 1 }}>
            <Animated.FlatList
                testID="fact-page-list"
                data={data}
                keyExtractor={(item) => item.key}
                renderItem={renderItem}
                ListHeaderComponent={header}
                ListEmptyComponent={
                    tab === 'topics' && !suggesting && status !== 'pending' ? (
                        // The tutorial hero over an empty topic list (FinalMotion, Lottie moments).
                        <ForYouEmptyState testID="fact-topics-empty" compact animationId="facts-a-fact-is" body={status === 'error' ? '' : emptyLine} />
                    ) : undefined
                }
                ListFooterComponent={
                    tab === 'topics' ? topicsFooter : tab === 'articles' ? articlesFooter : undefined
                }
                onScroll={scrollHandler}
                scrollEventThrottle={16}
                onContentSizeChange={() => {
                    if (active) notifyScrollTick();
                }}
                keyboardShouldPersistTaps="handled"
                initialNumToRender={10}
                contentContainerStyle={{ paddingTop: 4, paddingBottom: listEndClearance }}
                showsVerticalScrollIndicator={false}
            />
            </View>

            <BottomSheet
                testID="fact-menu-sheet"
                open={menuOpen}
                onClose={() => setMenuOpen(false)}
                onClosed={onMenuClosed}
            >
                <Group>
                    <Row
                        testID="fact-menu-edit"
                        title={t('facts.page.edit')}
                        leadingIcon="edit"
                        onPress={() => {
                            pendingMenu.current = 'edit';
                            setMenuOpen(false);
                        }}
                        hideChevron
                    />
                    <Row
                        testID="fact-menu-delete"
                        title={t('common.delete')}
                        leadingIcon="delete-outline"
                        titleColor={colors.negative}
                        onPress={() => {
                            pendingMenu.current = 'delete';
                            setMenuOpen(false);
                        }}
                        hideChevron
                    />
                </Group>
            </BottomSheet>

            <ConfirmDialog
                testID="fact-topic-delete"
                open={confirmTopic !== null}
                title={t('facts.page.deleteTopicTitle')}
                body={t('facts.page.deleteTopicBody')}
                confirmLabel={t('common.delete')}
                destructive
                onConfirm={confirmDeleteTopic}
                onCancel={() => setConfirmTopic(null)}
                checkbox={{ label: t('common.dontAskAgain'), value: dontAsk, onChange: setDontAsk }}
            />

            <AddTopicModal
                isOpen={addOpen}
                value={addText}
                isAdding={adding}
                onChangeText={setAddText}
                onConfirm={confirmAdd}
                onCancel={() => {
                    setAddOpen(false);
                    setAddText('');
                }}
            />
        </View>
    );
};

const NewPill: React.FC<{ readonly label: string }> = ({ label }) => {
    const colors = useColors();
    return (
        <View style={{ borderRadius: 999, backgroundColor: colors.accent, paddingHorizontal: 8, height: 22, justifyContent: 'center' }}>
            <Text scaleTier="chrome" style={{ color: colors.onAccent, fontSize: 12, fontWeight: '700' }}>
                {label}
            </Text>
        </View>
    );
};

/** Add a topic (outlined) and Suggest more (filled). */
const Pill: React.FC<{
    readonly label: string;
    readonly icon: keyof typeof MaterialIcons.glyphMap;
    readonly filled?: boolean;
    readonly onPress: () => void;
    readonly testID: string;
    readonly accessibilityLabel?: string;
}> = ({ label, icon, filled = false, onPress, testID, accessibilityLabel }) => {
    const colors = useColors();
    const ink = filled ? colors.onAccent : colors.ink;
    return (
        <Pressable
            testID={testID}
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={accessibilityLabel ?? label}
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                alignSelf: 'flex-start',
                flexShrink: 1,
                gap: 6,
                minHeight: 44,
                paddingVertical: 6,
                paddingHorizontal: 18,
                borderRadius: 999,
                backgroundColor: filled ? colors.accent : 'transparent',
                borderWidth: filled ? 0 : 1,
                borderColor: colors.line,
            }}
        >
            <MaterialIcons name={icon} size={18} color={ink} />
            <Text style={{ color: ink, fontSize: 15, fontWeight: '600', flexShrink: 1 }}>{label}</Text>
        </Pressable>
    );
};

/** With its own View original state, off again once the reader leaves. */
const FactPageWithOriginal: React.FC<React.ComponentProps<typeof FactPage>> = (props) => (
    <OriginalViewScope>
        <FactPage {...props} />
    </OriginalViewScope>
);

export default FactPageWithOriginal;
