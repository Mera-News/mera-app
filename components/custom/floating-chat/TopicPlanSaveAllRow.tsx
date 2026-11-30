// TopicPlanSaveAllRow — one-tap resolution for every pending TopicPlanCard in
// the thread. After a multi-fact message the assistant emits one topic-plan card
// per fact, each with its own Save / Discard; this row saves the user N taps.
// Renders only when 2+ plans are unresolved — a single pending card keeps its
// own buttons as the sole affordance.
//
// r14: the row mirrors the card's TWO terminal actions.
//   - "Save all (N)" keeps every topic and stamps each fact reviewed.
//   - "Discard all" deletes all N facts (cascading to their topics). It is
//     destructive and NOT undoable, so it takes a second tap to confirm — the
//     same two-tap contract the per-card Discard uses.
// Both go through topic-plan-actions, so bulk and single-card behaviour cannot
// drift.
//
// Resolution comes from useTopicPlanResolutions (session store + the durable
// `metadata.topicsReviewedAt` marker + fact existence), NOT the store map alone:
// this row must agree exactly with the gate that blocks the chat input, or the
// user can be left with a block and no visible way to clear it.

import { Appear } from '@/components/ui/appear';
import { Text } from '@/components/ui/text';
import { hapticLight, hapticSuccess } from '@/lib/haptics';
import React, { useContext, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { PopoverPhaseContext } from './ChatPopover';
import { discardTopicPlan, saveTopicPlan } from './topic-plan-actions';
import { useTopicPlanResolutions } from './useTopicPlanResolutions';
import { themedStyles } from '@/lib/theme/tokens';
import { chatCardStyles } from './card-style';

export interface TopicPlanSaveAllRowProps {
  /** factIds of every topic-plan card currently in the thread. */
  factIds: string[];
}

const TopicPlanSaveAllRow: React.FC<TopicPlanSaveAllRowProps> = ({ factIds }) => {
  const styles = useStyles();
  const { t } = useTranslation();
  const { unresolved } = useTopicPlanResolutions(factIds);
  const [busy, setBusy] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  // A row already there when the panel opens arrives with the panel, at rest.
  const opening = useContext(PopoverPhaseContext) === 'opening';

  if (unresolved.length < 2) return null;

  const handleSaveAll = async () => {
    if (busy) return;
    setBusy(true);
    hapticSuccess();
    try {
      // Sequential: each call writes to WatermelonDB and bumps the shared fact
      // mutation counter. Parallel writes would race the same metadata JSON.
      for (const id of unresolved) await saveTopicPlan(id);
    } finally {
      setBusy(false);
    }
  };

  const handleDiscardAll = async () => {
    if (busy) return;
    if (!confirmDiscard) {
      hapticLight();
      setConfirmDiscard(true);
      return;
    }
    setBusy(true);
    hapticSuccess();
    try {
      for (const id of unresolved) await discardTopicPlan(id);
    } finally {
      setBusy(false);
      setConfirmDiscard(false);
    }
  };

  return (
    <Appear animateOnMount={!opening} style={styles.row} testID="chat-save-all-row">
      {confirmDiscard && (
        <Appear rise={0}>
          <Text size="xs" style={styles.warning}>
            {t('topicPlan.discardAllWarning', { count: unresolved.length })}
          </Text>
        </Appear>
      )}
      <View style={styles.buttons}>
        <Pressable
          testID="chat-discard-all"
          onPress={handleDiscardAll}
          disabled={busy}
          accessibilityRole="button"
          accessibilityState={{ disabled: busy }}
          style={[styles.button, busy ? styles.buttonDisabled : styles.buttonSecondary]}
        >
          <Text style={[styles.buttonLabel, busy ? styles.disabledLabel : styles.secondaryLabel]}>
            {confirmDiscard ? t('topicPlan.discardConfirm') : t('topicPlan.discardAll')}
          </Text>
        </Pressable>
        <Pressable
          testID="chat-save-all"
          onPress={handleSaveAll}
          disabled={busy}
          accessibilityRole="button"
          accessibilityState={{ disabled: busy }}
          style={[styles.button, busy ? styles.buttonDisabled : styles.buttonPrimary]}
        >
          <Text style={[styles.buttonLabel, busy ? styles.disabledLabel : styles.primaryLabel]}>
            {t('topicPlan.saveAll', { count: unresolved.length })}
          </Text>
        </Pressable>
      </View>
    </Appear>
  );
};

const useStyles = themedStyles((c) => StyleSheet.create({
  ...chatCardStyles(c),
  row: {
    alignItems: 'center',
    paddingVertical: 6,
    gap: 6,
  },
  buttons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  warning: {
    color: c.ink,
    textAlign: 'center',
    paddingHorizontal: 16,
  },
}));

export default TopicPlanSaveAllRow;
