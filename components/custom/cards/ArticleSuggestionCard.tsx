import ArticleCardBase from '@/components/custom/cards/ArticleCardBase';
import CardActionBar from '@/components/custom/cards/CardActionBar';
import type { CardFeedbackHandlers } from '@/components/custom/feed/use-feedback-sheet';
import ReasonNote, { notePendingMode } from '@/components/custom/cards/ReasonNote';
import StateGlyph from '@/components/custom/state-glyph/StateGlyph';
import { showsBelowGate, showsChipOnly } from '@/components/custom/cards/note-pending-mode';
import { isNotRead } from '@/lib/feed-ordering/pending-visibility';
import { relevanceSpokenLabel } from '@/components/custom/relevance-spoken-label';
import { useArchiveMenuItem } from '@/components/custom/cards/use-archive-menu-item';
import { useArticleMenu } from '@/components/custom/cards/use-article-menu';
import { inlineAccessibilityActions } from '@/components/custom/cards/use-article-actions';
import { visitFromSuggestion } from '@/components/custom/cards/article-actions';
import { feedbackSubjectFromSuggestion } from '@/components/custom/cards/feedback-subject';
import { Box } from '@/components/ui/box';
import { Text } from '@/components/ui/text';
import { ArticleSuggestionStatus } from '@/lib/database/article-suggestion-status';
import {
  saveSuggestion,
  deleteSavedSuggestion,
  isSuggestionSaved,
} from '@/lib/database/services/saved-article-suggestion-service';
import { hapticLight, hapticSuccess } from '@/lib/haptics';
import { useShareArticle } from '@/lib/hooks/useShareArticle';
import type { Verdict } from '@/lib/stores/feed-order-store';
import { ForYouSuggestion } from '@/lib/stores/for-you-store';
import { useHardFilterLabel } from '@/lib/stores/hard-filter-label-store';
import { useIsReasonBeingWritten, useIsRowReading } from '@/lib/stores/selectors';
import { useColors } from '@/lib/theme/tokens';
import { placeOf } from '@/components/custom/article-meta-strings';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useSavedOverride, type SavedList } from '@/lib/saved-state';

