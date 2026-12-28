// The app's Follow a story sheet: "I want to follow ___".
//   PICK      an empty blank has a line that explains under it, then today's hottest stories as rows to tap
//             (flow/hot-topics.ts; the stories of the year when Mera has none). As the reader types (from 3 characters, about 500 ms after the
//             last key; Return at once) the matches take their place: a placeholder while Mera writes, then
//             the reader's own words first and Mera's versions shortest first. The own row appears only once
//             Mera's answer (or its failure) is in. When Mera has a row with the same words, that row takes
//             the own row's place on top. A single match is nothing to pick: it is hidden while the
//             keyboard is up and its tick follows it; a keyboard closed without the tick shows the row. One or two characters show nothing under the blank.
//   PICKED    a tap follows the story at once, and the blank gives way to "Following <story>" with the
//             story's news (SheetFollowed). The sheet's Cancel unfollows it and goes back to the rows the
//             pick came from, with the words as they were.
// With `closeOnFollow` (setup) there is no PICKED page: a saved or already followed pick calls `onDone`.
import React, { useRef, useState } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import SheetAlreadyFollowing from '@/components/custom/sheets/SheetAlreadyFollowing';
import SheetFollowed from '@/components/custom/sheets/SheetFollowed';
import logger from '@/lib/logger';
import { toastManager } from '@/lib/toast-manager';

import { useCloseOnBack } from '../flow/back';
import { useContinue } from '../flow/continue';
import { followOnboardingStory, unfollowOnboardingStory, useStoredFollows } from '../flow/deps';
import type { StepProps } from '../flow/step-props';
import { useFollowRows, type FollowChoice as Choice } from '../flow/use-follow-rows';
import BlankSentence, { SentenceHint } from '../parts/BlankSentence';
import PickList from '../parts/PickList';

type Stage = 'pick' | 'picked';

type FollowStepProps = Pick<StepProps, 'counts' | 'onDone' | 'hotTopics'> & {
  /** Focus the blank at once (the article sheet's "Something else?" opens this step). */
  autoFocus?: boolean;
  closeOnFollow?: boolean;
};

export default function FollowStep({ counts, onDone, hotTopics, autoFocus, closeOnFollow }: FollowStepProps) {
  const { t } = useTranslation();
  const stored = useStoredFollows();
  const [stage, setStage] = useState<Stage>('pick');
  // null until the reader types.
  const [typed, setTyped] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Choice | null>(null);
  const [saving, setSaving] = useState(false);
  // Whether the pick made a new follow or found one already there.
  const [outcome, setOutcome] = useState<'followed' | 'already' | null>(null);

  const value = typed ?? '';

  const persist = async (choice: Choice) => {
    if (saving) return;
    setSaving(true);
    try {
      const result = await followOnboardingStory({ label: choice.label, searchText: choice.search });
      if (result === 'skipped') throw new Error('follow skipped');
      setOutcome(result);
      if (closeOnFollow) onDone();
    } catch (error) {
      logger.warn('[sheets] follow not saved', { error: String(error) });
      toastManager.showError(t('onboarding.v2.follow.saveFailed'), '');
      // Revert the pick so the reader can choose again.
      setStage('pick');
      setChosen(null);
      setTyped(null);
    } finally {
      setSaving(false);
    }
  };

  // The words before a pick, so the sheet's Cancel returns to the rows the pick came from.
  const typedBeforePick = useRef<string | null>(null);
  const pick = (choice: Choice) => {
    Keyboard.dismiss();
    typedBeforePick.current = typed;
    setTyped(choice.label);
    setChosen(choice);
    setOutcome(null);
    setStage('picked');
    // Save on pick so the story's news can show.
    void persist(choice);
  };
  useCloseOnBack(stage !== 'pick', () => setStage('pick'));

  const ready = !closeOnFollow && stage === 'picked' && !!chosen && !saving;
  // The sheet's Cancel: one step back, so the follow just made goes too (a story followed before stays).
  const cancel = async () => {
    if (!chosen) return;
    if (outcome === 'followed') await unfollowOnboardingStory(chosen.search).catch((error: unknown) =>
      logger.warn('[sheets] cancelled follow not removed', { error: String(error) }),
    );
    setChosen(null);
    setOutcome(null);
    setTyped(typedBeforePick.current);
    setStage('pick');
  };
  useContinue(
    ready
      ? {
          enabled: true,
          onPress: onDone,
          onCancel: () => void cancel(),
          keepForSearch: outcome === 'followed' ? chosen.search : undefined,
        }
      : null,
  );

  const rows = useFollowRows({ country: counts.country, value, open: stage === 'pick', stored, hotTopics, onPick: pick });

  if (!closeOnFollow && stage === 'picked' && chosen && !saving) {
    return outcome === 'already' ? (
      <SheetAlreadyFollowing search={chosen.search} testID="sheet-follow-already" />
    ) : (
      <SheetFollowed label={chosen.label} search={chosen.search} testID="sheet-follow-followed" />
    );
  }

  return (
    <View style={styles.root} testID="onboarding-follow">
      <BlankSentence
        template={t('onboarding.v2.follow.sentence')}
        value={value}
        onChangeText={(next) => {
          setTyped(next);
          rows.edited();
          if (chosen && next !== chosen.label) setChosen(null);
          if (stage !== 'pick') setStage('pick');
        }}
        fieldLabel={t('onboarding.v2.follow.field')}
        returnKeyType="done"
        autoFocus={autoFocus}
        onSubmitEditing={rows.submit}
        ready={rows.ready}
        testID="onboarding-follow-field"
      />
      {/* Under the blank, not over it: it goes as the reader types, and the field must not move. */}
      {stage === 'pick' && !value.trim() ? (
        <>
          <SentenceHint>{t('onboarding.v2.follow.hint')}</SentenceHint>
          <PickList rows={rows.hotRows} loading={!!hotTopics?.loading} testID="onboarding-follow-hot" />
        </>
      ) : null}
      {rows.matching ? (
        <PickList
          line={t('onboarding.v2.follow.pickOne')}
          lineHidden={rows.rows.length < 2 && !rows.loading}
          rows={rows.rows}
          loading={rows.loading}
          testID="onboarding-follow-pick"
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 18 },
});
