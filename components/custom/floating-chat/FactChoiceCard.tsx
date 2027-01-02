// FactChoiceCard — propose-before-save. Mera OFFERS readings; nothing exists yet.
//
// This card is the step that used to be missing. `saveExtractedFacts` wrote the
// fact and fired topic generation before returning, so the TopicPlanCard that
// followed was an undo, not a confirmation — and a misread input was already a
// fact by the time the user saw it. ("I'm interested in sporting football club"
// became "Interested in sporting a football club": one inserted article decided
// that `sporting` was a verb, and topic generation, left with no entity, fell
// back to the user's city.)
//
// NOTHING IS WRITTEN UNTIL A TAP. The commit runs `commitFactChoices`, which is
// the old handler's body — same `addFact` with the same questionnaire argument,
// same conflict detection, same topic-generation trigger — and then REWRITES the
// tool result so the fact card, conflict cards and TopicPlanCard downstream all
// derive exactly as they did before. That rewrite is why this card needs no
// changes anywhere in the emission logic.
//
// Deliberately NOT built on ProposalCard: there is ONE proposal slot, and facts
// are offered on nearly every turn, so a fact card there would replace any
// filter or follow card the user has not answered yet.

import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import { Text } from '@/components/ui/text';
import { commitFactChoices, factDays } from '@/lib/chat-tools/fact-commit';
import { getFacts } from '@/lib/database/services/fact-service';
import { getByFact } from '@/lib/database/services/topic-service';
import { weekBefore } from '@/lib/news-harness/persona-management/fact-rules';
import type { Fact } from '@/lib/mera-protocol-toolkit/types';
import { hapticLight, hapticSuccess } from '@/lib/haptics';
import { attributeKey, isLocationKey, mayReplaceKey } from '@/lib/mera-harness';
import logger from '@/lib/logger';
import { MaterialIcons } from '@expo/vector-icons';
import { GlyphSafeButton } from './glyph-safe';
import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import React, { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  findNodeHandle,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { followFactInstead, resolveGroup } from './fact-choice-actions';
import Animated from 'react-native-reanimated';
import { dayLabel } from '@/components/custom/facts/FactEndRow';
import { FactStartQuestion, type StartChoice } from './FactStartQuestion';
import { useTranslation } from 'react-i18next';
import { themedStyles, tint, useColors } from '@/lib/theme/tokens';
import { chatCardStyles } from './card-style';
import { appearIn } from '@/components/ui/appear/presets';


/**
 * Would keeping both facts leave the persona contradicting itself? Two home
 * facts do (two current homes); two facts under the very same attribute do.
 * The key PREFIX alone is too coarse here: "background: country of origin"
 * and "background: origin and current residence" share it and can both be
 * true, which is exactly the owner's Keep both case.
 */
function contradicts(a: string | null, b: string | null): boolean {
  if (isLocationKey(a) && isLocationKey(b)) return true;
  const norm = (x: string | null) => (x ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  return norm(a) === norm(b);
}
// Updating is shown in blue, not red (owner), paired with the word "Update"
// and the no-undo sentence: never colour alone.
// The overlap label on a Keep both card: readable (~9:1 on the card) and
// deliberately not the destructive tint.


/** What a tap decided, for a host outside a chat message (onboarding). */
export type FactChoiceResolution =
  | { outcome: 'added' | 'kept-both'; factId: string | null; statement: string }
  | {
      outcome: 'replaced';
      factId: string | null;
      statement: string;
      replaced: { statement: string; attribute: string | null };
    }
  | { outcome: 'skipped' }
  /** The commit threw; the card stays as it was, so a tap can try again. */
  | { outcome: 'failed' };

export interface FactChoiceCardProps {
  /** `${messageId}::${toolCallIndex}` — the tool result this group lives in. */
  resultKey?: string;
  /** The tool call's staged result. The store holds overrides only, so the
   *  first tap of a turn has nothing to merge into without this. */
  baseResult?: Record<string, unknown>;
  groupIndex: number;
  /** This group's own slot inside that result. NOT the array position. */
  groupId?: string;
  /** Given: the card lives outside a chat message. Each tap is handed here and nothing is written
   *  to the chat store; the host replaces the card (it has no settled view of its own). */
  onResolved?: (resolution: FactChoiceResolution) => void;
  options: string[];
  /** One per option (onboarding). `landing`: the row carries the card's attribute and replace (a home
   *  reading); any other row saves a plain add. `skillId`: the row's own topic guideline. `asTyped`: the
   *  reader's own words, drawn exactly as typed, since a machine translation of half-typed text reads as
   *  nonsense. Without it every row shares the card's attribute, replace and skill, as in chat. */
  optionRoles?: { landing: boolean; skillId: string | null; asTyped: boolean }[];
  questionnaireAttribute: string | null;
  /** The user skipped this group: render the one-line state with Undo. */
  dismissed?: boolean;
  /** From an earlier conversation: render inert, never commit. */
  stale?: boolean;
  /** The existing fact this reading REPLACES, or null to add. */
  replacesFactId?: string | null;
  /** The topic guideline this fact's topics generate under. Without it the
   *  fact falls to the shipped one-size topic prompt. */
  topicSkillId?: string | null;
  /** The day the fact ends (YYYY-MM-DD), saved with it. */
  endsAt?: string | null;
  /** The first day of the event the fact names, still ahead: the card asks when its stories start. */
  firstDay?: string | null;
  /** Told each start day the reader picks (null: now), for a save made from outside this card. */
  onStartChange?: (startsAt: string | null) => void;
  /** On a replace card, Keep both stands above Update. */
  keepBothFirst?: boolean;
}

export const FactChoiceCard: React.FC<FactChoiceCardProps> = ({
  resultKey,
  baseResult,
  groupIndex,
  groupId,
  options,
  optionRoles,
  questionnaireAttribute: hostAttribute,
  dismissed = false,
  stale = false,
  replacesFactId = null,
  topicSkillId = null,
  endsAt = null,
  firstDay = null,
  onStartChange,
  onResolved,
  keepBothFirst = false,
}) => {
  const styles = useStyles();
  const colors = useColors();
  const { t, i18n } = useTranslation();
  // Index 0 is Mera's preferred reading, preselected — so the unambiguous case
  // (one option) really is one tap.
  const [selected, setSelected] = useState(0);
  const role = optionRoles?.[selected];
  const plainPicked = role !== undefined && !role.landing;
  const questionnaireAttribute = plainPicked ? null : hostAttribute;
  const skillId = role ? role.skillId : topicSkillId;
  // Options whose translation failed; their glyph is decorative inside the button.
  const [failedOptions, setFailedOptions] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [week] = useState(() => (firstDay ? weekBefore(firstDay, Date.now()) : null));
  const [start, setStart] = useState<{ choice: StartChoice; day: string | null }>({ choice: week ? 'weekBefore' : 'now', day: week });
  // The settled card's TITLE, not the card: focus needs an accessibility
  // element, and the card root is no longer one (ux2 batch 26).
  const cardRef = useRef<React.ComponentRef<typeof Text>>(null);

  /**
   * What a replacement would destroy.
   *
   * `null` while it is being read, and it STAYS null if the read fails. Accept
   * is gated on it, so a card can never offer an irreversible destroy before
   * it can name the target: a fast tapper would otherwise wipe a fact and its
   * topics without ever seeing which.
   */
  const [replaces, setReplaces] = useState<
    { statement: string; topicCount: number; attribute: string | null; fact: Fact } | null
  >(null);
  const [replacesFailed, setReplacesFailed] = useState(false);

  useEffect(() => {
    if (!replacesFactId) return;
    let cancelled = false;
    void (async () => {
      try {
        const [facts, topics] = await Promise.all([
          getFacts(),
          getByFact(replacesFactId),
        ]);
        const target = facts.find((f) => f.id === replacesFactId);
        if (cancelled) return;
        if (!target) {
          // The fact is already gone, so nothing would be destroyed and
          // `commitFactChoices` degrades this to a plain add. Offering it as a
          // replacement would name a fact that no longer exists.
          setReplacesFailed(true);
          return;
        }
        setReplaces({
          statement: target.statement,
          topicCount: topics.filter((t) => t.status === 'active').length,
          attribute: target.questionnaireAttribute ?? null,
          fact: target,
        });
      } catch {
        if (!cancelled) setReplacesFailed(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [replacesFactId]);

  // The rule the whole disclosure turns on: no accept until the card can say
  // what disappears. A failed read keeps it disabled rather than falling back
  // to a plain Add, which would write a duplicate AND leave the old fact
  // standing — a silent wrong outcome instead of a visible blocked one.
  /**
   * A HOME FACT IS ONLY REPLACED BY A HOME FACT, on every engine. The cloud
   * loop already demotes such a replace; the on-device path has no loop, so
   * the card is the one place both paths pass through. Once the target is
   * read and the rule refuses, the card is an ordinary add.
   */
  const replaceRefused =
    replaces !== null && !mayReplaceKey(questionnaireAttribute, replaces.attribute);
  const isReplace = replacesFactId !== null && !replaceRefused && !plainPicked;
  const acceptBlocked = isReplace && replaces === null;
  // The days this save stores, a reworded fact's own days included.
  const days = factDays(
    {
      endsAt: endsAt ?? undefined,
      startsAt: firstDay ? start.day : undefined,
      questionnaire: questionnaireAttribute ? { attribute: questionnaireAttribute } : undefined,
    },
    isReplace ? replaces?.fact : undefined,
  );

  /**
   * KEEP BOTH (owner ask N17): offered only when both facts can be true at
   * once, i.e. they sit under DIFFERENT attribute keys (where someone is from
   * next to where they live). Two facts under the same key contradict each
   * other (two current homes), so they do not get the option. A retired
   * combined origin-and-home fact DOES: it still carries the home, and on
   * device the reply said "I can keep both" above a card that could not
   * (ux1 C4). Decided from the
   * target the card has already read, so it is never offered before the card
   * can name what it would keep.
   */
  const canKeepBoth =
    isReplace
    && replaces !== null
    // Both keys KNOWN and different. An unknown key says nothing about
    // whether the two facts can both be true.
    && attributeKey(replaces.attribute) !== ''
    && attributeKey(questionnaireAttribute) !== ''
    && !contradicts(replaces.attribute, questionnaireAttribute);

  /**
   * KEEP BOTH IS ALWAYS OFFERED on a replace card (owner ruling ux2: "there
   * should always be an option to keep both"): it adds the chosen reading and
   * leaves the old fact and its topics untouched. `canKeepBoth` above now only
   * picks the wording and the disclosure: a non-contradicting pair gets the
   * neutral "Also add this?", a contradiction keeps "Replace this fact?" and
   * its red block. Offered once the card can name the fact it would keep.
   */
  const keepBothOffered = isReplace && replaces !== null;

  // `dismissed` and the derived pending/saved split come from the DERIVER, which
  // reads this group's own slot. This component deliberately no longer decides
  // "am I answered" from the presence of a value at `resultKey`: that check was
  // shared by every sibling card, so the first tap settled all of them.
  const single = options.length === 1;

  // Replacing a card in place moves content under the reader's finger, so the
  // new state has to be announced rather than silently swapped. Focus lands on
  // the card that changed, not on the list.
  const announce = () => {
    const node = findNodeHandle(cardRef.current) ?? null;
    if (node !== null) AccessibilityInfo.setAccessibilityFocus(node);
  };

  const handleAdd = (mode: 'replace-or-add' | 'keep-both' = 'replace-or-add') => async () => {
    if (busy || stale || dismissed || acceptBlocked) return;
    if (mode === 'keep-both' && !keepBothOffered) return;
    setBusy(true);
    void hapticLight();
    try {
      const statement = options[selected] ?? options[0];
      const { savedFacts, conflicts } = await commitFactChoices([
        {
          statement,
          // Passed through so `resolveUserLocationFact` keeps recognising a
          // residence fact. Dropping it here would silently strip `userLocation`
          // from every future topic run.
          questionnaire: questionnaireAttribute ? { attribute: questionnaireAttribute } : undefined,
          // ONE transaction in fact-commit, never delete-then-add. Keep both
          // is a plain add: the old fact and its topics stay.
          ...(replacesFactId && isReplace && mode === 'replace-or-add' ? { replaces: replacesFactId } : {}),
          // The route the chat turn already chose, so topic generation runs
          // this fact's own guideline instead of the shipped one-size prompt.
          ...(skillId ? { skillId } : {}),
          ...(days.endsAt ? { endsAt: days.endsAt } : {}),
          ...(firstDay || days.startsAt ? { startsAt: days.startsAt } : {}),
        },
      ]);
      // KEEP BOTH ALREADY ANSWERED THE CONFLICT with the fact it keeps (ux2
      // batch 25, D4): a second "Possible conflict" card asked the same thing.
      const shown =
        mode === 'keep-both' && replacesFactId
          ? conflicts.filter((c) => c.existingFactId !== replacesFactId)
          : conflicts;
      if (onResolved) {
        const factId = savedFacts[0]?.id ?? null;
        onResolved(
          mode === 'keep-both'
            ? { outcome: 'kept-both', factId, statement }
            : replacesFactId && isReplace && replaces
              ? { outcome: 'replaced', factId, statement, replaced: { statement: replaces.statement, attribute: replaces.attribute } }
              : { outcome: 'added', factId, statement },
        );
        return;
      }
      // Only THIS group's slot changes. Every sibling keeps its own state.
      resolveGroup(
        resultKey!,
        groupId!,
        { status: 'saved', statements: [statement], savedFacts, conflicts: shown },
        baseResult!,
      );
      void hapticSuccess();
      announce();
    } catch (err) {
      logger.error('[FactChoiceCard] commit failed', err, { resultKey, groupId, groupIndex });
      onResolved?.({ outcome: 'failed' });
    } finally {
      setBusy(false);
    }
  };

  const handleDismiss = () => {
    if (busy || stale || dismissed) return;
    void hapticLight();
    // Nothing was ever written, so there is nothing to undo in the DATA — this
    // records the choice so the composer unblocks. The card keeps its options so
    // Undo can restore it exactly.
    if (onResolved) {
      onResolved({ outcome: 'skipped' });
      return;
    }
    resolveGroup(
      resultKey!,
      groupId!,
      { status: 'dismissed', options, questionnaireAttribute },
      baseResult!,
    );
    announce();
  };

  // D2: one tap turns the fact into a followed story; nothing is saved as a fact.
  const handleFollowInstead = async () => {
    if (busy || stale || dismissed || onResolved) return;
    setBusy(true);
    void hapticLight();
    try {
      const ok = await followFactInstead({ resultKey: resultKey!, groupId: groupId!, baseResult: baseResult!, options, statement: options[selected] });
      if (ok) announce();
    } finally {
      setBusy(false);
    }
  };

  const handleUndo = () => {
    if (busy || stale) return;
    void hapticLight();
    // Removing the entry returns the group to pending, which re-blocks the
    // composer — correct: an unanswered question is unanswered again.
    if (onResolved) return;
    resolveGroup(resultKey!, groupId!, undefined, baseResult!);
    announce();
  };

  const keepBoth = keepBothOffered && (
    <Pressable
      testID={`fact-choice-keep-both-${groupIndex}`}
      onPress={handleAdd('keep-both')}
      disabled={busy}
      accessibilityRole="button"
      accessibilityState={{ disabled: busy }}
      style={[styles.button, busy ? styles.buttonDisabled : styles.buttonPrimary]}
    >
      <Text style={[styles.buttonLabel, busy ? styles.disabledLabel : styles.primaryLabel]}>
        {t('factChoice.keepBoth')}
      </Text>
    </Pressable>
  );

  if (dismissed) {
    return (
      <Animated.View
        entering={appearIn()}
        style={[styles.card, styles.cardSettled]}
        // NOT `accessible` (ux2 batch 26): as one element it swallowed the Undo
        // button, which VoiceOver could not reach, and exposed the header glyph.
        // The title, the summary and Undo are now separate elements.
        accessibilityLiveRegion="polite"
        testID={`fact-choice-dismissed-${groupIndex}`}
      >
        <View style={styles.headerRow}>
          <MaterialIcons {...DECORATIVE_ICON_A11Y} name="close" size={18} color={colors.ink2} />
          <Text ref={cardRef} size="sm" bold style={styles.title}>
            {t('factChoice.dismissedTitle')}
          </Text>
          {!stale && (
            // A 44pt-tall frame around the 32pt pill (ux2 batch 27). The
            // negative margin keeps the header row the height it was.
            <Pressable
              onPress={handleUndo}
              hitSlop={12}
              style={styles.undoFrame}
              accessibilityRole="button"
              accessibilityLabel={t('topicPlan.undo')}
              testID={`fact-choice-undo-${groupIndex}`}
            >
              <View style={styles.undoButton} testID={`fact-choice-undo-pill-${groupIndex}`}>
                <Text size="xs" bold style={styles.undoText}>
                  {t('topicPlan.undo')}
                </Text>
              </View>
            </Pressable>
          )}
        </View>
        <Text size="xs" style={styles.settledSub}>
          {t('factChoice.dismissedSummary')}
        </Text>
      </Animated.View>
    );
  }

  return (
    // NO `entering` on the pending card. The cards used to fade in inside the
    // inverted list while the bulk row below them was already drawn, so
    // "Skip all / Add all (2)" sat over an empty band (audit F7). A pending
    // card now lands in the same frame as its bulk row.
    <Animated.View style={[styles.card, stale && styles.cardSettled]}>
      <View style={styles.headerRow}>
        <MaterialIcons
          {...DECORATIVE_ICON_A11Y}
          name={isReplace ? 'swap-horiz' : 'help-outline'}
          size={18}
          color={colors.ink2}
        />
        <Text size="sm" bold style={styles.title}>
          {isReplace
            ? canKeepBoth
              ? t('factChoice.titleAlsoAdd')
              : t('factChoice.titleReplace')
            : single
              ? t('factChoice.titleSingle')
              : t('factChoice.titleChoose')}
        </Text>
      </View>

      <View style={styles.rows}>
        {options.map((option, idx) => {
          const isSel = idx === selected;
          const interactive = !single && !stale && !busy;
          return (
            // Childless button over a hidden visual (ux2 batch 26): the radio
            // glyph inside the labelled row surfaced as its own StaticText.
            <GlyphSafeButton
              key={`${resultKey}-${groupIndex}-${idx}`}
              onPress={interactive ? () => setSelected(idx) : undefined}
              disabled={!interactive}
              accessibilityRole={single ? 'text' : 'radio'}
              accessibilityState={{ selected: isSel }}
              // The reading itself, never the radio glyph before it.
              accessibilityLabel={failedOptions[option] ? `${option}, ${t('feed.translationFailed')}` : option}
              testID={`fact-choice-option-${groupIndex}-${idx}`}
              visualStyle={[styles.optionRow, isSel && !single && styles.optionRowSelected]}
            >
              {!single && (
                <MaterialIcons
                  {...DECORATIVE_ICON_A11Y}
                  name={isSel ? 'radio-button-checked' : 'radio-button-unchecked'}
                  size={18}
                  color={isSel ? colors.ink : colors.ink3}
                />
              )}
              {/* Statements are English by the agent's LANGUAGE rule and are what
                  reaches addFact. Only the RENDERING is translated — the commit
                  reads `options[selected]`, never what is drawn here. */}
              {optionRoles?.[idx]?.asTyped ? (
                <Text size="sm" style={styles.optionText} numberOfLines={3}>
                  {option}
                </Text>
              ) : (
                <TranslatableDynamic
                  text={option}
                  size="sm"
                  style={styles.optionText}
                  numberOfLines={3}
                  failedGlyph="decorative"
                  onDisplayChange={(d) => setFailedOptions((m) => (!!m[option] === d.translationFailed ? m : { ...m, [option]: d.translationFailed }))}
                />
              )}
            </GlyphSafeButton>
          );
        })}
      </View>

      {firstDay && !stale && (
        <FactStartQuestion
          testID={`fact-choice-start-${groupIndex}`}
          choice={start.choice}
          week={week}
          day={start.day}
          max={days.endsAt}
          disabled={busy}
          onChange={(choice, day) => {
            setStart({ choice, day });
            onStartChange?.(day);
          }}
        />
      )}
      {/* The days this save stores: the fact waits until one and removes itself the day after the other, so
          both are shown before the tap. */}
      {(days.startsAt || firstDay) && !stale && (
        <Text size="xs" style={styles.replaceDetail} testID={`fact-choice-starts-${groupIndex}`}>
          {t('you.fact.starts.title')}{': '}{days.startsAt ? dayLabel(days.startsAt, i18n.language) : t('you.fact.starts.now')}
        </Text>
      )}
      {days.endsAt && !stale && (
        <Text size="xs" style={styles.replaceDetail} testID={`fact-choice-ends-${groupIndex}`}>
          {t('you.fact.ends.title')}{': '}{dayLabel(days.endsAt, i18n.language)}
        </Text>
      )}

      {/* THE DISCLOSURE. It names the fact and the topic count before the tap,
          and says plainly that there is no undo — a replacement destroys the
          old fact and every topic it owns in one transaction with no inverse.
          The statement is its own node rather than an interpolation because it
          goes through TranslatableDynamic, which returns a component. */}
      {/* KEEP BOTH: the old fact is not going anywhere unless Replace is
          tapped, so it is shown as an overlap in neutral text, with one plain
          line on what Replace would do. The red, no-undo block is only for a
          card whose only accept IS the destroy (ux1 C4). */}
      {canKeepBoth && !stale && replaces && (
        <View style={styles.replaceBox} testID={`fact-choice-overlaps-${groupIndex}`}>
          <View style={styles.replaceHeader}>
            <MaterialIcons {...DECORATIVE_ICON_A11Y} name="compare-arrows" size={16} color={colors.ink} />
            <Text size="xs" bold style={styles.overlapLabel}>
              {t('factChoice.overlapsLabel')}
            </Text>
          </View>
          <TranslatableDynamic
            text={replaces.statement}
            size="xs"
            style={styles.replaceStatement}
            numberOfLines={2}
          />
          <Text size="xs" style={styles.replaceDetail} numberOfLines={2}>
            {t('factChoice.overlapsReplaceNote')}
          </Text>
        </View>
      )}

      {isReplace && !canKeepBoth && !stale && (
        <View style={styles.replaceBox} testID={`fact-choice-replaces-${groupIndex}`}>
          <View style={styles.replaceHeader}>
            <MaterialIcons {...DECORATIVE_ICON_A11Y} name="warning-amber" size={16} color={colors.info} />
            <Text size="xs" bold style={styles.replaceLabel}>
              {replaces ? t('factChoice.replacesLabel') : null}
            </Text>
          </View>

          {replaces ? (
            <>
              <TranslatableDynamic
                text={replaces.statement}
                size="xs"
                style={styles.replaceStatement}
                numberOfLines={2}
              />
              <Text size="xs" style={styles.replaceDetail} numberOfLines={2}>
                {t('factChoice.replacesTopics', { count: replaces.topicCount })}
              </Text>
              <Text size="xs" style={styles.replaceWarning} numberOfLines={3}>
                {t('factChoice.replacesNoUndo')}
              </Text>
            </>
          ) : (
            <Text size="xs" style={styles.replaceDetail} numberOfLines={3}>
              {replacesFailed
                ? t('factChoice.replacesUnavailable')
                : t('factChoice.replacesLoading')}
            </Text>
          )}
        </View>
      )}

      {stale ? (
        <Text size="xs" style={styles.settledSub}>
          {t('factChoice.expired')}
        </Text>
      ) : isReplace ? (
        // STACKED, so German-length labels never squeeze. Owner order (ux2):
        // Update (outlined, blue), Keep both (the one filled,
        // safe choice), Skip as plain text. `keepBothFirst` swaps the first two.
        <View style={styles.buttonStack}>
          {keepBothFirst && keepBoth}
          <Pressable
            testID={`fact-choice-add-${groupIndex}`}
            onPress={handleAdd('replace-or-add')}
            disabled={busy || acceptBlocked}
            accessibilityRole="button"
            accessibilityState={{ disabled: busy || acceptBlocked }}
            style={[styles.button, (busy || acceptBlocked) ? styles.buttonDisabled : styles.buttonUpdate]}
          >
            <Text style={[styles.buttonLabel, (busy || acceptBlocked) ? styles.disabledLabel : styles.updateLabel]}>
              {t('factChoice.replace')}
            </Text>
          </Pressable>
          {!keepBothFirst && keepBoth}
          <Pressable
            testID={`fact-choice-dismiss-${groupIndex}`}
            onPress={handleDismiss}
            disabled={busy}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityState={{ disabled: busy }}
            style={styles.skipText}
          >
            <Text size="sm" style={styles.skipLabel}>
              {t('factChoice.dismiss')}
            </Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.buttonRow}>
          <Pressable
            testID={`fact-choice-dismiss-${groupIndex}`}
            onPress={handleDismiss}
            disabled={busy}
            accessibilityRole="button"
            accessibilityState={{ disabled: busy }}
            style={[styles.button, styles.buttonFlex, busy ? styles.buttonDisabled : styles.buttonSecondary]}
          >
            <Text style={[styles.buttonLabel, busy ? styles.disabledLabel : styles.secondaryLabel]}>
              {t('factChoice.dismiss')}
            </Text>
          </Pressable>
          <Pressable
            testID={`fact-choice-add-${groupIndex}`}
            onPress={handleAdd('replace-or-add')}
            disabled={busy || acceptBlocked}
            accessibilityRole="button"
            accessibilityState={{ disabled: busy || acceptBlocked }}
            style={[styles.button, styles.buttonFlex, (busy || acceptBlocked) ? styles.buttonDisabled : styles.buttonPrimary]}
          >
            <Text style={[styles.buttonLabel, (busy || acceptBlocked) ? styles.disabledLabel : styles.primaryLabel]}>
              {t('factChoice.add')}
            </Text>
          </Pressable>
        </View>
      )}
      {!stale && !isReplace && !onResolved && resultKey && groupId && (
        <Pressable
          testID={`fact-choice-follow-instead-${groupIndex}`}
          onPress={handleFollowInstead}
          disabled={busy}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityState={{ disabled: busy }}
          style={styles.skipText}
        >
          <Text size="sm" style={styles.skipLabel}>
            {t('factChoice.followInstead')}
          </Text>
        </Pressable>
      )}
    </Animated.View>
  );
};

const useStyles = themedStyles((c) => StyleSheet.create({
  ...chatCardStyles(c),
  card: {
    ...chatCardStyles(c).card,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  // Opacity alone would drag the body text under 4.5:1 on the dark ground, so a
  // settled card dims its CHROME and the text below keeps its own contrast.
  cardSettled: { gap: 6, ...chatCardStyles(c).cardDone },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { color: c.accentText, flex: 1 },
  // 'rgb(170,170,170)' on this card's ground measures ~4.1:1 — under the 4.5:1
  // floor for body text. This is the settled state's only prose, so it is the
  // one place that mattered.
  settledSub: { color: c.ink },
  // A number, not a class: NativeWind rem is 14.
  undoFrame: { minHeight: 44, justifyContent: 'center', marginVertical: -6 },
  undoButton: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: c.line,
  },
  undoText: { color: c.accentText },
  replaceBox: {
    gap: 3,
    paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: c.surfaceRaised,
  },
  replaceHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  replaceLabel: { color: c.info },
  overlapLabel: { color: c.ink },
  replaceStatement: { color: c.ink, marginLeft: 22 },
  replaceDetail: { color: c.ink2, marginLeft: 22 },
  replaceWarning: { color: c.info, marginLeft: 22, marginTop: 2 },
  rows: { gap: 6 },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  optionRowSelected: {
    borderColor: c.ink,
    backgroundColor: c.surface,
  },
  optionText: { flex: 1, color: c.ink },
  buttonRow: { flexDirection: 'row', gap: 10, marginTop: 2 },
  buttonStack: { gap: 8, marginTop: 2 },
  skipText: { alignSelf: 'center', paddingVertical: 8, paddingHorizontal: 16, minHeight: 44, justifyContent: 'center' },
  skipLabel: { color: c.ink },
}));

export default FactChoiceCard;