interface ArticleCardProps {
  suggestion: ForYouSuggestion;
  /**
   * Called with the row's suggestion when the card is pressed. Takes the
   * suggestion (not a zero-arg thunk) so callers can pass a single STABLE
   * handler for every row — that stable identity is what lets the `React.memo`
   * boundary below skip re-rendering unchanged rows (perf item A2).
   */
  onPress: (suggestion: ForYouSuggestion) => void;
  /** The Feed only: a tap opens the article through a zoom `Link` (iOS 18+:
   *  Apple's zoom from the card), and this runs the open bookkeeping without
   *  navigating. `onPress` still opens from code (a fact check asked here). */
  onOpenedByLink?: (suggestion: ForYouSuggestion) => void;
  timestamp?: string;
  isNew?: boolean;
  // ── Action row (the small borderless CardActionBar) ────────────────────
  // The action row renders ONLY when `onVerdict` is provided. Surfaces that use
  // it (the For You feed + the fact feed) pass the flat trio below; surfaces that
  // don't (Saved) omit them and get a pixel-identical action-less card. Kept as
  // FLAT, memo-safe props so a row re-renders only when its own verdict flips.
  /** The card's currently-stored verdict (null when undecided). */
  verdict?: Verdict | null;
  /** Present on surfaces with an action row (the Saved list passes none). The
   *  sheet records the verdict itself; this is only the discriminator. */
  onVerdict?: (suggestion: ForYouSuggestion, verdict: Verdict) => void;
  /** The Mera glyph on the rationale block was tapped — open the default article
   *  chat. Absent ⇒ no Ask-Mera affordance renders (e.g. the Saved list). */
  onAskMera?: (suggestion: ForYouSuggestion) => void;
  // ── Feedback tree (in the shared ••• sheet) ─────────────────────────────
  /** Stable per-card tree-leaf handlers from `useFeedbackSheet`. Without them
   *  a thumb only records the verdict (no tree to give a reason in). */
  feedbackHandlers?: CardFeedbackHandlers;
  /** Dims the card (~0.55 opacity) — e.g. already-opened Earlier-zone rows. */
  dimmed?: boolean;
  /** Marks the card as already-read. Draws NO indicator of its own — there is
   *  no green tick chip and no eye glyph; both were deliberately removed. It
   *  only suppresses the NEW badge. (`ArticleCardBase`'s doc is the source of
   *  truth.) The Dashboard surfaces use this. */
  read?: boolean;
  /** Pass-through to `ArticleCardBase` — show the age label + NEW badge on the
   *  meta row. Default true; the Feed passes false. See `ArticleMetaRow`'s
   *  `showRecency` doc for why the badge travels with the timestamp. */
  showRecency?: boolean;
  /** Pass-through to `ArticleCardBase` — renders as the floating neumorphic
   *  card (Dashboard's list treatment) instead of the default Card chrome.
   *  Default false. */
  flat?: boolean;
  /** Fired when the user TOGGLES save (either direction). Optional — only the Feed tab
   *  passes it, so every other surface is unaffected. NOT fired by the mount-time
   *  `isSuggestionSaved` restore, which is not a user interaction. */
  onSaveToggled?: (suggestion: ForYouSuggestion, saved: boolean) => void;
  /** Pass-through to `ArticleCardBase` — space kept clear at the meta row for a
   *  host-owned control floating over the card's top-right (Saved list). */
  metaRowRightReserve?: number;
  /** Set only while the cloud reading hold is: the line a pending note shows
   *  instead of the writing state (why, and when Mera writes it), resolved
   *  once by the list. Omitted: a pending note shows the writing state. */
  noteHeldLine?: string;
  /** The Feed only: reserve two lines for the note in every state, because
   *  this card was pending at some point this session and its note can still
   *  land under the reader. A card complete at first render keeps its natural
   *  height. */
  reserveNoteSpace?: boolean;
  /** The not-read line, resolved once by the list (it names the reading
   *  hold while one is set, see not-read-line.ts). Omitted: the plain line. */
  notReadLine?: string;
  /** The Feed only: other copies of the story (`FeedRowDisplay.similar`).
   *  Null/omitted: no row. */
  similarCount?: number | null;
  similarVariant?: 'similar' | 'reports';
  /** A look-only card (onboarding's fact preview): no action row, publisher tap,
   *  VoiceOver actions or zoom; a tap calls `onPress`, never navigates. */
  preview?: boolean;
}

export type { ArticleCardProps };

/** A card's note is clamped to this many lines, and a Feed card that was
 *  pending this session sizes its note box for them up front, so the note
 *  landing under the reader never changes the card's height. */
const FEED_NOTE_LINES = 4;

/**
 * The suggestion (personalized) full-size card. Owns the suggestion-specific
 * chrome moved out of `ArticleSuggestionContainer`'s card path — status gating,
 * the reason box and the fact chips (+ their LRU cache) — and delegates all
 * layout to `ArticleCardBase`. No score is drawn on the card in any build (owner).
 *
 * Memoized: callers pass stable handlers, so an unchanged row does not re-render.
 */
