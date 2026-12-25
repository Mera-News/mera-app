// One fact's story cards, for the fact page and for setup's preview: the list items, the card each one
// draws, the line while reading is held, New marks and the cards' feedback.
import { ArticleSuggestionCard } from '@/components/custom/cards/ArticleSuggestionCard';
import { noteHeldLineKey, notReadLineKey } from '@/components/custom/cards/not-read-line';
import { limitUnlockTime } from '@/components/custom/cards/reset-time';
import { useReadHeld } from '@/components/custom/cards/use-read-held';
import { useFeedbackSheet, type VerdictStoreAdapter } from '@/components/custom/feed/use-feedback-sheet';
import { readHoldSentenceKey } from '@/components/custom/for-you/card-state';
import { useFactListItems, type FactListItem } from '@/components/custom/for-you/fact-list-rows';
import LeavingCard from '@/components/custom/for-you/LeavingCard';
import { Pressable } from '@/components/ui/pressable';
import { Text } from '@/components/ui/text';
import { formatCount } from '@/lib/algorithms/format-count';
import { isNotRead } from '@/lib/feed-ordering/pending-visibility';
import { isMutedPublication } from '@/lib/feed-ordering/publication-tags';
import { useMarkSuggestionOpened, useOpenSuggestion } from '@/lib/hooks/use-open-suggestion';
import { useMotionAllowed } from '@/lib/motion-gate';
import { isSuggestionOpened, type FactRow, type FactRowGroup } from '@/lib/stores/fact-rows-selector';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import type { Verdict } from '@/lib/stores/feed-order-store';
import { useOpenedStoriesStore } from '@/lib/stores/opened-stories-store';
import { useSectionVisitsStore } from '@/lib/stores/section-visits-store';
import { useForYouSuggestions } from '@/lib/stores/selectors';
import { resetDayWord } from '@/lib/subscription/read-hold';
import { useColors } from '@/lib/theme/tokens';
import { useUserGeoLanguageContext } from '@/lib/user-context/user-geo-language-context';
import { MaterialIcons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

export function useFactStories({
  factId,
  row,
  onPreviewPress,
}: {
  factId: string;
  /** This fact's row of `buildFactRows`, discarded included. */
  row: FactRow | undefined;
  /** Setup's preview: no visit, no card actions, Discarded collapsed; a card tap calls this. */
  onPreviewPress?: () => void;
}) {
  const preview = !!onPreviewPress;
  const { t } = useTranslation();
  const colors = useColors();
  const suggestions = useForYouSuggestions();
  const openedIds = useOpenedStoriesStore((s) => s.ids);
  const handlePress = useOpenSuggestion('sectioned');
  const markOpenedByLink = useMarkSuggestionOpened('sectioned');

  // Last-visit timestamp captured on entry (before we mark this visit) drives the per-card New mark.
  // `null` until hydrated; `0` on a first-ever visit (no marks).
  const [prevVisitMs, setPrevVisitMs] = useState<number | null>(null);
  useEffect(() => {
    // A preview is not a visit: it would hide the New marks of the reader's first real one.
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

  // shortcut: a Not preferred tap reaches useFactRows only at its next activation, so hides are applied
  // here too. A story whose front is hidden goes whole until then.
  const liveCtx = useUserGeoLanguageContext();
  const groups: FactRowGroup[] = useMemo(
    () =>
      (row?.groups ?? [])
        .filter((g) => !isMutedPublication(g.data.publication_name, liveCtx))
        .sort((a, b) => b.pubDateMs - a.pubDateMs || a.data._id.localeCompare(b.data._id)),
    [row, liveCtx],
  );
  const discarded: FactRowGroup[] = useMemo(
    () => (row?.discarded ?? []).filter((g) => !isMutedPublication(g.data.publication_name, liveCtx)),
    [row, liveCtx],
  );

  const [discardedOpen, setDiscardedOpen] = useState(false);
  const rowById = useMemo(() => new Map(suggestions.map((s) => [s._id, s])), [suggestions]);
  const rowOf = useCallback((id: string) => rowById.get(id), [rowById]);
  const motion = useMotionAllowed();
  // The page lists discarded stories among the others, so it always asks for all of them.
  const { items, onGone } = useFactListItems(factId, groups, discarded, !preview || discardedOpen, preview, rowOf, motion);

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

  // Verdicts live here, keyed by articleId (the Feed persists its own). The signal itself still goes
  // through the shared `swipeCallbacks` inside the hook, as on the Feed.
  const [verdicts, setVerdicts] = useState<Record<string, { verdict: Verdict; path: string[]; committed?: boolean }>>({});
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
    setPath: (key, path) => setVerdicts((prev) => (prev[key] ? { ...prev, [key]: { ...prev[key], path } } : prev)),
    getCommitted: (key) => !!verdictsRef.current[key]?.committed,
    setCommitted: (key, committed) =>
      setVerdicts((prev) => (prev[key] ? { ...prev, [key]: { ...prev[key], committed } } : prev)),
  };
  const { onVerdict, onAskMera, feedbackHandlers } = useFeedbackSheet(factAdapter, { onOpenSuggestion: handlePress });

  const renderCard = useCallback(
    (item: FactRowGroup, discardedItem: boolean) => {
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
      return (
        <ArticleSuggestionCard
          suggestion={item.data}
          onPress={handlePress}
          onOpenedByLink={markOpenedByLink}
          verdict={verdicts[item.data.articleId]?.verdict ?? null}
          onVerdict={onVerdict}
          onAskMera={onAskMera}
          feedbackHandlers={feedbackHandlers}
          read={isSuggestionOpened(item.data, openedIds)}
          notReadLine={notReadLine}
          noteHeldLine={noteHeldLine}
          // New only for stories that became visible since the last visit, never on a first one.
          isNew={!discardedItem && prevVisitMs != null && prevVisitMs > 0 && item.addedMs > prevVisitMs}
          flat
        />
      );
    },
    [handlePress, markOpenedByLink, openedIds, prevVisitMs, verdicts, onVerdict, onAskMera, feedbackHandlers, onPreviewPress, notReadLine, noteHeldLine],
  );

  const renderItem = useCallback(
    (item: FactListItem) => {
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
      // One wrapper for every story row, so a row that starts leaving or is discarded keeps its
      // mounted card. Faded on purpose, the owner's design: the contrast floor does not apply.
      const faded = item.kind === 'discarded';
      return (
        <View style={faded ? { opacity: 0.6 } : null}>
          <LeavingCard id={item.key} leaving={item.kind === 'group' && item.leaving} onGone={onGone}>
            {renderCard(item.group, faded)}
          </LeavingCard>
        </View>
      );
    },
    [renderCard, discardedOpen, onGone, t, colors.ink2],
  );

  return { groups, discarded, items, renderItem, holdLine };
}
