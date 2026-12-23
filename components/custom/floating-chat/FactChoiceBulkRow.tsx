// FactChoiceBulkRow — "Add all (N)" / "Skip all" for ONE message's pending
// fact-choice group, or "Replace all" / "Keep all" / "Skip all" once any card
// in it is a replace card (owner ruling ux2).
//
// THE MIXED RULE: Replace all replaces on every replace card and ADDS every add
// card; Keep all adds every card and replaces nothing; Skip all dismisses all.
// Every card commits its preferred reading, as tapping its own button would.
//
// Placement is deliberate and differs from TopicPlanSaveAllRow: that row is
// thread-wide and therefore lives as fixed chrome above the composer, while a
// fact-choice group belongs to one assistant message. This row is emitted INLINE
// by deriveThreadItems, directly after the last pending card of its own group,
// so two groups in one thread cannot share one control.
//
// The verbs match the per-card buttons exactly (Add / Skip). A row saying
// "Accept" or "Reject" would name actions that appear nowhere else on screen.
//
// ONE read-modify-write for the whole group (resolveGroups), not N. N calls
// would be N store writes, N re-renders and N durable patches for one tap, and
// the fully-resolved rewrite would be evaluated against N-1 partial states
// instead of firing once at the end.

import { Text } from '@/components/ui/text';
import { commitFactChoices } from '@/lib/chat-tools/fact-commit';
import type { FactChoiceResolution } from '@/lib/chat-tools/fact-choice-resolution';
import { weekBefore } from '@/lib/news-harness/persona-management/fact-rules';
import { hapticLight, hapticSuccess } from '@/lib/haptics';
import logger from '@/lib/logger';
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { resolveGroups } from './fact-choice-actions';
import { themedStyles } from '@/lib/theme/tokens';
import { chatCardStyles } from './card-style';

export interface FactChoiceBulkRowProps {
  resultKey: string;
  /** The tool call's staged result. "Add all" is usually the FIRST resolution
   *  of the turn, which is exactly the case with no store entry yet. */
  baseResult: Record<string, unknown>;
  groups: {
    groupId: string;
    groupIndex: number;
    options: string[];
    questionnaireAttribute: string | null;
    topicSkillId: string | null;
    replaces: string | null;
    endsAt?: string | null;
    firstDay?: string | null;
  }[];
  /** The start day picked on a card, by `${resultKey}::${groupId}` (null: now). None: a week before. */
  startPicks?: React.RefObject<Map<string, string | null>>;
}

