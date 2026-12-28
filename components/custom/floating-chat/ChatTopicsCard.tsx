// ChatTopicsCard — topics for facts accepted IN CHAT, shown as removable chips.
//
// Distinct from TopicPlanCard on purpose, and the difference is the flow, not
// the styling. Topic generation ALREADY mints the `topics` rows before either
// card can render, so TopicPlanCard's "Save" was never the thing that saved
// them: it stamped a review marker and, until it was tapped, BLOCKED the chat
// input. This card drops both. The topics are saved when they appear, the chips
// are how you remove one, and the composer is never gated on it.
//
// That gate removal is load-bearing, not a simplification: the composer must
// never be blocked on an item the user cannot act on, and this card spends most
// of its life in a state ("finding topics", or a failed generation) where there
// is nothing to act on at all.
//
// Removal is a REAL DELETE with a short undo, not a retire. The chip X stages
// the delete through topic-decline-service, which owns the window, the commit
// and the decline row; this card owns only what is on screen. Two consequences
// that are easy to get wrong:
//
//   - the row leaves `observeByFact` IMMEDIATELY on stage, so a card rendering
//     straight off the observable would lose the chip the instant it is tapped
//     and take the Undo with it. The chip is held in `pendingDelete` and
//     re-inserted AT ITS OWN INDEX, so nothing reflows under the reader.
//   - this card never owns the commit timer and never hardcodes the window.
//     `UNDO_WINDOW_MS` is imported; the local timer only decides how long the
//     Undo affordance is offered, and if it never fires the service still
//     commits on its own clock, on app start and on foreground.
//
// ONBOARDING MODE (`onboarding`): the fact page's topics. Always open, no header (the page's question is the
// header), none of the chat's own lines (failed, saved hint, the empty lines), and no "see what to save" button,
// which would leave the onboarding route. Retry sits in the body, Find more hides on error, and the last chip
// cannot be deleted: a fact with no topic brings no news.

import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import { Text } from '@/components/ui/text';
import StatusIndicator from '@/components/custom/chat/StatusIndicator';
import StateGlyph from '@/components/custom/state-glyph/StateGlyph';
import { retryTopicGeneration } from '@/lib/chat-tools/tool-handlers';
import { removeFactFromTap } from '@/lib/chat-session/fact-removal';
import { TOPICS_ASK_REMOVAL } from '@/lib/database/services/topic-generation-status-service';
import { observeFact, observeTopicsStatus } from '@/lib/database/services/fact-service';
import {
  deleteTopicWithDecline,
  undoPendingDelete,
  UNDO_WINDOW_MS,
} from '@/lib/database/services/topic-decline-service';
import { generateMoreAndWait, holdFactOnScreen, promisesRemoval } from '@/lib/database/services/topic-planning-service';
import { observeByFact } from '@/lib/database/services/topic-service';
import type { Fact } from '@/lib/mera-protocol-toolkit/types';
import type TopicModel from '@/lib/database/models/Topic';
import { hapticLight } from '@/lib/haptics';
import { MaterialIcons } from '@expo/vector-icons';
import { GlyphSafeButton } from './glyph-safe';
import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import { themedStyles, useColors } from '@/lib/theme/tokens';
import { chatCardStyles } from './card-style';
import { appearIn } from '@/components/ui/appear/presets';


/**
 * How long a still-PENDING generation runs before the card offers a way out.
 *
 * This is NOT the old 60s timeout, which decided the card's state: it flipped a
 * running generation to a terminal-looking one, which is exactly why "no rows
 * yet" and "no rows ever" were indistinguishable. This decides nothing. The
 * status stays `pending`, the glyph keeps moving, and the only change is
 * that a Try again appears beside it. Do not fold it back into a state machine.
 */
export const OFFER_RETRY_AFTER_MS = 75_000;


interface Chip {
  id: string;
  text: string;
  factId: string;
}

export interface ChatTopicsCardProps {
  factId: string;
  factStatement: string;
  /** The guideline the chat turn chose; absent, the job derives one. */
  topicSkillId?: string;
  onboarding?: boolean;
  /** Caps how far the OS text size grows the chips and Find more (setup's topics page). */
  maxFontSizeMultiplier?: number;
  /** True while Find more runs, false when it ends or the card goes. */
  onFindingMoreChange?: (busy: boolean) => void;
}

