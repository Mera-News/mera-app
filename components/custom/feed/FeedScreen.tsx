// FeedScreen — the "Feed" tab (landing tab). A vertical scroll feed of
// personalized story cards, split into a STATIC region the user has already read
// past and a DYNAMIC region below it. The order persists across app restarts.
//
// THE ZIP. New Complete suggestions are still PREPENDED into
// `feed-order-store.order`, but `order` position is only a tie-break WITHIN a
// relevance band — where a row may actually render is decided here, by the
// PINNED PREFIX (`pinnedIds`). The prefix covers every story down to the deepest
// one the user has seen, plus three cards of slack: three rows visible ⇒ six
// pinned ⇒ the seventh card is the first dynamic slot. Anything new lands at index
// >= that boundary, sorted among the dynamic region by priority. So the list
// "zips": what you have read stays put in the order you read it, and everything
// below you keeps re-ranking as news arrives. Nothing is ever inserted above the
// reader — which is also why the feed no longer opens mid-list (the old prepend
// moved the viewport by the height of every newly-inserted card).
//
// The prefix is SESSION-ONLY and resets on exactly the two events that re-freeze
// the partition (see `resetSession`).
//
// DISPLAY ORDER (feed-entries.sortFeedEntries) — three attention tiers, all
// inside the dynamic region:
//
//   [ pinned prefix — reading order, mixed tiers, static ]
//   [ tier 0 unseen — high → med → low; new arrivals land here ]
//   [ tier 1 seen but not opened ]
//   [ tier 2 opened ]
//
// The tiers decide ORDER only. There USED to be an AllCaughtUpCard divider
// spliced in at each tier boundary (variant="seen" / "read"), plus a third copy
// of the same component as the end-of-list footer (variant="end") — three
// instances of one component, differing only in headline + instruction line.
// The user reported the in-list dividers' position wasn't reliable (a card
// whose slot moves as new stories arrive and old ones sink reads as broken), so
// both were removed: the list renders nothing at a tier boundary any more.
// Exactly ONE caught-up card remains, always at the very end, under real
// cards (`listFooter`); an empty Feed never shows it (`renderEmpty`). NOTHING is ever removed for being read: a read card
// SINKS to the bottom, so it stays reachable by scrolling on. Cards leave the
// feed by exactly one route: `hydrate` dropping a persisted id whose story aged
// out of the publication window between sessions (FEED_WINDOW_MS).
//
// Every pick renders in one list: High and Medium by priority x freshness, then
// Low. New picks
// insert below the screen as they arrive (automatic insert, the default), and one
// that lands below a Low story is offered by the new-stories pill too; with it
// off, or once the reader is past every pick, they are HELD (the closed pin) behind
// the pill. High and Emergency keep
// the large card; Medium and Low are compact rows (D10). The empty states are
// the counts card plus the shortcuts (FeedShortcuts).
//
// The unviewed/viewed input to that sort is a SNAPSHOT, so a card never sinks
// under the reader mid-session. Together with the pinned prefix it refreshes at
// exactly TWO moments (see `resetSession`): an explicit pull-to-refresh, and
// returning to the app after being away longer than SESSION_RESUME_AFTER_MS —
// including every cold launch, which gets it for free because neither the
// snapshot nor the pin is persisted. Notably NOT on tab blur: opening an article
// blurs this tab, and re-sorting there made the card you just tapped vanish from
// its slot while you were reading it. And notably NOT on a SHORT background
// either — a glance at a notification must not reshuffle the list under a reader
// sitting mid-feed. Both re-sort paths return the list to the top, which is what
// makes a re-sort safe at all.
//
// Pull-to-refresh RESETS TO TOP. That gesture is the one moment the user has
// unambiguously asked for a fresh view, and it is the only moment rows move; the
// reset happens once the re-sorted list has actually committed (see the effect
// on `partitionSnapshot`), because scrolling before the commit just lets
// `maintainVisibleContentPosition` re-anchor and land mid-list again.
//
// Each card carries a small borderless action bar (feedback / save /
// share); Ask-Mera lives on the card's rationale block. The feedback button
// opens the shared ••• sheet, which records the verdict on the first answer.
// Every one of those interactions — plus opening the card — marks it `viewed`.
// New stories are inserted live below the pinned prefix, never above the reader.
//
// navx: the Feed is a PAGE of the Feed tab (FeedPages over TabPages). The tab
// owns the header (the page strip), the backdrop and the collapsing-header
// binding; this screen is the list. It is KEEP-MOUNTED in the pager, so its
// reading session (pinned prefix, partition snapshot, row session) survives
// any swipe or reorder, and everything that used to hang off "the tab is
// focused" hangs off `active` (the visible page of the focused tab) instead:
// ingest, the skip flush on leaving, seen marking, the re-tap. The seen band
// is bounded sideways too, so a warm Feed beside Interests marks nothing.

