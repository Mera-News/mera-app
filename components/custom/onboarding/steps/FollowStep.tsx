// The follow ask page (boards 53, 55): "I want to follow ___", in three stages.
//   PICK      empty blank: the cycling story examples (ChatSample); 2+ characters: a dropdown card over them with Mera's
//             versions and "(as I wrote it)" last. One tap picks, no Continue.
//   THINKING  the follow is saved at once (its feed sync starts with it) and Mera's mark sits over the page
//             for at least 800 ms.
//   TOPICS    the blank read-only, what Mera tracks as a chip, and Continue.
// Back in THINKING or TOPICS undoes the follow and returns to PICK with the typed text. A later visit (the
// nth follow already exists) opens on TOPICS; Back there leaves the page and undoes nothing.
// A followed story tracks one topic, its search text; the chip list is a plain array so that can grow.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import logger from '@/lib/logger';
import { toastManager } from '@/lib/toast-manager';
import ChatSample from '@/components/custom/floating-chat/ChatSample';
import { useColors } from '@/lib/theme/tokens';

import { useCloseOnBack } from '../flow/back';
import { useContinue } from '../flow/continue';
import { countryEnglish } from '../flow/country-name';
import {
  completeFollow,
  followOnboardingStory,
  unfollowOnboardingStory,
  useOnboardingSuggest,
  useStoredFollows,
  type FollowSuggestion,
  type StoredFollow,
} from '../flow/deps';
import { useOnboardingDirection } from '../flow/direction';
import type { StepProps } from '../flow/step-props';
import BlankSentence from '../parts/BlankSentence';
import Chips from '../parts/Chips';
import PickList, { type PickRowItem } from '../parts/PickList';
import ThinkingMark, { useThinkingDone, useThinkingFrame } from '../parts/ThinkingMark';

type Stage = 'pick' | 'thinking' | 'topics';

