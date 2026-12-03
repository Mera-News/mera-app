// The follow ask page (boards 53, 55): "I want to follow ___", in two stages.
//   PICK      an empty blank shows the cycling story examples (ChatSample). As the reader types (from 3
//             characters, about 500 ms after the last key; Return at once) the matches take their place:
//             Mera's versions, then "(as I wrote it)", with a placeholder while they load.
//   PICKED    a tap fills the blank and turns Continue on. No topics line or chip: a story tracks one
//             topic, its own words, which the blank already shows (owner).
// Nothing is saved until Continue, which follows the story and moves to its news page. Editing the blank
// in PICKED, or Back, returns to PICK with the words kept; there is nothing to undo.
// A later visit (this page's slot holds a story) opens on PICKED. Editing it replaces it on the next
// Continue; the old follow goes only then, so leaving mid-edit keeps it.
import React, { useCallback, useMemo, useState } from 'react';
import { Keyboard, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import ChatSample from '@/components/custom/floating-chat/ChatSample';
import logger from '@/lib/logger';
import { useColors } from '@/lib/theme/tokens';
import { toastManager } from '@/lib/toast-manager';

import { useCloseOnBack } from '../flow/back';
import { useContinue } from '../flow/continue';
import { countryEnglish } from '../flow/country-name';
import { lookupFollowCache, storeFollowCache } from '../flow/follow-cache';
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
import PickList, { MATCH_MIN_CHARS, MATCH_PAUSE_MS, type PickRowItem } from '../parts/PickList';

type Stage = 'pick' | 'picked';
type Choice = { label: string; search: string };

const norm = (s: string) => s.trim().toLowerCase();

export default function FollowStep({ counts, nth = 1, onDone, newsSettled = true }: StepProps) {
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
  const [stage, setStage] = useState<Stage>(later ? 'picked' : 'pick');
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
  // Continuing a cached query ("bad" -> "bad bunny") reuses its still-matching rows and
  // asks nothing; only a new direction reaches the model.
  const cacheHit = useMemo(() => (matching ? lookupFollowCache(text) : null), [matching, text]);
  const runWithCache = useCallback(
    async (input: Parameters<typeof completeFollow>[0], opts: Parameters<typeof completeFollow>[1]) => {
      const result = await completeFollow(input, opts);
      if (result) storeFollowCache(input.typed, result.filter((r) => !r.own));
      return result;
    },
    [],
  );
  const completions = useOnboardingSuggest(runWithCache, cacheHit ? null : completeInput, {
    minChars: MATCH_MIN_CHARS,
    debounceMs: now === text ? 0 : MATCH_PAUSE_MS,
  });

  const persist = async (choice: Choice) => {
    if (saving) return;
    setSaving(true);
    try {
      const result = await followOnboardingStory({ label: choice.label, searchText: choice.search });
      if (result === 'skipped') throw new Error('follow skipped');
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

  const pick = (choice: Choice) => {
    Keyboard.dismiss();
    setTyped(choice.label);
    setChosen(choice);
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
  useContinue({
    enabled: stage === 'picked' && (keepSaved ? !!answer : !!chosen) && !saving && newsSettled,
    onPress: () => void save(),
  });

  // Mera's rows, shortest first, never the reader's own words (that row is below).
  const meraRows: FollowSuggestion[] = (cacheHit ?? (completions.data ?? []).filter((r) => !r.own))
    .slice()
    .sort((a, b) => a.label.length - b.label.length);
  const loading = cacheHit ? false : completions.loading;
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
      label: text,
      onPress: () => pick({ label: text, search: text }),
      testID: 'onboarding-follow-pick-own',
    },
  ];

  return (
    <View style={styles.root} testID="onboarding-follow">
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
          loading={loading}
          testID="onboarding-follow-pick"
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 18 },
});
