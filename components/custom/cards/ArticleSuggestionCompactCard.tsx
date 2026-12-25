import ArticleCompactCardBase from '@/components/custom/cards/ArticleCompactCardBase';
import { visitFromSuggestion } from '@/components/custom/cards/article-actions';
import {
  feedbackSubjectFromSuggestion,
  type FeedbackSurface,
} from '@/components/custom/cards/feedback-subject';
import { useArticleActions } from '@/components/custom/cards/use-article-actions';
import { useArticleMenu } from '@/components/custom/cards/use-article-menu';
import RelevanceChip from '@/components/custom/RelevanceChip';
import { relevanceSpokenLabel } from '@/components/custom/relevance-spoken-label';
import { useTranslation } from 'react-i18next';
import { ArticleSuggestionStatus } from '@/lib/database/article-suggestion-status';
import type { CardFeedbackHandlers } from '@/components/custom/feed/use-feedback-sheet';
import type { Verdict } from '@/lib/stores/feed-order-store';
import { ForYouSuggestion } from '@/lib/stores/for-you-store';
import { placeOf } from '@/components/custom/article-meta-strings';
import React, { useMemo } from 'react';

interface ArticleSuggestionCompactCardProps {
  suggestion: ForYouSuggestion;
  onPress: (suggestion: ForYouSuggestion) => void;
  /** The Feed only: a tap opens the article through a zoom `Link` (iOS 18+:
   *  Apple's zoom from the row), and this runs the open bookkeeping without
   *  navigating. `onPress` still opens from code (a fact check asked here). */
  onOpenedByLink?: (suggestion: ForYouSuggestion) => void;
  surface?: FeedbackSurface;
  /** Dims the row (~0.55 opacity) — e.g. already-opened Earlier-zone rows. */
  dimmed?: boolean;
  /** Marks the row as already-read. Draws NO indicator of its own — there is no
   *  green tick chip and no eye glyph; both were deliberately removed. It only
   *  suppresses the NEW badge in the meta row, since a story you have read is
   *  not new to you. Forwarded verbatim to `ArticleCompactCardBase`, whose doc
   *  is the source of truth. The Dashboard surfaces use this. */
  read?: boolean;
  /** Renders the green "NEW" pill in the meta row (Dashboard section cards). */
  isNew?: boolean;
  /** Other copies of the story (group members minus the one shown). */
  similarCount?: number;
  /** The Feed only. The verdict and Mera handoff go through the same handlers as the
   *  large card, so Not interested from a compact row dims it, marks it read and reaches
   *  Mera. Without them the row falls back to the generic action hook. */
  feedbackHandlers?: CardFeedbackHandlers;
  /** The row's stored verdict: dims the row, like the large card. */
  verdict?: Verdict | null;
  /** `reports`: "N more reports" (the Feed). */
  similarVariant?: 'similar' | 'reports';
  showRecency?: boolean;
}

/**
 * The compact suggestion variant, a personalized row for dense lists (the
 * Dashboard sections). `priorityAccessory` is the compact RelevanceChip (once
 * relevance is ready). Under the body sits the compact action row (D3): like,
 * not for me, save, share, then ••• for everything else; long-press opens the
 * same menu.
 *
 * Tapping the row navigates (`onPress`) to a detail screen; the row itself
 * opens the publisher only from the ••• menu, where the translate route sits
 * beside it.
 */
