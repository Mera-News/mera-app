import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import { ArticleSuggestionCard } from '@/components/custom/cards/ArticleSuggestionCard';
import { useFeedbackSheet, type VerdictStoreAdapter } from '@/components/custom/feed/use-feedback-sheet';
import ForYouEmptyState from '@/components/custom/for-you/ForYouEmptyState';
import NextSectionFooter from '@/components/custom/for-you/NextSectionFooter';
import { openSectionedFeed } from '@/components/custom/feed/feed-view-prefs';
import { clearHeaderBottom, reportHeaderBottom } from '@/components/custom/nav/current-surface';
import { useIsFocusedSafe } from '@/lib/hooks/use-is-focused-safe';
import { useListEndClearance } from '@/lib/navigation/tab-bar';
import { Box } from '@/components/ui/box';
import { HStack } from '@/components/ui/hstack';
import { Pressable } from '@/components/ui/pressable';
import TapPressable from '@/components/custom/cards/TapPressable';
import { openFactPage } from '@/components/custom/facts/open-fact-page';
import { inlineSign } from '@/lib/motion';
import { Text } from '@/components/ui/text';
import LeavingCard from '@/components/custom/for-you/LeavingCard';
import { useFactListItems, type FactListItem } from '@/components/custom/for-you/fact-list-rows';
import { readHoldSentenceKey } from '@/components/custom/for-you/card-state';
import { useReadHeld } from '@/components/custom/cards/use-read-held';
import { limitUnlockTime } from '@/components/custom/cards/reset-time';
import { noteHeldLineKey, notReadLineKey } from '@/components/custom/cards/not-read-line';
import { formatCount } from '@/lib/algorithms/format-count';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import { isNotRead } from '@/lib/feed-ordering/pending-visibility';
import { useMotionAllowed } from '@/lib/motion-gate';
import { resetDayWord } from '@/lib/subscription/read-hold';
import { useMarkSuggestionOpened, useOpenSuggestion } from '@/lib/hooks/use-open-suggestion';
import {
  buildFactRows,
  isHeadlineSectionId,
  isSuggestionOpened,
  type FactRow,
  type FactRowGroup,
} from '@/lib/stores/fact-rows-selector';
import { sectionTitle } from '@/components/custom/for-you/section-title';
import { useSectionSnapshots } from '@/components/custom/for-you/use-section-snapshots';
import { useForYouSuggestions } from '@/lib/stores/selectors';
import { useOpenedStoriesStore } from '@/lib/stores/opened-stories-store';
import { useSectionVisitsStore } from '@/lib/stores/section-visits-store';
import { useUserGeoLanguageContext } from '@/lib/user-context/user-geo-language-context';
import { useColors } from '@/lib/theme/tokens';
import { useReadSnapshot } from '@/components/custom/feed/use-read-snapshot';
import { useSessionGeoLanguageContext, withLiveMutes } from '@/components/custom/feed/use-session-geo-context';
import type { Verdict } from '@/lib/stores/feed-order-store';
import { DEFAULT_HARNESS_CONFIG } from '@/lib/news-harness/core/config';
import { MaterialIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AccessibilityInfo,
  findNodeHandle,
  StyleSheet,
  View,
  type ViewInstance,
} from 'react-native';
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCollapsibleHeader } from '@/lib/hooks/use-collapsible-header';
import { notifyScrollTick } from '@/lib/visibility-tick';

/** Show the scroll-to-top FAB once the list is scrolled past this many px. */
/** How long "Mera is finding stories" may promise before the honest line. */
const FINDING_STORIES_MS = 15_000;
/** The Back button's tap frame: 44pt, pulled back to the 24pt glyph. */
const BACK_FRAME = {
  width: 44,
  height: 44,
  margin: -10,
  alignItems: 'center',
  justifyContent: 'center',
} as const;