import AllCaughtUpCard from '@/components/custom/AllCaughtUpCard';
import { openAddFactSheet } from '@/components/custom/sheets/sheet-store';
import FeedProcessingCard from '@/components/custom/processing/FeedProcessingCard';
import { useStatsCardItem } from '@/components/custom/for-you/DashboardStatsCard';
import ForYouEmptyState, { FeedNoFacts } from '@/components/custom/for-you/ForYouEmptyState';
import { PendingFollowOffer } from '@/components/custom/notifications/HygieneSuggestionCard';
import { setFeedShow } from '@/components/custom/feed/feed-view-prefs';
import { showsProcessingScene, useNotReadWaiting } from '@/components/custom/for-you/feed-status-card';
import ReadHoldUpgradeButton, { useUpgradeFrom } from '@/components/custom/for-you/ReadHoldUpgradeButton';
import LeavingCard from '@/components/custom/for-you/LeavingCard';
import { useLeaveFallback } from '@/components/custom/for-you/fact-list-rows';
import { useMotionAllowed } from '@/lib/motion-gate';
import { MaterialIcons } from '@expo/vector-icons';
import { formatCount } from '@/lib/algorithms/format-count';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import type { PageHeaderBinding } from '@/components/custom/nav/types';
import FeedShortcuts from '@/components/custom/feed/FeedShortcuts';
import { ArticleSuggestionCard } from '@/components/custom/cards/ArticleSuggestionCard';
import { ArticleSuggestionCompactCard } from '@/components/custom/cards/ArticleSuggestionCompactCard';
import { resolveFeedRowDisplay } from '@/components/custom/feed/feed-row-display';
import FeedSkeleton from '@/components/custom/feed/FeedSkeleton';
import type { FeedEntry } from './feed-entries';
import NewStoriesPill from './NewStoriesPill';
import FeedMinimap, { MINIMAP_LIST_INSET } from './FeedMinimap';
import { useFeedScreen } from './useFeedScreen';
import type { CardFeedbackHandlers } from './use-feedback-sheet';
import { Appear } from '@/components/ui/appear';
import { Box } from '@/components/ui/box';
import { Icon, AlertCircleIcon, AddIcon } from '@/components/ui/icon';
import { Button, ButtonIcon, ButtonText } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Text } from '@/components/ui/text';
import { useListEndClearance } from '@/lib/navigation/tab-bar';
import type { FeedListItem } from '@/lib/stores/feed-list-selector';
import { useFeedOrderStore, type Verdict } from '@/lib/stores/feed-order-store';
import type { ForYouSuggestion } from '@/lib/stores/for-you-store';
import { useOpenedStoriesStore } from '@/lib/stores/opened-stories-store';
import { MOTION } from '@/lib/motion';
import { useColors } from '@/lib/theme/tokens';
import { notifyScrollTick } from '@/lib/visibility-tick';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, RefreshControl, View, type LayoutChangeEvent } from 'react-native';
import { useIsFocused } from 'expo-router';
import Animated from 'react-native-reanimated';
import { PAGE_CONTENT_GAP, PAGE_SIDE_INSET } from '@/components/custom/nav/page-registry';
import { planRatio, useReadingPlans } from '@/lib/subscription/reading-plans';
import { appearIn, appearOut } from '@/components/ui/appear/presets';


/** Gap between the collapsing header's bottom edge and the first card.
 *  Matches the Interests page's (`DashboardSectionsFeed`, +12). */
const CONTENT_TOP_GAP = PAGE_CONTENT_GAP;

/** The Discarded section's toggle row, after every story. Not a story: told apart by identity,
 *  cast so the list keeps its one row type (the minimap and scrollToIndex only index the stories
 *  before it). */
const DISCARDED_HEADER = { id: 'feed-discarded-header' } as FeedEntry;
// Only a leaving card gets a zIndex. On Fabric any zIndex reorders the native children, and iOS
// maintainVisibleContentPosition anchors on the first child in that order below the offset: with a
// zIndex on every cell that was the end card, so a row shrinking anywhere above it pulled the list
// back mid-drag and slid the header in.
const LEAVING_Z = { zIndex: 1 } as const;

