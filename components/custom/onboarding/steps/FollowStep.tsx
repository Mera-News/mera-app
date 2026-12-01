// The follow ask page (boards 53, 55): "I want to follow ___", in three stages.
//   PICK      an empty blank shows the cycling story examples (ChatSample). As the reader types (from 3
//             characters, about 500 ms after the last key; Return at once) the matches take their place:
//             Mera's versions, then "(as I wrote it)", with a placeholder while they load.
//   THINKING  a tap fills the blank; Mera's mark shows briefly (a story tracks one topic, nothing to make).
//   TOPICS    "Mera will track these" with the story's one topic, and Continue on.
// Nothing is saved until Continue, which follows the story and moves to its news page. Editing the blank
// in TOPICS, or Back, returns to PICK with the words kept; there is nothing to undo.
// A later visit (this page's slot holds a story) opens on TOPICS. Editing it replaces it on the next
// Continue; the old follow goes only then, so leaving mid-edit keeps it.
import React, { useMemo, useState } from 'react';
import { Keyboard, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import ChatSample from '@/components/custom/floating-chat/ChatSample';
import logger from '@/lib/logger';
import { useColors } from '@/lib/theme/tokens';
import { toastManager } from '@/lib/toast-manager';

import { useCloseOnBack } from '../flow/back';
import { useContinue } from '../flow/continue';
import { countryEnglish } from '../flow/country-name';
import {
  completeFollow,
  followOnboardingStory,
  followedStoryId,
  unfollowOnboardingStory,
  useOnboardingSuggest,
  usePickSlots,
  useStoredFollows,
  writeSlot,
  type FollowSuggestion,
} from '../flow/deps';
import { useOnboardingDirection } from '../flow/direction';
import type { StepProps } from '../flow/step-props';
import BlankSentence from '../parts/BlankSentence';
import Chips from '../parts/Chips';
import PickList, { MATCH_MIN_CHARS, MATCH_PAUSE_MS, type PickRowItem } from '../parts/PickList';
import ThinkingMark, { useThinkingDone, useThinkingFrame } from '../parts/ThinkingMark';

type Stage = 'pick' | 'thinking' | 'topics';
type Choice = { label: string; search: string };

const norm = (s: string) => s.trim().toLowerCase();

export default function FollowStep({ counts, nth = 1, onDone }: StepProps) {
  const { t } = useTranslation();
  const colors = useColors();
  const dir = useOnboardingDirection();
  const code = counts.country ?? '';
  const country = useMemo(() => (code ? { code, name: countryEnglish(code) } : null), [code]);
  const stored = useStoredFollows();
  const slot = nth === 2 ? 'follow2' : 'follow1';
  const held = usePickSlots()[slot];
  // Decided when the page opens: the live count rises with this page's own save.
  const [later] = useState(() => counts.follows >= nth);
  // The story this page saved; save order only when no page recorded one (an older install).
  const answer = later ? (stored.find((s) => s.id === held) ?? (held ? undefined : stored[nth - 1])) : undefined;
  const [stage, setStage] = useState<Stage>(later ? 'topics' : 'pick');
  // null until the reader types: a later visit shows its saved story meanwhile.
  const [typed, setTyped] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Choice | null>(null);
  const [saving, setSaving] = useState(false);

  const value = typed ?? answer?.label ?? '';
  const text = value.trim();
  const keepSaved = later && typed === null;
  const matching = stage === 'pick' && text.length >= 2;

  // As you type: about 500 ms after the last key, from 3 characters; Return asks at once. A newer ask
  // cancels the one in flight, so only the latest answer shows.
  const [now, setNow] = useState<string | null>(null);
  const pickedKey = stored.map((p) => p.search ?? p.label).join('\n');
  const completeInput = useMemo(
    () => (country && matching ? { typed: text, country, picked: pickedKey ? pickedKey.split('\n') : [] } : null),
    [country, matching, text, pickedKey],
  );
  const completions = useOnboardingSuggest(completeFollow, completeInput, {
    minChars: MATCH_MIN_CHARS,
    debounceMs: now === text ? 0 : MATCH_PAUSE_MS,
  });

  const pick = (choice: Choice) => {
    Keyboard.dismiss();
    setTyped(choice.label);
    setChosen(choice);
    setStage('thinking');
  };
  const thinkingDone = useThinkingDone(stage === 'thinking', true);
  if (thinkingDone && stage === 'thinking') setStage('topics');
  useCloseOnBack(!keepSaved && stage !== 'pick', () => setStage('pick'));

  const save = async () => {
    if (keepSaved) return onDone();
    if (!chosen || saving) return;
    setSaving(true);
    try {
      const result = await followOnboardingStory({ label: chosen.label, searchText: chosen.search });
      if (result === 'skipped') throw new Error('follow skipped');
      const id = await followedStoryId(chosen.search);
      if (id) await writeSlot(slot, id);
      // An edited later visit: the old story goes now that its replacement exists (a re-pick keeps it).
      if (answer && norm(answer.search ?? answer.label) !== norm(chosen.search)) {
        await unfollowOnboardingStory(answer.search ?? answer.label).catch((error: unknown) =>
          logger.warn('[onboarding] replaced follow not removed', { error: String(error) }),
        );
      }
      onDone();
    } catch (error) {
      logger.warn('[onboarding] follow not saved', { error: String(error) });
      toastManager.showError(t('onboarding.v2.follow.saveFailed'), '');
    } finally {
      setSaving(false);
    }
  };
  useContinue({ enabled: stage === 'topics' && (keepSaved ? !!answer : !!chosen) && !saving, onPress: () => void save() });
  const frame = useThinkingFrame(stage === 'thinking');

  const meraRows: FollowSuggestion[] = (completions.data ?? []).filter((r) => !r.own);
  const rows: PickRowItem[] = [
    ...meraRows.map((r, i) => ({
      key: `mera-${i}`,
      label: r.label,
      fromMera: true,
      onPress: () => pick({ label: r.label, search: r.search }),
      testID: `onboarding-follow-pick-${i}`,
    })),
    {
      key: 'own',
      label: t('onboarding.v2.options.asWritten', { text }),
      onPress: () => pick({ label: text, search: text }),
      testID: 'onboarding-follow-pick-own',
    },
  ];
  // A followed story tracks one topic, its search text.
  const topic = keepSaved ? (answer?.search ?? answer?.label) : chosen?.search;

  return (
    <View style={[styles.root, frame]} testID="onboarding-follow">
      <BlankSentence
        template={t('onboarding.v2.follow.sentence')}
        value={value}
        onChangeText={(next) => {
          setTyped(next);
          if (chosen && next !== chosen.label) setChosen(null);
          if (stage !== 'pick') setStage('pick');
        }}
        fieldLabel={t('onboarding.v2.follow.field')}
        returnKeyType="done"
        onSubmitEditing={() => {
          setNow(text);
          Keyboard.dismiss();
        }}
        testID="onboarding-follow-field"
      />
      {/* What people follow, cycling, so a reader sees what kinds of things they can follow (owner). */}
      {stage === 'pick' && !text ? <ChatSample kind="stories" /> : null}
      {matching ? (
        <PickList
          line={t('onboarding.v2.follow.pickOne')}
          rows={rows}
          pending={completions.loading && meraRows.length === 0 ? 3 : 0}
          testID="onboarding-follow-pick"
        />
      ) : null}
      {stage === 'topics' && topic ? (
        <View style={styles.topics}>
          <Text style={[styles.faint, { color: colors.ink3 }, dir.text]}>{t('onboarding.v2.topics.line')}</Text>
          <Chips items={[{ key: 'topic', label: topic }]} testID="onboarding-topics" />
        </View>
      ) : null}
      {stage === 'thinking' ? <ThinkingMark /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 18 },
  topics: { gap: 12, paddingTop: 8 },
  faint: { fontSize: 14, lineHeight: 20 },
});
