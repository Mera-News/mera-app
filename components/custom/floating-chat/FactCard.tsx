// FactCard — presentational card summarizing a persona mutation (fact saved /
// deleted / config updated) produced by a tool call. No delete/undo behavior
// yet — display only.

import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import { Text } from '@/components/ui/text';
import { MaterialIcons } from '@expo/vector-icons';
import { DECORATIVE_ICON_A11Y } from '@/components/custom/decorative-icon';
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useTranslation } from 'react-i18next';
import type { FactCardAction, PendingDelete } from './types';
import { themedStyles, useColors } from '@/lib/theme/tokens';
import { chatCardStyles } from './card-style';
import { appearIn } from '@/components/ui/appear/presets';



export interface FactCardProps {
  action: FactCardAction;
  statements: string[];
  /** A live pending removal: Remove and Keep act on exactly these facts. */
  pendingDelete?: PendingDelete;
}

const ICON_BY_ACTION: Record<FactCardAction, keyof typeof MaterialIcons.glyphMap> = {
  saved: 'check-circle',
  deleted: 'delete',
  deletePending: 'delete-outline',
  deleteKept: 'undo',
  updated: 'tune',
  followed: 'bookmark-added',
};

const TITLE_KEY_BY_ACTION = {
  saved: 'floatingChat.factSavedTitle',
  deleted: 'floatingChat.factDeletedTitle',
  deletePending: 'floatingChat.factDeletePendingTitle',
  deleteKept: 'floatingChat.factDeleteKept',
  updated: 'floatingChat.factUpdatedTitle',
  followed: 'floatingChat.factFollowedTitle',
} as const satisfies Record<FactCardAction, string>;

const FactCard: React.FC<FactCardProps> = ({ action, statements, pendingDelete }) => {
  const styles = useStyles();
  const colors = useColors();
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);

  const answer = (choice: 'remove' | 'keep') => async () => {
    if (!pendingDelete || busy) return;
    setBusy(true);
    try {
      // LAZY: the action reaches the database, which must stay out of every
      // suite that renders this card.
      const { confirmPendingDelete } =
        require('./fact-choice-actions') as typeof import('./fact-choice-actions');
      await confirmPendingDelete(pendingDelete, choice);
    } finally {
      setBusy(false);
    }
  };

  // Keep answered the card: one quiet line, nothing else.
  if (action === 'deleteKept') {
    return (
      <Text size="sm" style={styles.keptLine} testID="fact-delete-kept">
        {t(TITLE_KEY_BY_ACTION.deleteKept)}
      </Text>
    );
  }

  return (
    <Animated.View entering={appearIn()} style={styles.card}>
      <View style={styles.headerRow}>
        <MaterialIcons {...DECORATIVE_ICON_A11Y} name={ICON_BY_ACTION[action]} size={18} color={colors.ink2} />
        <Text size="sm" bold style={styles.title}>
          {t(TITLE_KEY_BY_ACTION[action])}
        </Text>
      </View>
      {statements.length > 0 && (
        <View style={styles.statements}>
          {statements.map((statement, idx) => (
            <View key={`${idx}-${statement}`} style={styles.statementRow}>
              <View style={styles.dot} />
              {/* Fact statements are English BY DESIGN — the agent's LANGUAGE
                  rule keeps them English even when it is talking Hindi — so
                  this card is where a Hindi reader would otherwise meet raw
                  English. Display only: the statement was already written to
                  the DB by the tool call that produced this card, and nothing
                  reads back from here. */}
              <TranslatableDynamic
                text={statement}
                size="sm"
                style={styles.statementText}
              />
            </View>
          ))}
        </View>
      )}
      {pendingDelete && (
        <View style={styles.buttonStack}>
          <Pressable
            testID="fact-delete-remove"
            onPress={answer('remove')}
            disabled={busy}
            accessibilityRole="button"
            accessibilityState={{ disabled: busy }}
            accessibilityLabel={t('floatingChat.factDeleteRemove')}
            style={[styles.button, styles.tapTarget, busy ? styles.buttonDisabled : styles.buttonDestructive]}
          >
            <Text style={[styles.buttonLabel, busy ? styles.disabledLabel : styles.destructiveLabel]}>
              {t('floatingChat.factDeleteRemove')}
            </Text>
          </Pressable>
          <Pressable
            testID="fact-delete-keep"
            onPress={answer('keep')}
            disabled={busy}
            accessibilityRole="button"
            accessibilityState={{ disabled: busy }}
            accessibilityLabel={t('floatingChat.factDeleteKeep')}
            style={styles.keepButton}
          >
            <Text size="sm" style={styles.keepText}>
              {t('floatingChat.factDeleteKeep')}
            </Text>
          </Pressable>
        </View>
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
    gap: 8,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: {
    color: c.accentText,
  },
  statements: {
    gap: 4,
  },
  statementRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
  },
  dot: {
    width: 4,
    height: 4,
    borderRadius: 2,
    backgroundColor: c.accent,
    marginTop: 8,
  },
  statementText: {
    flex: 1,
    color: c.ink2,
  },
  buttonStack: { gap: 4, marginTop: 4 },
  tapTarget: { minHeight: 44 },
  removeText: { color: c.negative },
  keepButton: { minHeight: 44, alignSelf: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  keepText: { color: c.ink },
  keptLine: { color: c.ink3, paddingHorizontal: 4 },
}));

export default FactCard;