// ── Arrival transition ──────────────────────────────────────────────────────
//
// ENTERING ONLY. No `exiting` and no `layout` on a list item: a layout
// animation under `maintainVisibleContentPosition` is how the pull-to-refresh
// bug class documented in `for-you/DashboardSectionsFeed.tsx` gets re-opened,
// and the feed is insert-only anyway, so nothing ever leaves mid-session.
//
// It fires for CARDS THAT JUST ARRIVED and for nothing else. A FlatList mounts
// and unmounts cells as the reader scrolls, so an unconditional `entering`
// animates rows that have been in the list for minutes every time they
// re-enter the window, which reads as the feed twitching rather than as
// anything arriving. `arrivingIdsRef` below is the difference.

/** One rendered feed row. Subscribes to its OWN verdict + opened state so a
 *  verdict/open change re-renders only this row, not the whole list. The action
 *  handlers are the (stable) card-action handlers from `useFeedbackSheet`, which
 *  resolve the suggestion → list-item verdict key via the screen's adapter. */
const FeedRow = React.memo(function FeedRow({
  item,
  divider,
  compact,
  noteHeldLine,
  notReadLine,
  suggestion,
  reserveNoteSpace,
  similarCount,
  onPress,
  onOpenedByLink,
  onVerdict,
  onAskMera,
  onSaveToggled,
  feedbackHandlers,
  arrives,
  registerRow,
}: {
  item: FeedListItem;
  /** Drawn above the card: the not-read divider over the first not-read card
   *  (Show: All only). Never a
   *  row of its own, so every row stays a story. */
  divider?: React.ReactNode;
  /** Medium and Low: the compact row (D10), frozen per session. */
  compact: boolean;
  /** The held note line, resolved once by the list while the reading hold
   *  is set; undefined otherwise (a pending note shows the writing state). */
  noteHeldLine: string | undefined;
  /** The not-read line naming the hold, or undefined (the plain line). */
  notReadLine: string | undefined;
  /** What the card renders: the session-frozen representative's LIVE row
   *  (`resolveFeedRowDisplay`). Never `item.suggestion` directly: the store
   *  re-elects representatives and keeps a stale copy of a row that left the
   *  pool, and neither may show up under the reader. */
  suggestion: ForYouSuggestion;
  /** Reserve the note area's height: this row was pending this session. */
  reserveNoteSpace: boolean;
  /** `FeedRowDisplay.similar`'s count, or null for no row. */
  similarCount: number | null;
  onPress: (suggestion: ForYouSuggestion) => void;
  /** A tap's bookkeeping when the card's zoom Link navigates. */
  onOpenedByLink: (suggestion: ForYouSuggestion) => void;
  onVerdict: (suggestion: ForYouSuggestion, verdict: Verdict) => void;
  onAskMera: (suggestion: ForYouSuggestion) => void;
  onSaveToggled: (suggestion: ForYouSuggestion, saved: boolean) => void;
  feedbackHandlers: CardFeedbackHandlers;
  /** ms to hold before this card's arrival transition, or null for no
   *  transition at all — a row that was already here, or a reader who asked
   *  for less motion. */
  arrives: boolean;
  /** `useVisibleIndex().registerRow`: the row's view, measured for the
   *  bottom-edge seen rule. Stable per id. */
  registerRow: (id: string) => (node: any) => void;
}) {
  const verdict = useFeedOrderStore((s) => s.verdicts[item.id]?.verdict ?? null);
  // ONE predicate decides both the read indicator and which block of the sort
  // this card lands in — otherwise a card could show the read state while
  // sitting among the unviewed. Note `articleIds`, not the union `ids`: a
  // stableClusterId match would mark a brand-new article as read because a
  // DIFFERENT article in the same ongoing story was opened.
  const openedExactly = useOpenedStoriesStore((s) => {
    const articleId = item.suggestion.articleId;
    return !!articleId && s.articleIds.has(articleId);
  });
  const hasCardState = useFeedOrderStore((s) => !!s.cardStates[item.id]);
  const seen = openedExactly || hasCardState;
  return (
    // The wrapper is UNCONDITIONAL and only `entering` varies, so the tree
    // shape never changes between renders of the same row.
    <Animated.View
      ref={registerRow(item.id)}
      entering={arrives ? appearIn() : undefined}
    >
    {divider ?? null}
    {compact ? (
      // Tap opens the article; no inline actions, the ••• menu stays
      // (D18 Q6), and the verdict goes through the Feed's handlers.
      <ArticleSuggestionCompactCard
        suggestion={suggestion}
        onPress={onPress}
        onOpenedByLink={onOpenedByLink}
        surface="for_you"
        read={seen}
        similarCount={similarCount ?? undefined}
        similarVariant="reports"
        feedbackHandlers={feedbackHandlers}
        verdict={verdict}
      />
    ) : (
    <ArticleSuggestionCard
      suggestion={suggestion}
      noteHeldLine={noteHeldLine}
      notReadLine={notReadLine}
      reserveNoteSpace={reserveNoteSpace}
      similarCount={similarCount}
      onPress={onPress}
      onOpenedByLink={onOpenedByLink}
      similarVariant="reports"
      verdict={verdict}
      onVerdict={onVerdict}
      onAskMera={onAskMera}
      onSaveToggled={onSaveToggled}
      feedbackHandlers={feedbackHandlers}
      // Seen stories get ONLY the eye indicator (`read`) — no dimming.
      // Dimming is reserved for a recorded verdict (a dislike).
      dimmed={verdict != null}
      read={seen}
      flat
    />
    )}
    </Animated.View>
  );
});

