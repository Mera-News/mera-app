// The fact ask page (boards 57, 59): "I ___", in three stages.
//   PICK      empty blank: six idea chips. Typing shows nothing until the keyboard closes; then Mera's
//             versions (cleanFact, asked once per changed text) show inline, "(as I wrote it)" last.
//             One tap on a chip or row picks, no Continue.
//   THINKING  the fact is saved at once (its topic generation and the feed sync start with it) and Mera's
//             mark sits over the page for at least 800 ms and until the topics are ready.
//   TOPICS    the blank read-only, the fact's active topics as chips (no edit), and Continue.
// Back in THINKING or TOPICS deletes the fact and returns to PICK with the typed text. A later visit (the
// nth fact already exists) opens on TOPICS; Back there leaves the page and deletes nothing.
// Stored statements are English, as matching runs in English: an idea chip saves its English sentence and
// shows the reader's language; "(as I wrote it)" stores the sentence exactly as shown.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import logger from '@/lib/logger';
import { useAppLanguage } from '@/lib/stores/app-language-store';
import ChatSample from '@/components/custom/floating-chat/ChatSample';
import { useColors } from '@/lib/theme/tokens';
import { toastManager } from '@/lib/toast-manager';

import { useCloseOnBack } from '../flow/back';
import { useContinue } from '../flow/continue';
import { countryEnglish } from '../flow/country-name';
import {
  cleanFact,
  deleteFact,
  saveOnboardingFact,
  useFactTopicSuggestions,
  useOnboardingModelReach,
  useStoredFacts,
  type StoredFact,
  type FactVersion,
} from '../flow/deps';
import { useOnboardingDirection } from '../flow/direction';
import type { StepProps } from '../flow/step-props';
import BlankSentence, { BLANK_TOKEN } from '../parts/BlankSentence';
import Chips from '../parts/Chips';
import PickList, { type PickRowItem } from '../parts/PickList';
import ThinkingMark, { useThinkingDone, useThinkingFrame } from '../parts/ThinkingMark';

type Stage = 'pick' | 'thinking' | 'topics';
/** What one tap saves, and what the blank then shows. */
type Choice = { statement: string; skillId?: string; display: string };

/** The sentence with the reader's words in the blank: what "(as I wrote it)" stores. */
export function fillBlank(template: string, typed: string): string {
  return template.includes(BLANK_TOKEN)
    ? template.replace(BLANK_TOKEN, typed.trim())
    : `${template} ${typed.trim()}`;
}