const ChatTopicsCard: React.FC<ChatTopicsCardProps> = ({
  factId,
  factStatement,
  topicSkillId,
  onboarding = false,
  maxFontSizeMultiplier,
  onFindingMoreChange,
}) => {
  // Spread, never passed as undefined: that would take `Text`'s own cap off.
  const cap = maxFontSizeMultiplier ? { maxFontSizeMultiplier } : null;
  const styles = useStyles();
  const colors = useColors();
  const { t } = useTranslation();
  const [factLineFailed, setFactLineFailed] = useState(false);

  const [rows, setRows] = useState<Chip[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  /** Chips staged for deletion, still shown so the Undo is reachable. The
   *  index is remembered so the chip stays in its own footprint. */
  const [pendingDelete, setPendingDelete] = useState<
    { chip: Chip; index: number }[]
  >([]);
  const undoTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const [status, setStatus] = useState<'pending' | 'done' | 'error' | 'gone'>('pending');
  const [offerRetry, setOfferRetry] = useState(false);
  const [expanded, setExpanded] = useState(onboarding);
  /** Saw this fact generating while mounted, so its finish is live news. A
   *  card mounted already done (history, a reopened chat) stays collapsed. */
  const sawPendingRef = useRef(false);
  /** The user opened or closed it themselves; never override that. */
  const userToggledRef = useRef(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const removingRef = useRef(false);
  const [isFindingMore, setIsFindingMore] = useState(false);
  const [moreResult, setMoreResult] = useState<string | null>(null);
  const [fact, setFact] = useState<Fact | null>(null);
  /** The topics the first read found. Only a chip that arrives AFTER it pops
   *  in, so a reopened chat or a recycled list row never replays the fade. */
  const baselineIds = useRef<ReadonlySet<string> | null>(null);
  // Onboarding keys the card by fact, so an answer can land after a replaced fact's card is gone.
  const mountedRef = useRef(true);
  useEffect(() => () => void (mountedRef.current = false), []);
  // The chat still announces a result after its panel closed, as it always did.
  const announce = (line: string) => {
    if (mountedRef.current || !onboarding) AccessibilityInfo.announceForAccessibility(line);
  };
  const findingMoreChange = useRef(onFindingMoreChange);
  findingMoreChange.current = onFindingMoreChange;

  // One live subscription per fact; rows are merged into a single list keyed by
  // fact so the round-robin below can see each fact's own order.
  useEffect(() => {
    // ACTIVE only. A staged delete leaves the observable at once and is
    // re-inserted from `pendingDelete` below; `retired` is no longer a state
    // this card can produce.
    const sub = observeByFact(factId).subscribe((models: TopicModel[]) => {
      const next = models
        .filter((m) => m.status === 'active')
        .map((m) => ({ id: m.id, text: m.text, factId }));
      baselineIds.current ??= new Set(next.map((c) => c.id));
      setRows(next);
    });
    return () => sub.unsubscribe();
  }, [factId]);

  // The empty line depends on whether Mera may one day remove this fact.
  useEffect(() => {
    const sub = observeFact(factId).subscribe(setFact);
    return () => sub.unsubscribe();
  }, [factId]);

  // A fact being viewed is never auto-deleted under the reader.
  useEffect(() => holdFactOnScreen(factId), [factId]);

  // Only the DISPLAY timers. Dropping them on unmount cannot lose a delete:
  // the service holds the staged row on disk and commits it regardless.
  useEffect(() => {
    const timers = undoTimers.current;
    return () => {
      timers.forEach((timer) => clearTimeout(timer));
      timers.clear();
    };
  }, []);

  // Generation status, OBSERVED. This replaces a one-shot getFacts() keyed on
  // a mutation nonce — a poll, not an observation: a generation that finished
  // without bumping the counter never reached the card.
  useEffect(() => {
    const sub = observeTopicsStatus(factId).subscribe((next) => {
      setStatus(next);
      // OPENS ITSELF when the topics it was waiting for arrive. The topics are
      // the outcome of the whole turn, and a collapsed card hid them behind a
      // tap nobody knew to make (audit F13).
      if (next === 'pending') sawPendingRef.current = true;
      else if (next === 'done' && sawPendingRef.current && !userToggledRef.current) {
        setExpanded(true);
      }
    });
    return () => sub.unsubscribe();
  }, [factId]);

  useEffect(() => {
    if (!isFindingMore) return undefined;
    findingMoreChange.current?.(true);
    return () => findingMoreChange.current?.(false);
  }, [isFindingMore]);

  // An escape hatch, not a state change: see OFFER_RETRY_AFTER_MS.
  useEffect(() => {
    if (status !== 'pending') {
      setOfferRetry(false);
      return;
    }
    const timer = setTimeout(() => setOfferRetry(true), OFFER_RETRY_AFTER_MS);
    return () => clearTimeout(timer);
  }, [status, isRetrying]);

  /** Live chips plus the staged-for-deletion ones, each back at its own index
   *  so removing a chip does not reflow the ones around it. */
  const visible = useMemo(() => {
    if (pendingDelete.length === 0) return rows;
    const out = [...rows];
    // Ascending, so each insertion lands before the next index is used.
    for (const { chip, index } of [...pendingDelete].sort((a, b) => a.index - b.index)) {
      if (out.some((c) => c.id === chip.id)) continue;
      out.splice(Math.min(index, out.length), 0, chip);
    }
    return out;
  }, [rows, pendingDelete]);

  // `handleRemove` needs the index a chip occupied at the moment it was
  // tapped, and reading it from a ref keeps that handler out of the memo's
  // dependency list.
  const visibleRef = useRef<Chip[]>([]);
  visibleRef.current = visible;

  const isPendingDelete = useCallback(
    (id: string) => pendingDelete.some((p) => p.chip.id === id),
    [pendingDelete],
  );

  /** Stop offering Undo for one chip. Display only — the service commits on
   *  its own clock whether or not this ever runs. */
  const dropPending = useCallback((topicId: string) => {
    const timer = undoTimers.current.get(topicId);
    if (timer) clearTimeout(timer);
    undoTimers.current.delete(topicId);
    setPendingDelete((prev) => prev.filter((p) => p.chip.id !== topicId));
  }, []);

  const handleRemove = async (chip: Chip) => {
    if (busyId) return;
    setBusyId(chip.id);
    void hapticLight();
    try {
      // A screen-reader user needs longer than 5s to hear the change, find the
      // Undo and act on it. The service clamps whatever it is given, and the
      // SAME value drives the display timer below so the affordance never
      // outlives the window the service is actually honouring.
      const screenReader = await AccessibilityInfo.isScreenReaderEnabled().catch(() => false);
      const undoWindowMs = screenReader ? 15_000 : UNDO_WINDOW_MS;

      const index = Math.max(
        0,
        visibleRef.current.findIndex((c) => c.id === chip.id),
      );
      await deleteTopicWithDecline(chip.id, { undoWindowMs });
      setPendingDelete((prev) => [...prev, { chip, index }]);
      announce(`${t('chatTopics.removed')}. ${t('topicPlan.undo')}`);

      const timer = setTimeout(() => dropPending(chip.id), undoWindowMs);
      undoTimers.current.set(chip.id, timer);
    } finally {
      setBusyId(null);
    }
  };

  const handleUndoRemove = async (chip: Chip) => {
    if (busyId) return;
    setBusyId(chip.id);
    void hapticLight();
    try {
      // The boolean is informational: false means the window had already
      // closed. Either way the chip stops showing its undo state and
      // `observeByFact` is the authority on whether the row came back — so a
      // lost race can never resurrect a chip whose row is really gone.
      await undoPendingDelete(chip.id);
    } finally {
      dropPending(chip.id);
      setBusyId(null);
    }
  };

  const handleFindMore = async () => {
    if (isFindingMore) return;
    setIsFindingMore(true);
    setMoreResult(null);
    void hapticLight();
    let line: string;
    try {
      const out = await generateMoreAndWait(factId, factStatement, topicSkillId ? { skillId: topicSkillId } : {});
      line =
        out.mode === 'skipped'
          ? t('chatTopics.moreFailed')
          : out.added > 0
            ? t('chatTopics.added', { count: out.added })
            : t('chatTopics.nothingNew');
    } catch {
      line = t('chatTopics.moreFailed');
    } finally {
      setIsFindingMore(false);
    }
    setMoreResult(line);
    announce(line);
  };

  const handleRetry = async () => {
    if (isRetrying) return;
    setIsRetrying(true);
    setOfferRetry(false);
    void hapticLight();
    try {
      await retryTopicGeneration(factId, factStatement, topicSkillId);
    } finally {
      setIsRetrying(false);
    }
  };

  const empty = visible.length === 0;
  // Empty with the chat closed: the fact waits for this tap, and nothing else on
  // the card may spend a model call first.
  const askRemoval =
    !onboarding &&
    empty && status === 'done' && (fact?.metadata as Record<string, unknown> | undefined)?.[TOPICS_ASK_REMOVAL] === true;
  const handleAskRemoval = async () => {
    if (removingRef.current) return;
    removingRef.current = true;
    setIsRemoving(true);
    void hapticLight();
    try {
      await removeFactFromTap(factId, factStatement);
    } finally {
      removingRef.current = false;
      setIsRemoving(false);
    }
  };
  const moreLabel = empty ? t('chatTopics.findTopics') : t('chatTopics.findMore');

  // TWO DIFFERENT "Try again"s, and they must not merge.
  //  - error: the user has to act, so it stays visible while COLLAPSED.
  //  - the 75s pending nudge: an escape hatch from a generation that is still
  //    running, so it lives inside the expanded card only. Surfacing it
  //    collapsed would turn a quiet "we're on it" into a demand for attention,
  //    which is the whole thing this layout is trying not to do.
  const showSlowRetry = status === 'pending' && offerRetry;
  const liveCount = visible.filter((c) => !isPendingDelete(c.id)).length;

  const retryButton = (testID: string) => (
    <Pressable
      onPress={handleRetry}
      disabled={isRetrying}
      hitSlop={16}
      style={styles.retryButton}
      accessibilityRole="button"
      accessibilityLabel={t('floatingChat.topicGenRetry')}
      testID={testID}
    >
      <Text size="xs" bold style={styles.retryText} {...cap}>
        {t('floatingChat.topicGenRetry')}
      </Text>
    </Pressable>
  );

  const statusWord =
    status === 'pending'
      ? t('chatTopics.pendingA11y')
      : status === 'error'
        ? t('chatTopics.failedA11y')
        : t('chatTopics.readyA11y');

  // A fact that has been deleted takes its topics with it. A one-line
  // tombstone, never a card that silently disappears mid-scroll: an
  // unexplained gap is harder to read than a plain sentence.
  if (status === 'gone') {
    return (
      <Animated.View entering={appearIn()} style={styles.tombstone} testID="chat-topics-gone">
        <Text size="xs" style={styles.statusText}>
          {t('chatTopics.goneTombstone')}
        </Text>
      </Animated.View>
    );
  }

  return (
    <Animated.View entering={appearIn()} style={[styles.card, onboarding && styles.cardBare]} testID="chat-topics-card">
      {/* ux2 batch 26: the toggle is a childless button over a hidden visual
          (a glyph inside a labelled button surfaced as its own StaticText),
          and Retry is its SIBLING. Nested inside the toggle, Retry was never
          reachable by VoiceOver. */}
      {!onboarding && (
      <View style={styles.headerOuter}>
        <GlyphSafeButton
          onPress={() => {
            void hapticLight();
            userToggledRef.current = true;
            setExpanded((v) => !v);
          }}
          style={styles.headerToggle}
          visualStyle={styles.header}
          // Nothing to open while the fact waits on the button below.
          disabled={askRemoval}
          accessibilityState={askRemoval ? { disabled: true } : { expanded }}
          // The glyph is decorative, so the state reaches assistive tech
          // here, in the header's own label.
          accessibilityLabel={`${
            askRemoval
              ? t('chatTopics.none')
              : `${statusWord}. ${expanded ? t('chatTopics.collapseA11y') : t('chatTopics.expandA11y')}`
          }${factLineFailed ? ` ${t('feed.translationFailed')}` : ''}`}
          testID={`chat-topics-header-${factId}`}
        >
          <View style={styles.headerRow} testID={`chat-topics-title-row-${factId}`}>
            {!askRemoval && (
              <MaterialIcons
                {...DECORATIVE_ICON_A11Y}
                name={expanded ? 'expand-more' : 'chevron-right'}
                size={18}
                color={colors.ink2}
              />
            )}

            <Text size="sm" bold style={styles.title}>
              {status === 'pending'
                ? t('chatTopics.accordionTitlePending')
                : t('chatTopics.accordionTitle')}
            </Text>

            {/* ON THE TITLE LINE (ux2 M1): on its own line below, a one-line
                clip left "Topics for:" with nothing after the colon. Its own
                node, because TranslatableDynamic returns a component and needs
                its own layout to decide when to translate. */}
            <TranslatableDynamic
              text={factStatement}
              size="sm"
              italic
              style={styles.factLine}
              numberOfLines={2}
              failedGlyph="decorative"
              onDisplayChange={(d) => setFactLineFailed(d.translationFailed)}
            />

            {/* Small and muted on purpose: a finished background job should be
                confirmable at a glance, not announce itself. */}
            {/* A small glyph while generating. Without one the rows ran one
                at a time with nothing moving, and the card read as finished
                (audit F13). The card still opens itself when topics land. */}
            {status === 'pending' && (
              <StateGlyph
                kind="list"
                size={16}
                color={colors.ink2}
                moving
                testID={`chat-topics-glyph-${factId}`}
              />
            )}

            {status === 'done' && (
              <MaterialIcons
                {...DECORATIVE_ICON_A11Y}
                name="check"
                size={14}
                color={colors.ink3}
                testID={`chat-topics-done-${factId}`}
              />
            )}
          </View>

          {/* A failure is stated while COLLAPSED too, because the user has to do
              something about it. A problem you must open a drawer to discover is
              one nobody sees. Pending is the opposite case: nothing to act on,
              so nothing is said until you look. */}
          {status === 'error' && (
            <Text size="xs" style={styles.statusText} numberOfLines={2}>
              {t('chatTopics.failed')}
            </Text>
          )}
        </GlyphSafeButton>
        {status === 'error' && retryButton('chat-topics-retry')}
      </View>
      )}

      {askRemoval && (
        <Pressable
          onPress={handleAskRemoval}
          disabled={isRemoving}
          style={styles.askButton}
          accessibilityRole="button"
          accessibilityState={{ disabled: isRemoving }}
          accessibilityLabel={t('chatTopics.seeWhatToSaveA11y', { statement: factStatement })}
          testID="chat-topics-see-what-to-save"
        >
          <Text size="xs" bold style={styles.retryText}>
            {t('chatTopics.seeWhatToSave')}
          </Text>
        </Pressable>
      )}

      {expanded && !askRemoval && (
        <View style={styles.body}>
          {/* The glyph and the words live ONLY here. Opening the card is the
              user asking about progress; until then the work is quiet. */}
          {status === 'pending' && (
            <View style={styles.progressRow} testID="chat-topics-progress">
              <StatusIndicator
                status="pending"
                label={t('chatTopics.finding')}
                testID={`chat-topics-status-${factId}`}
              />
              {showSlowRetry && retryButton('chat-topics-retry-slow')}
            </View>
          )}
          {onboarding && status === 'error' && retryButton('chat-topics-retry')}

          {empty ? (
            // Not on error: the header already says it failed, and "Saved. No
            // topics to add right now." beside it read as a contradiction.
            !onboarding && status !== 'pending' && status !== 'error' && (
              <Text size="xs" style={styles.statusText} testID="chat-topics-empty">
                {fact && promisesRemoval(fact) ? t('chatTopics.emptyDeletable') : t('chatTopics.none')}
              </Text>
            )
          ) : (
            <View style={styles.chips}>
              {visible.map((chip) => {
                const removing = isPendingDelete(chip.id);
                // New chips fade in.
                const fresh = baselineIds.current !== null && !baselineIds.current.has(chip.id);
                const entering = fresh ? appearIn() : undefined;
                const lastOne = onboarding && !removing && liveCount <= 1;
                return (
                  <Animated.View
                    key={chip.id}
                    entering={entering}
                    style={[styles.chip, removing && styles.chipRemoving]}
                  >
                    {/* The removed chip KEEPS its text, dimmed and struck. A
                        blank "Removed" slot makes the user guess what they
                        just deleted, at the one moment they may want it back.
                        Topic texts are the RETRIEVAL keys: only the rendering
                        is translated, and the text is never written back. */}
                    <TranslatableDynamic
                      text={chip.text}
                      size="xs"
                      style={{
                        ...styles.chipText,
                        ...(removing ? styles.chipTextRemoving : {}),
                      }}
                      numberOfLines={1}
                      {...cap}
                    />
                    {!lastOne && <GlyphSafeButton
                      onPress={() => (removing ? handleUndoRemove(chip) : handleRemove(chip))}
                      disabled={busyId === chip.id}
                      hitSlop={16}
                      visualStyle={styles.chipButton}
                      accessibilityLabel={removing ? t('topicPlan.undo') : t('topicPlan.delete')}
                      testID={`chat-topic-chip-${removing ? 'undo' : 'remove'}-${chip.id}`}
                    >
                      <MaterialIcons
                        {...DECORATIVE_ICON_A11Y}
                        name={removing ? 'undo' : 'close'}
                        size={14}
                        color={colors.ink2}
                      />
                    </GlyphSafeButton>}
                  </Animated.View>
                );
              })}
            </View>
          )}

          {/* SAVED, THEN WHAT NEXT (owner request, ux2). Only once topics are
              saved: the user may keep adding facts or close the chat. The ✕
              is a plain text character drawn like the header Close; the
              spoken label says "Close" instead of reading the character. */}
          {!onboarding && status === 'done' && !empty && (
            <Text
              size="xs"
              style={styles.savedHint}
              accessibilityLabel={t('floatingChat.topicsSavedHint', { close: t('floatingChat.close') })}
              testID={`chat-topics-saved-${factId}`}
            >
              {t('floatingChat.topicsSavedHint', { close: '\u2715' })}
            </Text>
          )}

          {moreResult && !isFindingMore && (
            <Text size="xs" style={styles.statusText} testID="chat-topics-more-result" {...cap}>
              {moreResult}
            </Text>
          )}
          {/* OPTIONAL, AND LOOKS IT (owner request, ux2): a small pill with a
              thin neutral outline, not the accent pill that read as the next
              required step. The 44pt touch frame is a number (NativeWind rem
              is 14); the pill inside it is about 30pt. */}
          {!(onboarding && status === 'error') && <Pressable
            onPress={handleFindMore}
            disabled={isFindingMore}
            hitSlop={8}
            style={styles.moreButton}
            accessibilityRole="button"
            accessibilityState={{ disabled: isFindingMore }}
            accessibilityLabel={isFindingMore ? t('chatTopics.findingMore') : moreLabel}
            testID={`chat-topics-more-${factId}`}
          >
            <View style={styles.morePill} testID={`chat-topics-more-pill-${factId}`}>
              <Text size="xs" style={styles.moreText} {...cap}>
                {isFindingMore ? t('chatTopics.findingMore') : moreLabel}
              </Text>
            </View>
          </Pressable>}
        </View>
      )}
    </Animated.View>
  );
};

const useStyles = themedStyles((c) => StyleSheet.create({
  card: {
    ...chatCardStyles(c).card,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  // Onboarding mode (the fact page and the Add a fact sheet) has no outline (owner); chips keep theirs.
  cardBare: { borderWidth: 0, paddingHorizontal: 0, paddingVertical: 0 },
  // 48dp target on the header row.
  headerOuter: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  headerToggle: { flex: 1 },
  header: { minHeight: 48, justifyContent: 'center', gap: 4 },
  headerRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  body: { gap: 10, paddingTop: 2 },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tombstone: {
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: c.line,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  savedHint: { color: c.ink },
  moreButton: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  morePill: {
    borderWidth: 1,
    borderColor: c.line,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  // Neutral, the same grey as the outline and the done tick.
  moreText: { color: c.ink3 },
  title: { color: c.accentText, flexShrink: 0 },
  factLine: { flex: 1, color: c.ink2 },
  section: { gap: 6 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  statusText: { flex: 1, color: c.ink },
  retryButton: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: c.line,
  },
  retryText: { color: c.accentText },
  askButton: {
    alignSelf: 'flex-start',
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginTop: 6,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: c.line,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingLeft: 10,
    paddingRight: 4,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: c.line,
    maxWidth: '100%',
  },
  chipRemoving: { opacity: 0.6, borderStyle: 'dashed' },
  chipText: { color: c.ink, flexShrink: 1 },
  chipTextRemoving: { textDecorationLine: 'line-through' },
  // 16pt hitSlop around a 26pt box clears the 48dp target on both platforms.
  chipButton: { padding: 6, minWidth: 26, minHeight: 26, alignItems: 'center', justifyContent: 'center' },
}));

export default ChatTopicsCard;