interface FactFeedScreenProps {
  /** The SECTION id — a fact id, or a synthetic headline-scope id (see
   *  `isHeadlineSectionId`). Both address a row in `buildFactRows`. */
  factId: string;
  /** Section display title, passed through from the row header (avoids a reload
   *  flash before the snapshots hydrate). For a fact section this is the fact
   *  statement (user data); for a headline section it is already-localized app
   *  copy. */
  statement: string;
  /** Arrived through the previous section's "Next" row: the screen crossfades
   *  in and moves screen-reader focus to the new title. */
  arrivedFromNext?: boolean;
  /** Preview mode (onboarding): the same list with no header, Next footer, visit
   *  tracking or card actions; a card tap calls this and never navigates. */
  onPreviewPress?: () => void;
  /** Preview: what the list shows while it has no story (the host's own waiting state). */
  previewEmpty?: React.ReactElement | null;
  /** Preview: the list's footer. */
  previewFooter?: React.ReactElement | null;
  /** Preview: how many stories the list shows, so the host can tell its waiting state from a list. */
  onPreviewCount?: (count: number) => void;
  /** Preview: the list's bottom padding (the host's own floating controls). */
  bottomClearance?: number;
}

/**
 * The full feed for a single fact (Round-3 C2). Reached by tapping a fact row's
 * header. Plain vertical list of full article cards, pubDate desc; each collapsed
 * story shows the newest member (so the card's timestamp is the newest member's
 * pubDate).
 */