export default function FollowStep({ counts, news, nth = 1, onDone }: StepProps) {
  const { t } = useTranslation();
  const colors = useColors();
  const dir = useOnboardingDirection();
  const code = counts.country ?? '';
  const country = useMemo(() => (code ? { code, name: countryEnglish(code) } : null), [code]);
  const stored = useStoredFollows();
  // Decided when the page opens: the live count rises with this page's own save.
  const [later, setLater] = useState(() => counts.follows >= nth);
  // A saved follow edited on a later visit: it goes only when the new one is confirmed with Continue.
  const [replacing, setReplacing] = useState<StoredFollow | null>(null);
  const [stage, setStage] = useState<Stage>(later ? 'topics' : 'pick');
  const [typed, setTyped] = useState('');
  const [picked, setPicked] = useState<{ label: string; search: string } | null>(null);
  const [saved, setSaved] = useState(false);
  const [cardHeight, setCardHeight] = useState(0);
  const run = useRef(0);
  // Whether this visit's save made the follow (a repeat of an earlier follow is not ours to undo).
  const created = useRef(false);


  const text = typed.trim();
  const pickedKey = stored.map((p) => p.search ?? p.label).join('\n');
  const completeInput = useMemo(
    () =>
      country && text.length >= 2 && stage === 'pick'
        ? { typed: text, country, picked: pickedKey ? pickedKey.split('\n') : [] }
        : null,
    [country, text, pickedKey, stage],
  );
  const completions = useOnboardingSuggest(completeFollow, completeInput, { minChars: 2 });

  const choose = async (label: string, search: string) => {
    Keyboard.dismiss();
    const token = ++run.current;
    created.current = false;
    setPicked({ label, search });
    setSaved(false);
    setStage('thinking');
    try {
      const result = await followOnboardingStory({ label, searchText: search });
      if (result === 'skipped') throw new Error('follow skipped');
      if (token !== run.current) {
        // Back came first: take the follow back once it exists.
        if (result === 'followed') await unfollowOnboardingStory(search);
        return;
      }
      created.current = result === 'followed';
      setSaved(true);
    } catch (error) {
      logger.warn('[onboarding] follow not saved', { error: String(error) });
      if (token !== run.current) return;
      toastManager.showError(t('onboarding.v2.follow.saveFailed'), '');
      setStage('pick');
    }
  };

  const undo = () => {
    run.current++;
    const search = picked?.search;
    const own = created.current;
    created.current = false;
    setSaved(false);
    setStage('pick');
    if (own && search) {
      void unfollowOnboardingStory(search).catch((error: unknown) =>
        logger.warn('[onboarding] follow not undone', { error: String(error) }),
      );
    }
  };
  useCloseOnBack(!later && stage !== 'pick', undo);

  const thinkingDone = useThinkingDone(stage === 'thinking', saved);
  useEffect(() => {
    if (thinkingDone) setStage('topics');
  }, [thinkingDone]);
  const confirm = async () => {
    const old = replacing;
    setReplacing(null);
    // A re-pick of the same story keeps it.
    if (old && picked && (old.search ?? old.label).trim().toLowerCase() !== picked.search.trim().toLowerCase()) {
      await unfollowOnboardingStory(old.search ?? old.label).catch((error: unknown) =>
        logger.warn('[onboarding] replaced follow not removed', { error: String(error) }),
      );
    }
    onDone();
  };
  useContinue(stage === 'topics' ? { enabled: true, onPress: () => void confirm() } : null);
  const frame = useThinkingFrame(stage === 'thinking');

  // The dropdown: Mera's rows first (not her copy of the typed row), the reader's words last.
  const dropdown = stage === 'pick' && text.length >= 2;
  const meraRows: FollowSuggestion[] = (completions.data ?? []).filter((r) => !r.own);
  const rows: PickRowItem[] = [
    ...meraRows.map((r, i) => ({
      key: `mera-${i}`,
      label: r.label,
      fromMera: true,
      onPress: () => void choose(r.label, r.search),
      testID: `onboarding-follow-pick-${i}`,
    })),
    {
      key: 'own',
      label: t('onboarding.v2.options.asWritten', { text }),
      onPress: () => void choose(text, text),
      testID: 'onboarding-follow-pick-own',
    },
  ];

  const answer = later ? stored[nth - 1] : null;
  const shown = stage === 'pick' ? typed : later ? (answer?.label ?? '') : (picked?.label ?? '');
  const topics = later
    ? answer
      ? [answer.search ?? answer.label]
      : []
    : picked
      ? [picked.search]
      : [];

  return (
    <View style={[styles.root, frame]} testID="onboarding-follow">
      <BlankSentence
        template={t('onboarding.v2.follow.sentence')}
        value={shown}
        onChangeText={setTyped}
        // The picked story stays editable. Before Continue a tap undoes the follow, as Back does; a saved
        // one (a later visit) stays until its replacement is confirmed with Continue.
        editable={stage === 'pick' || stage === 'topics'}
        onFocus={() => {
          if (stage !== 'topics') return;
          if (later) {
            setReplacing(answer ?? null);
            setTyped(answer?.label ?? '');
            setLater(false);
            setStage('pick');
            return;
          }
          setTyped(picked?.label ?? typed);
          undo();
        }}
        fieldLabel={t('onboarding.v2.follow.field')}
        returnKeyType="done"
        onSubmitEditing={Keyboard.dismiss}
        testID="onboarding-follow-field"
      />
      {/* What people follow, cycling, so a reader sees what kinds of things they can follow (owner). */}
      {stage === 'pick' && !text ? <ChatSample kind="stories" /> : null}
      {stage === 'pick' ? (
        <View style={dropdown ? { minHeight: cardHeight + 4 } : undefined}>
          {dropdown ? (
            <PickList
              variant="floating"
              line={t('onboarding.v2.follow.pickOne')}
              rows={rows}
              pending={completions.loading && meraRows.length === 0 ? 3 : 0}
              onHeight={setCardHeight}
              testID="onboarding-follow-pick"
            />
          ) : null}
        </View>
      ) : null}
      {stage === 'topics' ? (
        <View style={styles.topics}>
          <Text style={[styles.faint, { color: colors.ink3 }, dir.text]}>
            {t('onboarding.v2.topics.line')}
          </Text>
          <Chips
            items={topics.map((label, i) => ({ key: `topic-${i}`, label }))}
            testID="onboarding-topics"
          />
        </View>
      ) : null}
      {stage === 'thinking' ? <ThinkingMark /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 18 },
  block: { gap: 10, paddingTop: 28 },
  topics: { gap: 12, paddingTop: 8 },
  faint: { fontSize: 14, lineHeight: 20 },
});