const FactChoiceBulkRow: React.FC<FactChoiceBulkRowProps> = ({
  resultKey,
  baseResult,
  groups,
  startPicks,
}) => {
  const styles = useStyles();
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);

  // The deriver already filters to pending groups and only emits this row at
  // 2+, but the guard stays: a re-render mid-tap must not show a one-group row.
  if (groups.length < 2) return null;

  const hasReplace = groups.some((g) => g.replaces !== null);

  const startOf = (groupId: string, firstDay: string): string | null => {
    const picked = startPicks?.current.get(`${resultKey}::${groupId}`);
    return picked === undefined ? weekBefore(firstDay, Date.now()) : picked;
  };

  const handleAddAll = (mode: 'add' | 'replace' | 'keep' = 'add') => async () => {
    if (busy) return;
    setBusy(true);
    void hapticSuccess();
    try {
      // Each group commits the reading its own card currently shows selected —
      // which for an untouched card is `options[0]`, Mera's preferred reading,
      // exactly as tapping that card's Add would. A card the user changed the
      // radio on is not represented here; that is why the radio selection is a
      // per-card concern and Add-all is documented as "the preferred reading".
      const choices = groups.map((g) => ({
        statement: g.options[0],
        questionnaire: g.questionnaireAttribute
          ? { attribute: g.questionnaireAttribute }
          : undefined,
        // Per GROUP, not per batch: two facts accepted together can have been
        // routed to different guidelines.
        ...(g.topicSkillId ? { skillId: g.topicSkillId } : {}),
        // Only "Replace all" replaces. A missing target degrades to an add in
        // commitFactChoices, never to a lost fact.
        ...(mode === 'replace' && g.replaces ? { replaces: g.replaces } : {}),
        ...(g.endsAt ? { endsAt: g.endsAt } : {}),
        ...(g.firstDay ? { startsAt: startOf(g.groupId, g.firstDay) } : {}),
      }));
      // ONE commitFactChoices call, so conflict detection runs against the same
      // pre-batch bank a single multi-fact turn always used and topic generation
      // makes one batch instead of N.
      const { savedFacts, conflicts } = await commitFactChoices(choices);

      // Map each saved fact back to the group that asked for it, by statement.
      const byStatement = new Map(savedFacts.map((f) => [f.statement, f]));
      const entries = groups.map((g) => {
        const saved = byStatement.get(g.options[0]);
        const resolution: FactChoiceResolution = {
          status: 'saved',
          statements: [g.options[0]],
          savedFacts: saved ? [saved] : [],
          // Conflicts are detected across the whole batch, so they are attached
          // to the group whose new fact raised them.
          conflicts: saved ? conflicts.filter((c) => c.newFactId === saved.id) : [],
          // Marks this group as batch-accepted, which is what makes the topics
          // land in ONE merged card after the group instead of N cards down the
          // thread. Recorded rather than inferred: the ordinary case of tapping
          // Add on each card in turn must keep its in-line cards.
          batch: true,
        };
        return { groupId: g.groupId, resolution };
      });
      resolveGroups(resultKey, entries, baseResult);
    } catch (err) {
      logger.error('[FactChoiceBulkRow] bulk accept failed', err, {
        resultKey,
        groups: groups.length,
        mode,
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSkipAll = () => {
    if (busy) return;
    void hapticLight();
    // Nothing was written, so this needs no confirmation and no model turn —
    // unlike topic-plan "Discard all", which deletes facts and records a note
    // the model is told about. Skipping costs nothing and each line keeps its
    // own Undo.
    resolveGroups(
      resultKey,
      groups.map((g) => ({
        groupId: g.groupId,
        resolution: {
          status: 'dismissed' as const,
          options: g.options,
          questionnaireAttribute: g.questionnaireAttribute,
        },
      })),
      baseResult,
    );
  };

  return (
    <View style={styles.row} testID="fact-choice-bulk-row">
      <Pressable
        testID="fact-choice-skip-all"
        onPress={handleSkipAll}
        disabled={busy}
        accessibilityRole="button"
        accessibilityState={{ disabled: busy }}
        accessibilityLabel={t('factChoice.skipAllA11y', { count: groups.length })}
        style={[styles.button, styles.tapTarget, busy ? styles.buttonDisabled : styles.buttonSecondary]}
      >
        <Text style={[styles.buttonLabel, busy ? styles.disabledLabel : styles.secondaryLabel]}>
          {t('factChoice.skipAll')}
        </Text>
      </Pressable>
      {hasReplace ? (
        <>
          <Pressable
            testID="fact-choice-keep-all"
            onPress={handleAddAll('keep')}
            disabled={busy}
            accessibilityRole="button"
            accessibilityState={{ disabled: busy }}
            accessibilityLabel={t('factChoice.keepAllA11y', { count: groups.length })}
            style={[styles.button, styles.tapTarget, busy ? styles.buttonDisabled : styles.buttonPrimary]}
          >
            <Text style={[styles.buttonLabel, busy ? styles.disabledLabel : styles.primaryLabel]}>
              {t('factChoice.keepAll')}
            </Text>
          </Pressable>
          <Pressable
            testID="fact-choice-replace-all"
            onPress={handleAddAll('replace')}
            disabled={busy}
            accessibilityRole="button"
            accessibilityState={{ disabled: busy }}
            accessibilityLabel={t('factChoice.replaceAllA11y', { count: groups.length })}
            style={[styles.button, styles.tapTarget, busy ? styles.buttonDisabled : styles.buttonUpdate]}
          >
            <Text style={[styles.buttonLabel, busy ? styles.disabledLabel : styles.updateLabel]}>
              {t('factChoice.replaceAll')}
            </Text>
          </Pressable>
        </>
      ) : (
        <Pressable
          testID="fact-choice-add-all"
          onPress={handleAddAll('add')}
          disabled={busy}
          accessibilityRole="button"
          accessibilityState={{ disabled: busy }}
          accessibilityLabel={t('factChoice.addAllA11y', { count: groups.length })}
          style={[styles.button, styles.tapTarget, busy ? styles.buttonDisabled : styles.buttonPrimary]}
        >
          <Text style={[styles.buttonLabel, busy ? styles.disabledLabel : styles.primaryLabel]}>
            {t('factChoice.addAll', { count: groups.length })}
          </Text>
        </Pressable>
      )}
    </View>
  );
};

const useStyles = themedStyles((c) => StyleSheet.create({
  ...chatCardStyles(c),
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
  },
  tapTarget: { minHeight: 48, paddingHorizontal: 18 },
}));

export default FactChoiceBulkRow;