const FactFeedScreen: React.FC<FactFeedScreenProps> = ({
  factId,
  statement,
  arrivedFromNext = false,
  onPreviewPress,
  previewEmpty,
  previewFooter,
  onPreviewCount,
  bottomClearance,
}) => {
  const preview = !!onPreviewPress;
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const { scrollHandler } = useCollapsibleHeader();
  const suggestions = useForYouSuggestions();
  const openedIds = useOpenedStoriesStore((s) => s.ids);
  const handlePress = useOpenSuggestion('sectioned');
  const markOpenedByLink = useMarkSuggestionOpened('sectioned');
  const isHeadline = isHeadlineSectionId(factId);

  // Last-visit timestamp captured on entry (before we mark this visit) — drives
  // the per-card NEW badge. `null` until hydrated; `0` on a first-ever visit
  // (⇒ no badges, avoiding first-run badge spam).
  const [prevVisitMs, setPrevVisitMs] = useState<number | null>(null);

  useEffect(() => {
    void useOpenedStoriesStore.getState().hydrate();
  }, []);

  // Kept fresh (facts/locations changes and focus), not loaded once on mount:
  // a fact added while this screen was open, or a "Next" hop into a section
  // for a fact created since, used to read a stale snapshot.
  const snapshots = useSectionSnapshots('FactFeedScreen');

  // Visit tracking: read the prior visit time, then mark this section visited
  // (both on entry and again on unmount, so a long dwell still advances the
  // clock). Keyed by factId so navigating between fact feeds re-runs it.
  useEffect(() => {
    // A preview is not a visit: it would hide the NEW badges of the reader's first real one.
    if (preview) return undefined;
    let cancelled = false;
    void useSectionVisitsStore.getState().hydrate().then(() => {
      if (cancelled) return;
      setPrevVisitMs(useSectionVisitsStore.getState().visits[factId] ?? 0);
      useSectionVisitsStore.getState().markVisited(factId);
    });
    return () => {
      cancelled = true;
      useSectionVisitsStore.getState().markVisited(factId);
    };
  }, [factId, preview]);

  // The user's geo/language context (home/other countries + app language) —
  // makes representative election tier-aware. Null while loading/on failure,
  // which `buildFactRows` treats as the legacy geo/language-blind pick.
  //
  // Held for the visit (see feed/use-session-geo-context): a publication
  // preference written from a card's ••• sheet re-loads the live context, and a
  // live one regrouped and re-sorted the cards under the reader. Hides stay live.
  const liveCtx = useUserGeoLanguageContext();
  const heldCtx = useSessionGeoLanguageContext(liveCtx, factId);
  const userGeoLanguageCtx = useMemo(() => withLiveMutes(heldCtx, liveCtx), [heldCtx, liveCtx]);

  // Hoisted so the "next fact" footer below can reuse it instead of calling
  // `buildFactRows` a second time — this was previously computed inline and
  // thrown away, keeping only this section's own `groups`.
  const readSnapshot = useReadSnapshot(suggestions, openedIds);
  const allRows: FactRow[] = useMemo(() => {
    if (!snapshots) return [];
    // Every fetched story shows at once, newest first: an unread one says so, a scored one has its
    // chip (and "Writing a note" until the note lands); one Mera discarded is listed apart.
    return buildFactRows(suggestions, snapshots, openedIds, Date.now(), DEFAULT_HARNESS_CONFIG, userGeoLanguageCtx, null, readSnapshot, {
      includeReasonPending: true,
      includeUnscored: true,
      withDiscarded: true,
    }).rows;
  }, [snapshots, suggestions, openedIds, userGeoLanguageCtx, readSnapshot]);

  const groups: FactRowGroup[] = useMemo(() => {
    const found = allRows.find((r) => r.factId === factId)?.groups ?? [];
    // Order this screen by article publication freshness — newest PUBLISHED on
    // top (`pubDateMs`), not suggestion-creation time (the shared `cardCompare`
    // Interests uses). Copy before sorting so the selector's array is left
    // untouched. Tiebreak on `_id` for a stable order.
    return [...found].sort(
      (a, b) =>
        b.pubDateMs - a.pubDateMs ||
        (a.data._id < b.data._id ? -1 : a.data._id > b.data._id ? 1 : 0),
    );
  }, [allRows, factId]);

  const discarded: FactRowGroup[] = useMemo(() => allRows.find((r) => r.factId === factId)?.discarded ?? [], [allRows, factId]);
  const [discardedOpen, setDiscardedOpen] = useState(false);
  const rowById = useMemo(() => new Map(suggestions.map((s) => [s._id, s])), [suggestions]);
  const rowOf = useCallback((id: string) => rowById.get(id), [rowById]);
  const motion = useMotionAllowed();
  const { items, onGone } = useFactListItems(factId, groups, discarded, discardedOpen, preview, rowOf, motion);
  const hasMainRows = items.some((it) => it.kind === 'group');

  // The reading hold, read once for the whole list (the cards take it as lines).
  const readHeld = useReadHeld();
  const appLanguage = useAppLanguage();
  // Articles, as the copy says: each unread story's front and its unread copies.
  const unreadCount = useMemo(
    () => groups.filter((g) => isNotRead(g.data)).reduce((n, g) => n + 1 + g.members.filter(isNotRead).length, 0),
    [groups],
  );
  const unlockTime = limitUnlockTime(readHeld.resetAt);
  const notReadLine = readHeld.held ? t(notReadLineKey({ held: true, resetAt: readHeld.resetAt }), { time: unlockTime }) : undefined;
  const noteHeldLine = readHeld.held ? t(noteHeldLineKey({ resetAt: readHeld.resetAt }), { time: unlockTime }) : undefined;
  const holdLine =
    readHeld.held && unreadCount > 0
      ? t(readHoldSentenceKey(resetDayWord(readHeld.resetAt ?? Date.now()), unreadCount), {
          count: unreadCount,
          formatted: formatCount(unreadCount, appLanguage),
          time: unlockTime,
        })
      : null;

  useEffect(() => {
    onPreviewCount?.(groups.length);
  }, [onPreviewCount, groups.length]);

  // The NEXT fact, in Interests order, skipping sections with no stories
  // (Interests does not draw them, owner decision), so tapping the footer
  // below always lands on a section the user could also have reached by
  // scrolling Interests. None left: the footer offers the way back.
  const nextFact = useMemo(() => {
    const idx = allRows.findIndex((r) => r.factId === factId);
    if (idx === -1) return null;
    // Scored stories only: Interests does not draw a section of unread ones.
    return allRows.slice(idx + 1).find((r) => r.groups.some((g) => !isNotRead(g.data))) ?? null;
  }, [allRows, factId]);

  const nextFactTitle = nextFact ? sectionTitle(t, nextFact) : null;
  // This section's own row: its empty reason when it is an interest with no
  // stories yet. "Next" never lands on one, but a fact opened directly (from
  // Profile, a deep link) can be empty and says so.
  const thisRow = useMemo(() => allRows.find((r) => r.factId === factId) ?? null, [allRows, factId]);
  const isLastSection = thisRow !== null && nextFact === null;

  // `router.replace`, not `push`: hopping from fact to fact via this footer
  // must not build a back-stack five deep. The visit-tracking effect (above)
  // is keyed on `factId`, so a replace re-runs it for free: no special case
  // for "arrived via the footer" vs. "arrived from Interests".
  const goToNextFact = useCallback(() => {
    if (!nextFact || !nextFactTitle) return;
    router.replace({
      pathname: '/logged-in/app_container/feed/interest',
      params: { factId: nextFact.factId, statement: nextFactTitle, via: 'next' },
    });
  }, [nextFact, nextFactTitle]);

  // Back to the Interests page: pops the Feed stack (this screen) and selects
  // the page, however the reader got here.
  const backToInterests = useCallback(() => openSectionedFeed(), []);

  // Screen-reader focus moves to the new section's title after a "Next" hop,
  // so VoiceOver does not stay on a footer that no longer exists.
  const titleRef = useRef<ViewInstance>(null);
  useEffect(() => {
    if (!arrivedFromNext) return;
    const handle = findNodeHandle(titleRef.current);
    if (handle) AccessibilityInfo.setAccessibilityFocus(handle);
  }, [arrivedFromNext, factId]);

  // The crossfade on a "Next" hop. Reduce Motion gets a plain cut.
  const reduceMotion = useReducedMotion();
  const entering = arrivedFromNext && !reduceMotion ? FadeIn.duration(120) : undefined;

  // The header's bottom, for the Mera button's top corners (mounted outside
  // this screen). Reported while focused, cleared on blur.
  const [headerBottom, setHeaderBottom] = useState(0);
  const headerOwner = `interest:${factId}`;
  const screenFocused = useIsFocusedSafe();
  useEffect(() => {
    if (screenFocused && headerBottom > 0) reportHeaderBottom(headerOwner, headerBottom);
  }, [screenFocused, headerBottom, headerOwner]);
  useEffect(() => {
    if (!screenFocused) return undefined;
    return () => clearHeaderBottom(headerOwner);
  }, [screenFocused, headerOwner]);

  // No scroll-to-top button: the Mera button sits exactly there, and
  // re-tapping the Feed tab pops back to the pages.
  const listEndClearance = useListEndClearance();

  // "A few seconds" must not promise forever: an interest still waiting for
  // its first stories says so for 15s, then the honest empty line.
  const [findingExpired, setFindingExpired] = useState(false);
  useEffect(() => {
    setFindingExpired(false);
    const timer = setTimeout(() => setFindingExpired(true), FINDING_STORIES_MS);
    return () => clearTimeout(timer);
  }, [factId]);

  // ── Feedback sheet ──
  // Unlike the For You feed (which persists its order + verdicts), this screen
  // keeps verdicts in a component-local store keyed by articleId. The signal
  // persistence (article_feedback rows / Mera handoff) still goes through the
  // shared `swipeCallbacks` inside the hook, identical to the feed.
  const [verdicts, setVerdicts] = useState<
    Record<string, { verdict: Verdict; path: string[]; committed?: boolean }>
  >({});
  const verdictsRef = useRef(verdicts);
  verdictsRef.current = verdicts;

  const factAdapter: VerdictStoreAdapter = {
    keyFor: (s) => s.articleId,
    getVerdict: (key) => verdictsRef.current[key]?.verdict ?? null,
    setVerdict: (key, v) =>
      setVerdicts((prev) => {
        if (v == null) {
          if (!prev[key]) return prev;
          const next = { ...prev };
          delete next[key];
          return next;
        }
        return { ...prev, [key]: { verdict: v, path: prev[key]?.path ?? [] } };
      }),
    getPath: (key) => verdictsRef.current[key]?.path,
    setPath: (key, path) =>
      setVerdicts((prev) => (prev[key] ? { ...prev, [key]: { ...prev[key], path } } : prev)),
    getCommitted: (key) => !!verdictsRef.current[key]?.committed,
    setCommitted: (key, committed) =>
      setVerdicts((prev) =>
        prev[key] ? { ...prev, [key]: { ...prev[key], committed } } : prev,
      ),
  };
  const { onVerdict, onAskMera, feedbackHandlers } = useFeedbackSheet(factAdapter, {
    onOpenSuggestion: handlePress,
  });

  const renderCard = useCallback(
    (item: FactRowGroup, discardedItem = false) => {
      if (onPreviewPress) {
        return (
          <ArticleSuggestionCard
            suggestion={item.data}
            onPress={onPreviewPress}
            read={isSuggestionOpened(item.data, openedIds)}
            notReadLine={notReadLine}
            noteHeldLine={noteHeldLine}
            flat
            preview
          />
        );
      }
      const rec = verdicts[item.data.articleId];
      const verdict = rec?.verdict ?? null;
      return (
        <ArticleSuggestionCard
          suggestion={item.data}
          onPress={handlePress}
          onOpenedByLink={markOpenedByLink}
          verdict={verdict}
          onVerdict={onVerdict}
          onAskMera={onAskMera}
          feedbackHandlers={feedbackHandlers}
          read={isSuggestionOpened(item.data, openedIds)}
          notReadLine={notReadLine}
          noteHeldLine={noteHeldLine}
          // NEW pill only for stories that became visible since the last visit —
          // and never on a first-ever visit (prevVisitMs 0).
          isNew={!discardedItem && prevVisitMs != null && prevVisitMs > 0 && item.addedMs > prevVisitMs}
          flat
        />
      );
    },
    [handlePress, markOpenedByLink, openedIds, prevVisitMs, verdicts, onVerdict, onAskMera, feedbackHandlers, onPreviewPress, notReadLine, noteHeldLine],
  );

  const renderItem = useCallback(
    ({ item }: { item: FactListItem }) => {
      if (item.kind === 'discarded-header') {
        const label = `${t('feed.show.discarded')} · ${item.count}`;
        return (
          <Pressable
            testID="fact-feed-discarded-toggle"
            onPress={() => setDiscardedOpen((o) => !o)}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ expanded: discardedOpen }}
            className="w-full flex-row items-center justify-between py-3"
          >
            <Text size="sm" className="text-ink-2">{label}</Text>
            <MaterialIcons
              name={discardedOpen ? 'expand-less' : 'expand-more'}
              size={22}
              color={colors.ink2}
              accessible={false}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            />
          </Pressable>
        );
      }
      // Faded on purpose, the owner's design: the contrast floor does not apply to discarded cards.
      if (item.kind === 'discarded') return <View style={{ opacity: 0.6 }}>{renderCard(item.group, true)}</View>;
      // One wrapper for every story row, so a row that starts leaving keeps its mounted card.
      return (
        <LeavingCard id={item.key} leaving={item.leaving} onGone={onGone}>
          {renderCard(item.group)}
        </LeavingCard>
      );
    },
    [renderCard, discardedOpen, onGone, t, colors.ink2],
  );

  // "Jump from one fact feed list to the next" (r14 #6), in the NEXT section's
  // gradient (N13). Renders on an empty section too: that is exactly when
  // hopping onward is most useful. With no section with stories left, it
  // offers the way back.
  const listFooter = preview ? previewFooter : nextFact && nextFactTitle ? (
      <NextSectionFooter
        kind="next"
        factId={nextFact.factId}
        title={nextFactTitle}
        count={nextFact.groups.filter((g) => !isNotRead(g.data)).length}
        translateTitle={!isHeadlineSectionId(nextFact.factId)}
        onPress={goToNextFact}
      />
    ) : isLastSection ? (
      <NextSectionFooter kind="back" onPress={backToInterests} />
    ) : null;

  // An interest with no stories yet (reached directly: Interests and "Next"
  // skip it) says which of the two it is; any other empty list is simply
  // caught up.
  // Nothing until this section's snapshot has loaded: during a "Next" hop the
  // new screen mounts with no snapshot, and "all caught up" flashed for a
  // fifth of a second before the section's real content or empty state.
  const listEmpty = preview ? previewEmpty : snapshots === null ? null : thisRow?.emptyReason ? (
    <ForYouEmptyState
      icon={thisRow.emptyReason === 'awaiting-first-run' ? 'hourglass-empty' : 'search'}
      body={
        thisRow.emptyReason === 'awaiting-first-run'
          ? findingExpired
            ? t('forYou.emptySection.awaiting')
            : t('interests.findingStories')
          : t('forYou.emptySection.none')
      }
      testID="fact-feed-empty-section"
    />
  ) : (
    <ForYouEmptyState icon="check-circle-outline" body={t('feed.allCaughtUp')} testID="fact-feed-empty" />
  );

  return (
    // No fill of its own: the stack paints the page colour.
    <Box className="flex-1">
      {/* The page crossfades in after a "Next" hop. */}
      <Animated.View style={{ flex: 1 }} entering={entering}>

      {/* In normal flow with nothing scrolling under it, so no fill: the
          HStack below owns the divider. */}
      {preview ? null : (
      <Box
        testID="fact-feed-header"
        // In normal flow at the top of the screen: its height IS its bottom.
        onLayout={(e) => setHeaderBottom(e.nativeEvent.layout.y + e.nativeEvent.layout.height)}
      >
        <HStack
          className="items-center px-4 pb-3 border-b border-line"
          style={{ paddingTop: insets.top + 12 }}
          space="sm"
        >
          {/* A real 44pt frame pulled back to the 24pt glyph by a -10 margin
              (hitSlop measured 24x24 on device; numeric, since NativeWind rem
              is 14 and w-11 is 38.5pt). The arrow sits OUTSIDE the button: a
              glyph inside one still surfaced as its own StaticText (captured). */}
          <View testID="fact-feed-back-frame" style={BACK_FRAME}>
            <MaterialIcons
              name="arrow-back"
              size={24}
              color={colors.ink}
              accessible={false}
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            />
            <Pressable
              testID="fact-feed-back"
              onPress={() => router.back()}
              accessibilityRole="button"
              accessibilityLabel={t('interests.backToInterests')}
              style={StyleSheet.absoluteFill}
            />
          </View>
          {isHeadline ? (
            <View
              ref={titleRef}
              className="flex-1 min-w-0"
              accessible
              accessibilityRole="header"
              testID="fact-feed-title"
            >
              {/* A headline section is not "News about:" anything, and its title
                  is app copy already in the reader's language — running it through
                  TranslatableDynamic would machine-translate a localized string. */}
              <Text size="lg" bold numberOfLines={1} className="text-ink">
                {statement}
              </Text>
            </View>
          ) : (
            // The fact's header opens its fact page (a headline section has no fact).
            <TapPressable
              // Pressable's ref type rejects ViewInstance; its host is the same View.
              ref={titleRef as never}
              className="flex-1 min-w-0"
              onPress={() => openFactPage({ id: factId, statement })}
              accessibilityRole="button"
              accessibilityLabel={`${t('forYou.sectionPrefix')} ${statement}`}
              testID="fact-feed-open-fact"
            >
              <View testID="fact-feed-title" style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text size="xs" className="text-ink-2">{t('forYou.sectionPrefix')}</Text>
                  <TranslatableDynamic
                    text={statement}
                    as="heading"
                    size="xl"
                    bold
                    // Two lines, then an ellipsis: a long fact title keeps its
                    // meaning without pushing the list down the screen.
                    numberOfLines={2}
                    className="text-ink"
                  />
                </View>
                {/* Decorative, under the labelled Pressable. */}
                <MaterialIcons
                  name="chevron-right"
                  size={18}
                  color={colors.ink3}
                  style={{ transform: [{ scaleX: inlineSign() }] }}
                  accessible={false}
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                />
              </View>
            </TapPressable>
          )}
        </HStack>
      </Box>
      )}
      <View style={{ flex: 1 }}>
      <Animated.FlatList
        data={items}
        keyExtractor={(it) => it.key}
        ListHeaderComponent={
          holdLine || (!hasMainRows && items.length > 0 && listEmpty) ? (
            <>
              {holdLine ? (
                <Text size="sm" className="text-ink-2 pb-3" testID="fact-feed-hold-line">
                  {holdLine}
                </Text>
              ) : null}
              {/* Every story discarded: the empty line still shows, above the Discarded section. */}
              {!hasMainRows && items.length > 0 ? listEmpty : null}
            </>
          ) : undefined
        }
        renderItem={renderItem}
        // Clear of the Mera button (derived; see tab-bar.ts).
        // A preview's empty state fills the list's place (flexGrow).
        contentContainerStyle={{
          paddingHorizontal: 12,
          paddingTop: 16,
          paddingBottom: bottomClearance ?? listEndClearance,
          ...(preview ? { flexGrow: 1 } : null),
        }}
        showsVerticalScrollIndicator={false}
        // Rows below the first screen ask for their translation only when a
        // tick finds them on screen (lib/visibility-tick).
        onScroll={scrollHandler}
        onContentSizeChange={notifyScrollTick}
        scrollEventThrottle={16}
        ListEmptyComponent={listEmpty ?? undefined}
        ListFooterComponent={listFooter ?? undefined}
      />
      </View>

      </Animated.View>
    </Box>
  );
};

export default FactFeedScreen;