const ArticleSuggestionCompactCardImpl: React.FC<ArticleSuggestionCompactCardProps> = ({
  suggestion,
  onPress,
  onOpenedByLink,
  surface = 'triage',
  dimmed = false,
  read = false,
  isNew = false,
  similarCount,
  feedbackHandlers,
  verdict = null,
  similarVariant,
  showRecency,
}) => {
  const { t } = useTranslation();
  const status = suggestion.status;
  const relevanceReady = !!status && status !== ArticleSuggestionStatus.Unscored;
  const relevance = suggestion.relevance ?? 0;

  // Compact cards never show reason text — the fixed-size RelevanceChip (once
  // relevance is ready) is the whole signal, and it rides in the middle of the
  // meta row. It sat in the footer until the image grew into that corner.
  const priorityAccessory = relevanceReady ? (
    <RelevanceChip relevance={relevance} />
  ) : undefined;

  const subject = useMemo(() => feedbackSubjectFromSuggestion(suggestion, surface), [suggestion, surface]);
  const share = useMemo(
    () => ({
      url: suggestion.article_url,
      titleEnglish: suggestion.title_en,
      titleOriginal: suggestion.title_original,
      sourceLanguage: suggestion.language_code,
    }),
    [suggestion],
  );
  const visit = useMemo(() => visitFromSuggestion(suggestion), [suggestion]);

  const actions = useArticleActions({ subject, suggestion, share });
  // No inline row on compact rows: its actions lead the menu instead (and so
  // are VoiceOver custom actions too).
  const rowActions = useMemo(
    () => ({
      answered: actions.answered,
      saved: actions.saved,
      onToggleSave: actions.onToggleSave,
      onShare: actions.onShare,
    }),
    [actions.answered, actions.saved, actions.onToggleSave, actions.onShare],
  );
  const menu = useArticleMenu({
    subject,
    visit,
    // Answered on the detail screen, so the row opens it after asking.
    onCheckFacts: () => {
      // Required at call time: the fact-check client pulls in Apollo.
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
    rowActions,
    archiveItem: actions.archiveItem,
    onVerdictRecorded: feedbackHandlers ? () => feedbackHandlers.onVerdictRecorded(suggestion) : actions.onVerdictRecorded,
    onFeedbackChat: feedbackHandlers
      ? (pathIds, answers) => feedbackHandlers.onInvokeMera(suggestion, pathIds, answers)
      : undefined,
    onActed: () => feedbackHandlers?.onActed(suggestion),
  });

  // The detail route reads only the id. Built here, not imported from the open
  // hook: that one reaches the database, and this row is in the card graph.
  const zoomHref = useMemo(
    () =>
      onOpenedByLink
        ? { pathname: '/logged-in/suggestion-detail' as const, params: { articleSuggestionId: suggestion._id } }
        : undefined,
    [onOpenedByLink, suggestion._id],
  );

  return (
    <>
      <ArticleCompactCardBase
        testID={`card-${suggestion._id}`}
        articleId={suggestion.articleId}
        imageUrl={suggestion.image_url}
        titleEnglish={suggestion.title_en}
        titleOriginal={suggestion.title_original ?? undefined}
        sourceLanguage={suggestion.language_code ?? undefined}
        pubDate={suggestion.firstPubDate ?? suggestion.createdAt}
        languageCode={suggestion.language_code}
        countryCode={suggestion.country_code}
        place={placeOf(suggestion.geoTags)}
        publicationName={suggestion.publication_name}
        recyclingKey={suggestion._id}
        dimmed={dimmed || verdict != null}
        read={read}
        isNew={isNew}
        onPress={() => (onOpenedByLink ?? onPress)(suggestion)}
        zoomHref={zoomHref}
        onLongPress={menu.open}
        priorityAccessory={priorityAccessory}
        spokenPriority={relevanceReady ? relevanceSpokenLabel(t, relevance) : null}
        onOverflow={menu.open}
        onPublicationPress={suggestion.publication_name ? menu.openPublication : undefined}
        accessibilityActions={menu.accessibilityActions}
        onAccessibilityAction={menu.onAccessibilityAction}
        similarCount={similarCount}
        similarVariant={similarVariant}
        showRecency={showRecency}
      />
      {menu.element}
    </>
  );
};

export const ArticleSuggestionCompactCard = React.memo(ArticleSuggestionCompactCardImpl);

export default ArticleSuggestionCompactCard;