const ArticleSuggestionCardImpl: React.FC<ArticleCardProps> = ({
  suggestion,
  onPress,
  onOpenedByLink,
  timestamp,
  isNew = false,
  verdict = null,
  onVerdict,
  onAskMera,
  feedbackHandlers,
  dimmed = false,
  read = false,
  showRecency = true,
  flat = false,
  onSaveToggled,
  metaRowRightReserve,
  noteHeldLine,
  reserveNoteSpace = false,
  notReadLine,
  similarCount,
  similarVariant,
  preview = false,
}) => {
  const { t } = useTranslation();

  // Card-local saved state, restored across remounts. Only wired when the
  // action row is present (onVerdict provided).
  const savedId = suggestion._id;
  const [savedFromDb, setSavedFromDb] = useState(false);
  // An override wins over the mount-time read: it means the row was saved or
  // deleted somewhere else this session (e.g. the Dashboard's Saved list), which
  // used to leave this bookmark filled against a row that no longer existed.
  const savedOverride = useSavedOverride(savedId);
  const saved = savedOverride ?? savedFromDb;
  useEffect(() => {
    if (!onVerdict) return;
    let cancelled = false;
    isSuggestionSaved(savedId)
      .then((v) => {
        if (!cancelled) setSavedFromDb(v);
      })
      .catch(() => {
        /* non-fatal */
      });
    return () => {
      cancelled = true;
    };
  }, [savedId, onVerdict]);

  const saveToList = useCallback((list: SavedList) => saveSuggestion(suggestion, list), [suggestion]);
  const archiveItem = useArchiveMenuItem({ savedId, saved, save: saveToList });

  const handleToggleSave = () => {
    // The service publishes the new state, which flows back through
    // `useSavedOverride` — so local state is only the pre-override seed and does
    // not need to be nudged here.
    if (saved) {
      hapticLight();
      void deleteSavedSuggestion(savedId);
    } else {
      hapticSuccess();
      void saveSuggestion(suggestion);
    }
    onSaveToggled?.(suggestion, !saved);
  };

  // D3: the shared ••• menu. Its hooks run unconditionally; the button and
  // the sheet render only where the card has an action row at all.
  const menuSubject = useMemo(() => feedbackSubjectFromSuggestion(suggestion, 'for_you'), [suggestion]);
  const menuVisit = useMemo(() => visitFromSuggestion(suggestion), [suggestion]);
  const handleShare = useShareArticle({
    url: suggestion.article_url,
    titleEnglish: suggestion.title_en,
    titleOriginal: suggestion.title_original,
    sourceLanguage: suggestion.language_code,
  });
  const acted = () => feedbackHandlers?.onActed(suggestion);
  const tapShare = () => {
    acted();
    void handleShare();
  };
  // The feedback button opens the SAME ••• sheet as the menu, straight at
  // the feedback root (no Back row). Nothing is recorded until the reader
  // answers: the sheet writes the verdict and reports it (owner).
  const menuRef = React.useRef<{ openFeedback: () => void } | null>(null);
  const tapFeedback = () => {
    hapticLight();
    menuRef.current?.openFeedback();
  };
  // The action row's own buttons, as VoiceOver custom actions on the card: the
  // card root is one accessibility element, which hides the row inside it.
  const inlineActions = onVerdict
    ? inlineAccessibilityActions(t, {
        saved,
        onFeedback: tapFeedback,
        onToggleSave: handleToggleSave,
        onShare: suggestion.article_url ? tapShare : undefined,
      })
    : undefined;
  const menu = useArticleMenu({
    subject: menuSubject,
    visit: menuVisit,
    // A check started from a card is answered on the detail screen, directly
    // under the action row there, so the card opens it after asking.
    onCheckFacts: () => {
      // Required at call time: the fact-check client pulls in Apollo and the
      // database, and this card is the Feed's row component.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { requestArticleFactCheck } = require('@/lib/fact-check/request-article-fact-check') as typeof import('@/lib/fact-check/request-article-fact-check');
      const asked = requestArticleFactCheck({
        articleId: suggestion.articleId,
        title: suggestion.title_en ?? suggestion.title_original ?? '',
        suggestion,
      });
      if (asked) onPress(suggestion);
      return asked;
    },
    inlineActions,
    archiveItem,
    onVerdictRecorded: feedbackHandlers ? () => feedbackHandlers.onVerdictRecorded(suggestion) : undefined,
    onFeedbackChat: feedbackHandlers
      ? (pathIds, answers) => feedbackHandlers.onInvokeMera(suggestion, pathIds, answers)
      : undefined,
    onActed: acted,
  });
  menuRef.current = menu;
  const aboutSourceActions = menu.accessibilityActions.filter((a) => a.name === 'about-source');
  const aboutSourceAction = aboutSourceActions.length > 0 && !preview ? aboutSourceActions : undefined;


  const status = suggestion.status;
  const relevanceReady = !!status && status !== ArticleSuggestionStatus.Unscored;
  const relevance = suggestion.relevance ?? 0;
  const reason = relevanceReady ? suggestion.reason ?? '' : '';

  // P6 — the filtered-but-shown label. A hard "not interested" filter no longer
  // removes a TOP HEADLINE; the story is demoted instead, so it can legitimately
  // appear on a subject the user asked to keep out. Seeing that with no
  // explanation is worse than not having the feature, so the card says so
  // outright, naming the filter that matched. `null` for every ordinary row —
  // the store is empty unless the user has hard filters at all.
  //
  // Gated on `onVerdict` — the same discriminator the action row uses to tell a
  // FEED surface from the Saved list. A saved row keeps the suggestion's `_id`
  // (`saved-article-suggestion-service.saveSuggestion` assigns `r._raw.id =
  // s._id`), so it would otherwise inherit the label; but a story the user
  // deliberately saved is not a surprise that needs explaining.
  const hardFilterLabel = useHardFilterLabel(suggestion._id);
  const hardFilterLabelEl = onVerdict && hardFilterLabel ? (
    <Box
      testID="card-hard-filter-label"
      className="bg-warning-900 rounded-lg px-3 py-2"
    >
      <Text size="xs" className="text-warning-400" numberOfLines={2}>
        {t('notInterested.cardExemptLabel', { filter: hardFilterLabel })}
      </Text>
    </Box>
  ) : null;


  // The note as displayed (it may be translated), for the card's spoken label.
  const [shownReason, setShownReason] = useState<string | null>(null);
  // The note's glyph is hidden from VoiceOver on a card, so the label says it.
  const [reasonFailed, setReasonFailed] = useState(false);
  // One rule with the detail screen (`notePendingMode`): a `reason_pending`
  // row is writing, or under the reading hold says when it will be. Surfaces
  // that pass no `noteHeldLine` (Saved, the fact feed) show writing.
  const pendingMode = notePendingMode(suggestion, noteHeldLine != null);
  // A row with no note (Skip notes): the chip alone, with no space held for a note that never comes.
  // `reason_skipped` (the off-by-default v4 tag gate) shows the same chip and fact chips.
  const chipOnly = showsChipOnly(suggestion) || (status === ArticleSuggestionStatus.ReasonSkipped && !reason);
  // Mera read it and scored it below its bar (Show: Discarded by Mera): the
  // chip and a caption saying so, relevance 0 included. No note is owed.
  const belowGate = showsBelowGate(suggestion);
  const colors = useColors();
  const rowReading = useIsRowReading(suggestion._id);
  const writingNow = useIsReasonBeingWritten(suggestion._id);
  // Said instead of the not-read line while Mera reads this very row.
  const notRead = isNotRead(suggestion);
  const readingWords = notRead && rowReading ? t('onboarding.v2.news.reading') : null;
  const reasonBoxEl = relevanceReady && (reason || pendingMode || chipOnly || belowGate) ? (
    <ReasonNote
      relevance={relevance}
      reason={reason}
      testID="card-reason"
      onNoteDisplayChange={(text, failed) => {
        setShownReason(text);
        setReasonFailed(failed);
      }}
      pendingMode={pendingMode}
      heldLine={noteHeldLine}
      pendingSpokenByHost
      writingNow={writingNow}
      topicIds={suggestion.userTopicIds}
      maxNoteLines={FEED_NOTE_LINES}
      reserveNoteLines={reserveNoteSpace && !chipOnly && !belowGate ? FEED_NOTE_LINES : undefined}
      belowGate={belowGate}
    />
  ) : readingWords ? (
    <View testID="card-not-read" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <StateGlyph kind="sheet" size={16} color={colors.ink3} moving />
      <Text size="sm" className="text-ink-3">{readingWords}</Text>
    </View>
  ) : notRead ? (
    <Text size="sm" className="text-ink-3" testID="card-not-read">
      {notReadLine ?? t('feed.notRead.line')}
    </Text>
  ) : null;
  // What the card root reads after the meta strings: the chip's priority
  // (only where the chip renders), then the filtered-but-shown notice, the
  // AI-note flag and the note, exactly as shown. Never the dev score readout.
  const spokenPriority = reasonBoxEl ? relevanceSpokenLabel(t, relevance) : null;
  const spokenTail = [
    hardFilterLabelEl && hardFilterLabel ? t('notInterested.cardExemptLabel', { filter: hardFilterLabel }) : null,
    notRead ? readingWords ?? notReadLine ?? t('feed.notRead.a11y') : null,
    belowGate ? t('feed.noteState.discarded') : null,
    reason ? t('aiDisclosure.short') : null,
    reason ? shownReason ?? reason : null,
    reason && reasonFailed ? t('feed.translationFailed') : null,
    // The indicator is hidden from screen readers; the root says it instead.
    // No live region: the label simply reads the note once it has landed.
    pendingMode === 'writing' ? t('feed.reasonWritingA11y') : null,
    pendingMode === 'held' ? noteHeldLine : null,
  ];

  // Action row lives in the base's `footer` slot.
  // `horizontalPadding = 0` because the footer wrapper already insets it.
  const actionBar = onVerdict ? (
    <CardActionBar
      // A recorded verdict is filled at once (see CardActionBar's header).
      verdict={verdict}
      saved={saved}
      onFeedback={tapFeedback}
      onAskMera={() => onAskMera?.(suggestion)}
      onToggleSave={handleToggleSave}
      archiveItem={{
        ...archiveItem,
        run: () => {
          acted();
          return archiveItem.run();
        },
      }}
      onShare={suggestion.article_url ? tapShare : undefined}
      onOverflow={menu.open}
      horizontalPadding={0}
    />
  ) : undefined;

  // The detail route reads only the id. Built here, not imported from the open
  // hook: that one reaches the database, and this card is the Feed's row.
  const zoomHref = useMemo(
    () =>
      onOpenedByLink
        ? { pathname: '/logged-in/suggestion-detail' as const, params: { articleSuggestionId: suggestion._id } }
        : undefined,
    [onOpenedByLink, suggestion._id],
  );

  return (
    <>
    <ArticleCardBase
      testID={`card-${suggestion._id}`}
      articleId={suggestion.articleId}
      // Without an action row the card still offers "About {source}": the
      // tappable name is hidden from VoiceOver and TalkBack.
      accessibilityActions={onVerdict ? menu.accessibilityActions : aboutSourceAction}
      onAccessibilityAction={onVerdict || aboutSourceAction ? menu.onAccessibilityAction : undefined}
      imageUrl={suggestion.image_url}
      titleEnglish={suggestion.title_en}
      titleOriginal={suggestion.title_original ?? undefined}
      sourceLanguage={suggestion.language_code ?? undefined}
      pubDate={timestamp ?? suggestion.firstPubDate ?? suggestion.createdAt ?? ''}
      languageCode={suggestion.language_code}
      publicationName={suggestion.publication_name}
      countryCode={suggestion.country_code}
      place={placeOf(suggestion.geoTags)}
      onPublicationPress={suggestion.publication_name && !preview ? menu.openPublication : undefined}
      isNew={isNew}
      recyclingKey={suggestion._id}
      dimmed={dimmed}
      read={read}
      showRecency={showRecency}
      flat={flat}
      onPress={() => (onOpenedByLink ?? onPress)(suggestion)}
      zoomHref={zoomHref}
      similarCount={similarCount}
      similarVariant={similarVariant}
      metaRowRightReserve={metaRowRightReserve}
      footer={actionBar}
      spokenPriority={spokenPriority}
      spokenTail={spokenTail}
    >
      {hardFilterLabelEl}
      {reasonBoxEl}
    </ArticleCardBase>
    {onVerdict ? menu.element : null}
    </>
  );
};

// Memoized (shallow compare) so a row only re-renders when its own props change
// — the feed sync keeps the same `suggestion` ref for untouched rows and
// `onPress` is stable, so shallow compare bails out unchanged rows (perf A2).
export const ArticleSuggestionCard = React.memo(ArticleSuggestionCardImpl);

export default ArticleSuggestionCard;