export default function FactsStep({ counts, nth = 1, onDone }: StepProps) {
  const { t } = useTranslation();
  const colors = useColors();
  const dir = useOnboardingDirection();
  const language = useAppLanguage();
  const reach = useOnboardingModelReach();
  const code = counts.country ?? '';
  const modelCountry = useMemo(() => (code ? { code, name: countryEnglish(code) } : null), [code]);
  const stored = useStoredFacts();
  // Decided when the page opens: the live count rises with this page's own save.
  const [later, setLater] = useState(() => counts.facts >= nth);
  // A saved fact being edited on a later visit: it goes only when the new one is confirmed with Continue.
  const [replacing, setReplacing] = useState<StoredFact | null>(null);
  // The saved statement as the reader sees it (translated), to put back in the field when they edit it.
  const [shownAnswer, setShownAnswer] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage>(later ? 'topics' : 'pick');
  const [typed, setTyped] = useState('');
  const [choice, setChoice] = useState<Choice | null>(null);
  const [factId, setFactId] = useState<string | null>(null);
  const run = useRef(0);

  const factTemplate = t('onboarding.v2.facts.sentence');
  const answer = later ? stored[nth - 1] : null;
  const topics = useFactTopicSuggestions(later ? (answer?.id ?? null) : factId);

  // ── Mera's versions, asked once when the keyboard closes on changed text ──
  const [asked, setAsked] = useState<{
    text: string;
    versions: FactVersion[] | null;
    loading: boolean;
  } | null>(null);
  const lastAsked = useRef('');
  const abort = useRef<AbortController | null>(null);
  const typedRef = useRef(typed);
  typedRef.current = typed;
  const askMera = () => {
    const text = typedRef.current.trim();
    if (!text || text === lastAsked.current || stage !== 'pick') return;
    lastAsked.current = text;
    abort.current?.abort();
    if (reach === 'none' || !modelCountry) {
      setAsked({ text, versions: null, loading: false });
      return;
    }
    const controller = new AbortController();
    abort.current = controller;
    setAsked({ text, versions: null, loading: true });
    cleanFact({ typed: text, country: modelCountry }, { language, signal: controller.signal }).then(
      (versions) => !controller.signal.aborted && setAsked({ text, versions, loading: false }),
      () => !controller.signal.aborted && setAsked({ text, versions: null, loading: false }),
    );
  };
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidHide', askMera);
    return () => sub.remove();
  });
  useEffect(() => () => abort.current?.abort(), []);

  const choose = async (picked: Choice) => {
    Keyboard.dismiss();
    const token = ++run.current;
    setChoice(picked);
    setFactId(null);
    setStage('thinking');
    try {
      const { factId: id } = await saveOnboardingFact(
        picked.statement,
        picked.skillId ? { skillId: picked.skillId } : {},
      );
      if (token !== run.current) {
        // Back came first: take the fact back now that it exists.
        await deleteFact(id);
        return;
      }
      setFactId(id);
    } catch (error) {
      logger.warn('[onboarding] fact not saved', { error: String(error) });
      if (token !== run.current) return;
      toastManager.showError(t('onboarding.v2.facts.saveFailed'), '');
      setStage('pick');
    }
  };

  const undo = () => {
    run.current++;
    const id = factId;
    setFactId(null);
    setStage('pick');
    if (id) {
      void Promise.resolve(deleteFact(id)).catch((error: unknown) =>
        logger.warn('[onboarding] fact not undone', { error: String(error) }),
      );
    }
  };
  useCloseOnBack(!later && stage !== 'pick', undo);

  const thinkingDone = useThinkingDone(
    stage === 'thinking',
    factId !== null && topics.status !== 'loading',
  );
  useEffect(() => {
    if (thinkingDone) setStage('topics');
  }, [thinkingDone]);
  const confirm = async () => {
    const old = replacing;
    setReplacing(null);
    if (old && old.id !== factId) {
      await Promise.resolve(deleteFact(old.id)).catch((error: unknown) =>
        logger.warn('[onboarding] replaced fact not removed', { error: String(error) }),
      );
    }
    onDone();
  };
  useContinue(stage === 'topics' ? { enabled: true, onPress: () => void confirm() } : null);
  const frame = useThinkingFrame(stage === 'thinking');

  const text = typed.trim();
  const versions = asked && asked.text === text ? asked : null;
  const rows: PickRowItem[] = versions
    ? [
        ...(versions.versions ?? []).map((v, i) => ({
          key: `mera-${i}`,
          label: v.display,
          fromMera: true,
          onPress: () =>
            void choose({ statement: v.statement, skillId: v.skillId, display: v.display }),
          testID: `onboarding-fact-pick-${i}`,
        })),
        {
          key: 'own',
          label: t('onboarding.v2.options.asWritten', { text }),
          onPress: () => void choose({ statement: fillBlank(factTemplate, text), display: text }),
          testID: 'onboarding-fact-pick-own',
        },
      ]
    : [];

  const shown = stage === 'pick' ? typed : (choice?.display ?? '');

  return (
    <View style={[styles.root, frame]} testID="onboarding-facts">
      {later && answer ? (
        // The stored statement is English: it reads through translation, as on Profile.
        // A tap edits it: the pick comes back with the words, the old fact stays until Continue.
        <Pressable
          onPress={() => {
            const words = shownAnswer ?? answer.statement;
            const lead = factTemplate.split(BLANK_TOKEN)[0].trim();
            setReplacing(answer);
            setTyped(lead && words.startsWith(`${lead} `) ? words.slice(lead.length + 1) : words);
            setLater(false);
            setStage('pick');
          }}
          accessibilityRole="button"
          testID="onboarding-fact-answered"
        >
          <TranslatableDynamic
            text={answer.statement}
            style={{ ...styles.statement, color: colors.ink, ...dir.text }}
            failedGlyph="decorative"
            onDisplayChange={(d) => setShownAnswer(d.displayedText)}
          />
        </Pressable>
      ) : (
        <BlankSentence
          template={factTemplate}
          value={shown}
          onChangeText={setTyped}
          // Before Continue the picked fact stays editable: a tap deletes it, as Back does, and goes back to
          // the pick with the picked words in the blank.
          editable={stage === 'pick' || (stage === 'topics' && !later)}
          onFocus={() => {
            if (stage !== 'topics' || later) return;
            setTyped(choice?.display ?? typed);
            undo();
          }}
          fieldLabel={t('onboarding.v2.facts.field')}
          returnKeyType="done"
          onSubmitEditing={() => {
            askMera();
            Keyboard.dismiss();
          }}
          onBlur={askMera}
          testID="onboarding-fact"
        />
      )}
      {/* What people tell Mera, cycling, the same examples as an empty Profile (owner). */}
      {stage === 'pick' && !text && !later ? <ChatSample kind="profile" /> : null}
      {stage === 'pick' && versions ? (
        <PickList
          variant="inline"
          rows={rows}
          pending={versions.loading ? 3 : 0}
          testID="onboarding-fact-pick"
        />
      ) : null}
      {stage === 'topics' ? (
        <View style={styles.topics}>
          <Text style={[styles.faint, { color: colors.ink3 }, dir.text]}>
            {t('onboarding.v2.topics.line')}
          </Text>
          <Chips
            items={topics.topics.map((tp) => ({ key: tp.id, label: tp.text }))}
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
  // The Question size of the blank it stands in for.
  statement: { fontSize: 30, lineHeight: 45, fontWeight: '600' },
});
