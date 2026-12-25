// The follow ask page (boards 53, 55): "I want to follow ___", in two stages.
//   PICK      an empty blank shows today's hottest stories as rows to tap (flow/hot-topics.ts; the vetted
//             examples when Mera has none). As the reader types (from 3 characters, about 500 ms after the
//             last key; Return at once) the matches take their place: a placeholder while Mera writes, then
//             the reader's own words first and Mera's versions shortest first. The own row appears only once
//             Mera's answer (or its failure) is in. When Mera has a row with the same words, that row takes
//             the own row's place on top. A single match is nothing to pick: it is hidden while the
//             keyboard is up and its tick follows it; a keyboard closed without the tick shows the row. One or two characters show nothing under the blank.
//   PICKED    a tap fills the blank and follows the story at once, so its news shows inline; Continue
//             appears only once that news is on screen (newsSettled). No topics line or chip: a story tracks
//             one topic, its own words, which the blank already shows (owner).
// Editing the blank in PICKED, or Back, returns to PICK with the words kept; the story already followed stays.
// A later visit (this page's slot holds a story) opens on PICKED. A new pick there follows the new story and
// unfollows the old one as soon as the new one is saved.
// The app's Follow a story sheet hosts this page too (`host="sheet"`): no page slot, never a later visit,
// and once the pick is saved the blank gives way to "Following <story>" with the story's news (SheetFollowed);
// the sheet's Cancel unfollows it and goes back to the rows the pick came from, with the words as they were.
import React, { useRef, useState } from 'react';
import { Keyboard, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import SheetAlreadyFollowing from '@/components/custom/sheets/SheetAlreadyFollowing';
import SheetFollowed from '@/components/custom/sheets/SheetFollowed';
import logger from '@/lib/logger';
import { toastManager } from '@/lib/toast-manager';

import { useCloseOnBack } from '../flow/back';
import { useContinue } from '../flow/continue';
import {
  followOnboardingStory,
  followedStoryId,
  unfollowOnboardingStory,
  usePickSlots,
  useStoredFollows,
  writeSlot,
} from '../flow/deps';
import type { StepProps } from '../flow/step-props';
import { useFollowRows, type FollowChoice as Choice } from '../flow/use-follow-rows';
import BlankSentence from '../parts/BlankSentence';
import PickList from '../parts/PickList';

type Stage = 'pick' | 'picked';

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

// The onboarding flow passes every StepProps; the sheet only these.
type FollowStepProps = Pick<StepProps, 'counts' | 'onDone'> & Partial<StepProps> & {
  host?: 'onboarding' | 'sheet';
  /** Focus the blank at once (the article sheet's "Something else?" opens this step). */
  autoFocus?: boolean;
};

export default function FollowStep({ counts, nth = 1, onDone, newsSettled = true, hotTopics, host = 'onboarding', autoFocus }: FollowStepProps) {
  const inSheet = host === 'sheet';
  const { t } = useTranslation();
  const stored = useStoredFollows();
  const slot = nth === 2 ? 'follow2' : 'follow1';
  const held = usePickSlots()[slot];
  // Decided when the page opens: the live count rises with this page's own save.
  const [later] = useState(() => !inSheet && counts.follows >= nth);
  // The story this page saved; save order only when no page recorded one (an older install).
  const answer = later ? (stored.find((s) => s.id === held) ?? (held ? undefined : stored[nth - 1])) : undefined;
  const [stage, setStage] = useState<Stage>(later ? 'picked' : 'pick');
  // "Let's add one more." only when an earlier page saved a follow: after a skipped first follow this page is the first.
  const [more] = useState(() => nth === 2 && counts.follows >= (later ? 2 : 1));
  // null until the reader types: a later visit shows its saved story meanwhile.
  const [typed, setTyped] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Choice | null>(null);
  const [saving, setSaving] = useState(false);
  // The sheet only: whether the pick made a new follow or found one already there.
  const [outcome, setOutcome] = useState<'followed' | 'already' | null>(null);

  const value = typed ?? answer?.label ?? '';
  const keepSaved = later && typed === null;

  const persist = async (choice: Choice) => {
    if (saving) return;
    setSaving(true);
    try {
      const result = await followOnboardingStory({ label: choice.label, searchText: choice.search });
      if (result === 'skipped') throw new Error('follow skipped');
      if (inSheet) return setOutcome(result);
      const id = await followedStoryId(choice.search);
      if (id) await writeSlot(slot, id);
      // An edited later visit: the old story goes now that its replacement exists (a re-pick keeps it).
      if (answer && norm(answer.search ?? answer.label) !== norm(choice.search)) {
        await unfollowOnboardingStory(answer.search ?? answer.label).catch((error: unknown) =>
          logger.warn('[onboarding] replaced follow not removed', { error: String(error) }),
        );
      }
    } catch (error) {
      logger.warn('[onboarding] follow not saved', { error: String(error) });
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
    // Save on pick so the inline news shows; Continue advances.
    void persist(choice);
  };
  useCloseOnBack(!keepSaved && stage !== 'pick', () => setStage('pick'));

  const save = async () => {
    if (keepSaved) return onDone();
    if (!chosen || saving) return;
    onDone();
  };
  // Hidden, not greyed, until the pick's news is on screen (owner).
  const ready = stage === 'picked' && (keepSaved ? !!answer : !!chosen) && !saving && newsSettled;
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
          onPress: () => void save(),
          ...(inSheet ? { onCancel: () => void cancel(), keepForSearch: outcome === 'followed' ? chosen?.search : undefined } : {}),
        }
      : null,
  );

  const rows = useFollowRows({ country: counts.country, value, open: stage === 'pick', stored, hotTopics, onPick: pick });

  if (inSheet && stage === 'picked' && chosen && !saving && outcome === 'already') {
    return <SheetAlreadyFollowing search={chosen.search} testID="sheet-follow-already" />;
  }
  if (inSheet && stage === 'picked' && chosen && !saving) {
    return <SheetFollowed label={chosen.label} search={chosen.search} testID="sheet-follow-followed" />;
  }

  return (
    <View style={styles.root} testID="onboarding-follow">
      <BlankSentence
        // The second follow opens with "Let's add one more." (owner), unless the first was skipped.
        template={t(more ? 'onboarding.v2.follow.sentenceMore' : 'onboarding.v2.follow.sentence')}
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
        testID="onboarding-follow-field"
      />
      {stage === 'pick' && !value.trim() ? (
        <PickList rows={rows.hotRows} loading={!!hotTopics?.loading} testID="onboarding-follow-hot" />
      ) : null}
      {rows.showMatches ? (
        <PickList
          line={rows.rows.length > 1 ? t('onboarding.v2.follow.pickOne') : undefined}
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