interface FeedScreenProps {
  /** The visible page of the focused Feed tab (TabPages). */
  readonly active: boolean;
  /** The tab's one collapsing header. */
  readonly header: PageHeaderBinding;
}

const FeedScreen: React.FC<FeedScreenProps> = ({ active, header }) => {
  const { t } = useTranslation();
  const colors = useColors();
  const listEndClearance = useListEndClearance();
  // "Focused" for everything this screen used to gate on the tab: the visible
  // page of the focused tab. Leaving the page is a blur (skips flush, ingest
  // pauses), exactly as switching away from the old Feed tab was.
  const isFocused = useIsFocused() && active;

  const {
    listRef,
    listData,
    picksCount,
    show,
    noteHeldLine,
    notReadLine,
    notReadDividerOn,
    leavingIds,
    onLeaveGone,
    discardedSection,
    discardedOpen,
    toggleDiscarded,
    scoredCount,
    allRowsCount,
    held,
    liveById,
    rowSessionRef,
    arrivingIdsRef,
    arrivalMotion,
    newSince,
    registerRow,
    viewabilityConfigCallbackPairs,
    onScrollToIndexFailed,
    onScroll,
    pastHeader,
    onListHeaderLayout,
    flushSkips,
    refreshing,
    onRefresh,
    openSuggestion,
    markOpenedByLink,
    onVerdict,
    onAskMera,
    onSaveToggled,
    feedbackHandlers,
    warmup,
    isLoading,
    errorMessage,
    noFacts,
    isFeedProcessing,
    lastProcessingRunFinishedAt,
    emptyHere,
    hasRows,
    issue,
    minimapOn,
    minimapRows,
    minimapFirst,
    minimapLast,
    jumpToRow,
    headerHeight,
    windowHeight,
  } = useFeedScreen({ isFocused, header });

  // While the read hold is on (not Professional), the divider is the upgrade
  // moment: how many articles Mera has not read, what the next plan reads, and
  // the one button. Otherwise the plain divider.
  const upgradeFrom = useUpgradeFrom();
  const notReadCount = useNotReadWaiting();
  const appLanguage = useAppLanguage();
  const hasNotRead = notReadCount != null && notReadCount > 0;
  const tailUpgrade = upgradeFrom !== null && hasNotRead;
  // The Unread section's header names how many articles it holds, live. It stays for the session,
  // so at 0 it says they are read instead.
  const allRead = notReadCount === 0;
  const notReadDivider = allRead
    ? t('feed.show.emptyUnread')
    : notReadCount != null
      ? t('feed.notRead.upgradeTitle', { count: notReadCount, formatted: formatCount(notReadCount, appLanguage) })
      : t('feed.notRead.divider');
  // The ratio comes from the server's plan sizes; unknown sizes show no line.
  const readingPlans = useReadingPlans();
  const upgradeRatio = readingPlans
    ? upgradeFrom === 'individual'
      ? planRatio(readingPlans.professional, readingPlans.individual)
      : planRatio(readingPlans.individual, readingPlans.starter)
    : null;
  const notReadDividerBody = tailUpgrade && upgradeRatio != null
    ? t(upgradeFrom === 'individual' ? 'feed.notRead.upgradeBodyIndividual' : 'feed.notRead.upgradeBodyStarter', { count: upgradeRatio })
    : notReadCount != null && !tailUpgrade
      ? t('feed.notRead.divider')
      : undefined;
  const notReadDividerAction = useMemo(
    () => (tailUpgrade ? <ReadHoldUpgradeButton testID="feed-tail-upgrade" align="center" /> : undefined),
    [tailUpgrade],
  );
  // A not-read story Mera discards flies down and its slot closes (LeavingCard); this drops it
  // even when its row never mounted. Then it is listed in the collapsed Discarded section.
  const motion = useMotionAllowed();
  const leavingList = useMemo(() => [...leavingIds], [leavingIds]);
  const leavingCellStyle = useCallback(
    ({ item }: { item: FeedEntry }) => (leavingIds.has(item.id) ? LEAVING_Z : undefined),
    [leavingIds],
  );
  useLeaveFallback(leavingList, motion, onLeaveGone);
  // Never on an empty list: the list's empty state (skeleton, processing card, shortcuts, a filter's
  // empty block) would give way to a lone section.
  const rows = useMemo(
    () =>
      discardedSection.count === 0 || listData.length === 0
        ? listData
        : [...listData, DISCARDED_HEADER, ...(discardedOpen ? discardedSection.rows : [])],
    [listData, discardedSection, discardedOpen],
  );
  // What only some cells need, read through a ref so `renderItem` (and so every mounted card's
  // props) stays the same when a story starts leaving or the section opens; `extraData` re-runs
  // the cells, and only a cell whose own value changed renders anything new.
  const cellState = useMemo(
    () => ({ leavingIds, discardedOpen, discardedCount: discardedSection.count, stories: listData.length }),
    [leavingIds, discardedOpen, discardedSection.count, listData.length],
  );
  const cellStateRef = useRef(cellState);
  cellStateRef.current = cellState;
  const renderItem = useCallback(
    ({ item, index }: { item: FeedEntry; index: number }) => {
      const cells = cellStateRef.current;
      if (item === DISCARDED_HEADER) {
        const open = cells.discardedOpen;
        const label = `${t('feed.show.discarded')} · ${cells.discardedCount}`;
        return (
          <Pressable
            testID="feed-discarded-toggle"
            onPress={toggleDiscarded}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ expanded: open }}
            style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, marginTop: 8 }}
          >
            <Text size="sm" className="text-ink-2">{label}</Text>
            <MaterialIcons
              name={open ? 'expand-less' : 'expand-more'}
              size={22}
              color={colors.ink2}
              accessible={false}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            />
          </Pressable>
        );
      }
      const display = resolveFeedRowDisplay(item, liveById, rowSessionRef.current);
      const discardedRow = index > cells.stories;
      const tailRow = show === 'all' && index >= picksCount && !discardedRow;
      const atDivider = show === 'all' && notReadDividerOn && index === picksCount && picksCount > 0;
      const divider = atDivider ? (
        <AllCaughtUpCard
          title={notReadDivider}
          body={notReadDividerBody}
          bodyHidden={allRead}
          action={notReadDividerAction}
          testID="feed-not-read-divider"
        />
      ) : undefined;
      const row = (
      <FeedRow
        item={item}
        // A tail row's divider sits outside its leaving wrapper, so it never leaves with it.
        divider={tailRow ? undefined : divider}
        // Picks lead the rows; the not-read tail after them keeps the large
        // card and its not-read line.
        compact={display.compact && index < picksCount}
        noteHeldLine={noteHeldLine}
        notReadLine={notReadLine}
        suggestion={display.suggestion}
        reserveNoteSpace={display.reserveNoteSpace}
        similarCount={display.similar ? display.similar.count : null}
        onPress={openSuggestion}
        onOpenedByLink={markOpenedByLink}
        onVerdict={onVerdict}
        onAskMera={onAskMera}
        onSaveToggled={onSaveToggled}
        feedbackHandlers={feedbackHandlers}
        arrives={!discardedRow && arrivalMotion && arrivingIdsRef.current.has(item.id)}
        registerRow={registerRow}
      />
      );
      // Faded on purpose, as on the fact screen: the contrast floor does not apply to discarded cards.
      if (discardedRow) return <View testID="feed-discarded-row" style={{ opacity: 0.6 }}>{row}</View>;
      if (!tailRow) return row;
      return (
        <>
          {divider ?? null}
          <LeavingCard id={item.id} leaving={cells.leavingIds.has(item.id)} onGone={onLeaveGone} testID="feed-leaving">
            {row}
          </LeavingCard>
        </>
      );
    },
    [openSuggestion, markOpenedByLink, onVerdict, onAskMera, onSaveToggled, feedbackHandlers, arrivalMotion, registerRow, liveById, rowSessionRef, arrivingIdsRef, show, picksCount, notReadDivider, notReadDividerBody, allRead, notReadDividerAction, notReadDividerOn, noteHeldLine, notReadLine, onLeaveGone, toggleDiscarded, t, colors.ink2],
  );

  const keyExtractor = useCallback((item: FeedEntry) => item.id, []);

  // The footer is the end card (Add a fact, then Refresh), then the shortcut
  // cards of the empty Feed without their "While Mera reads" header.
  //
  // Gated on a non-empty list because FlatList renders `ListFooterComponent`
  // even when `data` is empty, and an empty Feed shows the counts card and the
  // shortcuts instead (`renderEmpty`).
  const addFactAction = useMemo(
    () => (
      <Button action="primary" onPress={openAddFactSheet} testID="feed-end-add-facts">
        <ButtonIcon as={AddIcon} />
        <ButtonText>{t('facts.addFact')}</ButtonText>
      </Button>
    ),
    [t],
  );
  const listFooter = useMemo(
    () =>
      listData.length > 0 ? (
        // The list footer, never a row: a new variant fades in place.
        <Appear style={{ marginTop: 16 }} testID="feed-caught-up-footer">
          <AllCaughtUpCard
            variant="end"
            onRefresh={onRefresh}
            refreshing={refreshing}
            action={addFactAction}
            testID="feed-end-card"
          />
          <FeedShortcuts reading={false} />
        </Appear>
      ) : null,
    [listData.length, onRefresh, refreshing, addFactAction],
  );


  // What replaces the skeleton or a spinner in the empty list fades in. Never on a row.
  const emptyEntering = appearIn();
  const renderEmpty = () => {
    if (warmup === 'blank') return null;
    if (warmup === 'skeleton') return <FeedSkeleton />;
    if (isLoading) {
      return (
        <Box className="items-center justify-center py-20" testID="feed-loading">
          <Spinner size="large" />
        </Box>
      );
    }
    if (errorMessage) {
      return (
        <Box className="items-center justify-center py-20 px-6" testID="feed-error">
          <Icon as={AlertCircleIcon} size="xl" className="text-negative mb-3" />
          <Text size="md" className="text-negative text-center font-semibold mb-1">
            {t('errors.failedToLoad')}
          </Text>
          <Text size="sm" className="text-ink-3 text-center">
            {errorMessage}
          </Text>
        </Box>
      );
    }
    // No facts: the block sits in the list header (above any top headlines,
    // C4), so the empty list itself says nothing more.
    if (noFacts) return null;
    // A Show filter with nothing in it (the Feed itself has rows): its own
    // empty block, never a bare list (owner, R7).
    if (allRowsCount > 0) {
      return (
        <Animated.View key={show} entering={emptyEntering}>
          {show === 'picks' ? (
            <>
              {/* No picks is the empty Feed for a reader on the Picks view. */}
              <PendingFollowOffer />
              <ForYouEmptyState
                icon="auto-awesome"
                body={t('feed.show.emptyPicks')}
                action={{ label: t('feed.show.showAll'), onPress: () => setFeedShow('all'), testID: 'feed-show-empty-show-all' }}
                testID="feed-show-empty-picks"
              />
            </>
          ) : (
            <ForYouEmptyState icon="done-all" body={t('feed.show.emptyUnread')} testID="feed-show-empty-unread" />
          )}
        </Animated.View>
      );
    }
    // Nothing to show (FinalFeed "Feed, empty after a long gap"): the counts
    // card (the list's first item, collapsed: `emptyHere` below) says which state
    // this is; the list shows the shortcuts. They fold away when the first rows
    // land. The first run after setup keeps the processing scene unless an
    // issue is current (the card then speaks).
    // One wrapper for both, so the shortcuts stay mounted when the first run ends.
    const scene = showsProcessingScene({ runFinished: lastProcessingRunFinishedAt !== null, issue });
    return (
      <Animated.View key="idle" entering={emptyEntering} exiting={scene ? undefined : appearOut()}>
        {scene ? <FeedProcessingCard /> : null}
        <FeedShortcuts reading={scene || isFeedProcessing} />
      </Animated.View>
    );
  };

  // The list's first item: the no-facts block, or the counts card.
  const cardItem = useStatsCardItem(emptyHere, hasRows);
  // The Feed bar sits right under the page tabs (owner: no gap above it); the bar's 44pt row already spaces it.
  const topGap = cardItem ? 0 : CONTENT_TOP_GAP;
  // Wrapped to measure it for `pastHeader` (use-anchor-past-header).
  // First run with only not-read cards: the processing scene stays on top,
  // the tail below it (owner, R4).
  // Only over rendered rows: with none, `renderEmpty` draws the scene itself.
  const processingOnTop =
    !noFacts &&
    scoredCount === 0 &&
    listData.length > 0 &&
    showsProcessingScene({ runFinished: lastProcessingRunFinishedAt !== null, issue });
  // The Feed bar's measured height (with anything under it), for the pill.
  const [listHeaderHeight, setListHeaderHeight] = useState(0);
  const onHeaderLayout = useCallback(
    (e: LayoutChangeEvent) => {
      setListHeaderHeight(e.nativeEvent.layout.height);
      onListHeaderLayout(e);
    },
    [onListHeaderLayout],
  );
  const headerNode = useMemo(() => {
    const item = noFacts ? <FeedNoFacts view="continuous" /> : cardItem;
    if (!item && !processingOnTop) return null;
    return (
      <View onLayout={onHeaderLayout}>
        {item}
        {processingOnTop ? <FeedProcessingCard /> : null}
      </View>
    );
  }, [noFacts, cardItem, onHeaderLayout, processingOnTop]);

  return (
    // No backdrop and no header: the tab (TabPages) draws both.
    <Box className="flex-1" testID="feed-screen">
      <Animated.FlatList
        ref={listRef}
        testID="feed-list"
        data={rows}
        extraData={cellState}
        keyExtractor={keyExtractor}
        // A leaving card paints over the cards it flies past (later siblings paint on top by default).
        CellRendererComponentStyle={leavingCellStyle}
        renderItem={renderItem}
        viewabilityConfigCallbackPairs={viewabilityConfigCallbackPairs}
        onScrollToIndexFailed={onScrollToIndexFailed}
        // Anchoring is now a HEIGHT-CHANGE guard, not an insertion guard: the
        // pinned prefix means nothing is ever inserted above the deepest row the
        // user has seen, but rows still CHANGE HEIGHT above the viewport (images
        // decoding, the TranslatableDynamic original→translated title swap
        // re-wrapping), and without an anchor each of those shifts content under
        // the reader. Removing it outright would trade a fixed jump for an
        // intermittent one, which is worse because it is unreproducible.
        //
        // `autoscrollToTopThreshold` is what fixes "the feed opens mid-list", and
        // the cause is NOT what it looks like. It is not the store's prepend —
        // measured on the resident device, the drop was still exactly 561px with
        // the pinned prefix already active and provably suppressing insertion.
        // It is the INITIAL LAYOUT: cell 0 changes height after it first mounts,
        // so the first *visible* row is really row 1; when row 0 then grows to
        // its true height, plain anchoring faithfully holds row 1 in place and
        // the content slides down by exactly one card. Hence the signature:
        // drop == one card height + the header padding, present in the very
        // first frame, identical on every launch. (The measurement blamed the
        // hero image decoding; the hero is a fixed `h-48` box now, so the
        // growth left is text: the title's translation swap and the reason
        // landing. The launch skeleton in use-feed-warmup also removes the
        // empty-to-populated swap that used to happen under this anchor.)
        //
        // This threshold says "if the adjustment happens while within 100px of
        // the top, go to the top instead of holding". The Feed omitted it before
        // because it would yank a reader of the very first card up to a new top —
        // but with the pin, nothing is inserted above the reader any more, so it
        // can now only fire at the top, which is precisely where we want it.
        // The two changes are a pair: this is unsafe without the pin.
        //
        // ONLY once the counts card (the list header) is fully above the
        // viewport (`pastHeader`). VirtualizedList adds 1 to minIndexForVisible
        // for a header, so iOS anchors the first ROW, never the card: with the
        // card on screen every change in its height moved the offset, so it
        // opened UPWARD under the tab header, and its settling at launch read as
        // a scroll down and hid the header. While the card shows no row is
        // above the viewport, so there is nothing to anchor.
        //
        // NEVER while the list has no rows (a new account: title row, empty
        // block, maybe headlines in the header only). With nothing to anchor,
        // iOS's MVCP adjust set the offset, the scroll worklet re-laid the
        // header, the next mount adjusted again: a main-thread loop at 100%
        // CPU with the list never drawn (captured, navx2).
        maintainVisibleContentPosition={
          listData.length > 0 && pastHeader ? { minIndexForVisible: 0, autoscrollToTopThreshold: 100 } : undefined
        }
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={onScroll}
        // Plain JS scroll-end props — they coexist with the reanimated
        // `onScroll` worklet above, which only owns the scroll event itself.
        // Landing buffered dwell marks here keeps the debounce from being the
        // only thing standing between a skip and app termination.
        onMomentumScrollEnd={flushSkips}
        onScrollEndDrag={flushSkips}
        // Initial visibility tick. TranslatableDynamic only resolves its
        // on-screen check when something tells it to re-measure, and on a fresh
        // cell `measureInWindow` can return without ever invoking its callback —
        // so without this the FIRST tick was the user's first scroll, and every
        // title visibly swapped from original to translated (changing its wrap
        // height) at that moment. Content-size changes fire on mount and on
        // every prepend; `notifyScrollTick`'s 150ms trailing throttle coalesces
        // the burst. Plain JS prop — independent of the reanimated `onScroll`.
        onContentSizeChange={active ? notifyScrollTick : undefined}
        refreshControl={
          <RefreshControl
            testID="feed-refresh"
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.accent}
            colors={[colors.accent]}
            // Push the spinner below the absolute collapsing header so it isn't
            // hidden behind it (Android).
            progressViewOffset={headerHeight}
          />
        }
        contentContainerStyle={{
          // `headerHeight` alone puts the first card flush against the header's
          // bottom edge — on a fresh launch the top card reads as if it is part
          // of the header. Interests (+12) and World (+8) carry the same
          // kind of gap; matching Interests keeps the Feed tab's pages
          // identical at the top.
          paddingTop: headerHeight + topGap,
          // Sides set separately, never with paddingHorizontal: the minimap
          // inset must not depend on which of the two Yoga lets win. The
          // minimap's left reserve applies only while the minimap is drawn
          // (setting on AND rows to show); otherwise both sides are equal.
          paddingLeft: minimapOn ? MINIMAP_LIST_INSET : PAGE_SIDE_INSET,
          paddingRight: PAGE_SIDE_INSET,
          // Clear of the Mera button (derived; see tab-bar.ts).
          paddingBottom: listEndClearance,
          flexGrow: 1,
        }}
        ListHeaderComponent={headerNode ?? undefined}
        ListEmptyComponent={renderEmpty() ?? undefined}
        ListFooterComponent={listFooter ?? undefined}
        initialNumToRender={4}
        // 7 → 5 (Area B). Feed cards are tall — roughly one per screen — so 7
        // screens of retained cells is far more than scrolling needs, and every
        // retained cell holds a decoded image. Tuned against the POST-divider
        // geometry deliberately: the sentinel rows changed both the row count and
        // the mix of row heights, so measuring this earlier would have tuned a
        // list that no longer exists.
        //
        // REVERT CONDITION (Area B's, kept verbatim in intent): if blank cells
        // appear during fast scrolling, or the anchored row shifts on ingest, put
        // this back to 7 rather than compensating with the other three props.
        // It is one line precisely so the revert is one line.
        windowSize={5}
        maxToRenderPerBatch={3}
        updateCellsBatchingPeriod={50}
        removeClippedSubviews={false}
      />
      {/* Below the list header while it is on screen, so it never covers the story count. */}
      <NewStoriesPill
        count={refreshing ? 0 : held}
        onPress={onRefresh}
        top={headerHeight + (headerNode && !pastHeader ? listHeaderHeight : 0) + 8}
      />
      {minimapOn ? (
        <FeedMinimap
          rows={minimapRows}
          newSince={newSince}
          first={minimapFirst}
          last={minimapLast}
          top={headerHeight + topGap}
          bottom={windowHeight - listEndClearance}
          onJump={jumpToRow}
        />
      ) : null}
    </Box>
  );
};

export default FeedScreen;
