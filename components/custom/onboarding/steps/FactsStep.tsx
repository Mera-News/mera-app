// The fact ask page (boards 57, 57b, 59): "I ___", in three stages.
//   PICK      an empty blank shows the cycling profile examples (ChatSample). As the reader types (from 3
//             characters, about 500 ms after the last key; Return at once) Mera's versions (cleanFact) come
//             back as the chat's own fact card (owner: the same card and flow as chat), the reader's words
//             as written last. A home reading replaces the home on file (the country step's fact), so the
//             card asks Replace or Keep both. Nothing is saved until a tap; Skip saves nothing and keeps the
//             words.
//   THINKING  the card's commit saved the fact, which starts its topics and the feed sync (topics exist
//             only for a saved fact); Mera's mark shows until they land, at least 800 ms.
//   TOPICS    "Mera will track these" with the fact's topics, and Continue on. Under the chips, the chat's
//             "Find more topics" pill asks for more and says what it added. If they failed, a quiet retry,
//             and Continue still goes on (the fact is saved; its topics come with the next run).
// Editing the blank in TOPICS, or Back, deletes the fact just saved and returns to PICK with the words; a
// home it replaced is put back.
// A later visit (this page's slot holds a fact) shows the stored statement through translation, as on
// Profile, on TOPICS. A tap edits it; its replacement takes its place on Continue, the old fact goes then.
// Stored statements are English, as matching runs in English; "(as I wrote it)" stores the sentence as shown.
import { sentenceCase } from '@/components/custom/facts/sentence-case';
import MeraLogo from '@/components/custom/MeraLogo';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import ChatSample from '@/components/custom/floating-chat/ChatSample';
import { FactChoiceCard, type FactChoiceResolution } from '@/components/custom/floating-chat/FactChoiceCard';
import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import logger from '@/lib/logger';
import { useColors } from '@/lib/theme/tokens';
import { toastManager } from '@/lib/toast-manager';

import { useCloseOnBack } from '../flow/back';
import { useContinue } from '../flow/continue';
import { countryEnglish } from '../flow/country-name';
import {
  cleanFact,
  deleteFact,
  factChoiceFor,
  isCountryStepFact,
  saveOnboardingFact,
  useFactTopicSuggestions,
  useOnboardingModelReach,
  useOnboardingSuggest,
  usePickSlots,
  useStoredFacts,
  writeSlot,
} from '../flow/deps';
import { useOnboardingDirection } from '../flow/direction';
import type { StepProps } from '../flow/step-props';
import BlankSentence from '../parts/BlankSentence';
import Chips from '../parts/Chips';
import { MATCH_MIN_CHARS, MATCH_PAUSE_MS } from '../parts/PickList';
import ThinkingMark, { useThinkingDone, useThinkingFrame } from '../parts/ThinkingMark';

type Stage = 'pick' | 'thinking' | 'topics';
/** The fact the card saved. */
type Choice = { statement: string; skillId?: string };


/** Delete a fact this page saved, and put back the home it replaced. */
async function takeBack(id: string, home: { statement: string; attribute: string | null } | null): Promise<void> {
  try {
    await deleteFact(id);
    if (home) await saveOnboardingFact(home.statement, { attribute: home.attribute, skillId: 'topics/residence' });
  } catch (error) {
    logger.warn('[onboarding] fact not undone', { error: String(error) });
  }
}

export default function FactsStep({ counts, nth = 1, onDone }: StepProps) {
  const { t } = useTranslation();
  const colors = useColors();
  const dir = useOnboardingDirection();
  const reach = useOnboardingModelReach();
  const code = counts.country ?? '';
  const modelCountry = useMemo(() => (code ? { code, name: countryEnglish(code) } : null), [code]);
  const allStored = useStoredFacts();
  // The country step's fact is the country, not one of these pages' answers.
  const stored = allStored.filter((f) => !isCountryStepFact(f, code || null));
  const slot = nth === 2 ? 'fact2' : 'fact1';
  const held = usePickSlots()[slot];
  // Decided when the page opens: the live count rises with this page's own save.
  const [later] = useState(() => counts.facts >= nth);
  // The fact this page saved; save order only when no page recorded one (an older install).
  const answer = later ? (stored.find((f) => f.id === held) ?? (held ? undefined : stored[nth - 1])) : undefined;
  const [editing, setEditing] = useState(!later);
  // The saved statement as the reader sees it (translated), put back in the field when they edit it.
  const [shownAnswer, setShownAnswer] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage>(later ? 'topics' : 'pick');
  const [typed, setTyped] = useState('');
  const [choice, setChoice] = useState<Choice | null>(null);
  const [factId, setFactId] = useState<string | null>(null);
  // The home the card replaced, put back if the reader takes this fact back.
  const replaced = useRef<{ statement: string; attribute: string | null } | null>(null);
  // The words a Skip was for: the card stays away until they change.
  const [skippedFor, setSkippedFor] = useState<string | null>(null);

  // The second fact opens with "Let's add one more." (owner).
  const factTemplate = t(nth === 2 ? 'onboarding.v2.facts.sentenceMore' : 'onboarding.v2.facts.sentence');
  const text = typed.trim();
  const keepSaved = !editing;
  const matching = stage === 'pick' && text.length >= 2;
  const topics = useFactTopicSuggestions(keepSaved ? (answer?.id ?? null) : factId, keepSaved ? answer?.statement : choice?.statement);

  // As you type: about 500 ms after the last key, from 3 characters; Return asks at once. A newer ask
  // cancels the one in flight, so only the latest answer shows.
  const [now, setNow] = useState<string | null>(null);
  const cleanInput = useMemo(
    () => (matching && modelCountry && reach !== 'none' ? { typed: text, country: modelCountry } : null),
    [matching, modelCountry, reach, text],
  );
  const versions = useOnboardingSuggest(cleanFact, cleanInput, {
    minChars: MATCH_MIN_CHARS,
    debounceMs: now === text ? 0 : MATCH_PAUSE_MS,
  });

  const resolve = (forText: string, skillOf: (statement: string) => string | undefined) => async (r: FactChoiceResolution) => {
    if (r.outcome === 'failed') {
      toastManager.showError(t('onboarding.v2.facts.saveFailed'), '');
      return;
    }
    if (r.outcome === 'skipped') {
      setSkippedFor(forText);
      return;
    }
    if (!r.factId) return;
    if (typedNow.current.trim() !== forText) {
      // An edit came first: take the fact back now that it exists.
      await takeBack(r.factId, r.outcome === 'replaced' ? r.replaced : null);
      return;
    }
    Keyboard.dismiss();
    replaced.current = r.outcome === 'replaced' ? r.replaced : null;
    setChoice({ statement: r.statement, skillId: skillOf(r.statement) });
    setFactId(r.factId);
    setStage('thinking');
  };

  /** Back to PICK: the fact this visit saved goes (it was never confirmed with Continue). */
  const undo = () => {
    const id = factId;
    const home = replaced.current;
    replaced.current = null;
    setFactId(null);
    setChoice(null);
    setStage('pick');
    if (id) void takeBack(id, home);
  };
  useCloseOnBack(!keepSaved && stage !== 'pick', undo);

  const typedNow = useRef(typed);
  typedNow.current = typed;

  const thinkingDone = useThinkingDone(stage === 'thinking', factId !== null && topics.status !== 'loading');
  if (thinkingDone && stage === 'thinking') setStage('topics');

  const confirm = async () => {
    if (keepSaved) return onDone();
    if (!factId) return;
    await writeSlot(slot, factId);
    // An edited later visit: the old fact goes now that its replacement is confirmed.
    if (answer && answer.id !== factId) {
      await Promise.resolve(deleteFact(answer.id)).catch((error: unknown) =>
        logger.warn('[onboarding] replaced fact not removed', { error: String(error) }),
      );
    }
    onDone();
  };
  const frame = useThinkingFrame(stage === 'thinking');

  // "Find more topics", as in the chat: the line under the chips says what came of it.
  const [findingMore, setFindingMore] = useState(false);
  const [moreResult, setMoreResult] = useState<string | null>(null);
  // A new fact starts with no result line and no ask in flight.
  const [resultFor, setResultFor] = useState(factId);
  if (resultFor !== factId) {
    setResultFor(factId);
    setMoreResult(null);
    setFindingMore(false);
  }
  // The fact on screen now (undefined once the page is gone): an answer for another fact says nothing.
  const factNow = useRef<string | null | undefined>(factId);
  factNow.current = factId;
  useEffect(() => () => void (factNow.current = undefined), []);
  const moreLabel = topics.topics.length === 0 ? t('chatTopics.findTopics') : t('chatTopics.findMore');
  const findMore = async () => {
    if (findingMore) return;
    const askedFor = factId;
    setFindingMore(true);
    setMoreResult(null);
    const added = await topics.findMore(keepSaved ? undefined : choice?.skillId);
    if (factNow.current !== askedFor) return;
    const line = added === null ? t('chatTopics.moreFailed') : added > 0 ? t('chatTopics.added', { count: added }) : t('chatTopics.nothingNew');
    setFindingMore(false);
    setMoreResult(line);
    AccessibilityInfo.announceForAccessibility(line);
  };
  // Hidden, not greyed, until the fact's topics are in (owner): an error still shows it, so nobody is stuck.
  const topicsIn = stage === 'topics' && topics.status !== 'loading' && !findingMore;
  useContinue(
    topicsIn && (keepSaved ? !!answer : factId !== null) ? { enabled: true, onPress: () => void confirm() } : null,
  );

  // Mera's readings, then the words as written (owner: always on the card), each once.
  const own = sentenceCase(text);
  const readings = matching ? (versions.data ?? []) : [];
  const options = [...new Set([...readings.map((v) => v.statement), own])];
  const top = readings[0];
  const readingFor = (statement: string) => readings.find((v) => v.statement === statement);
  // Each row lands on its own: only a home reading carries the home key and the replace, and the reader's
  // words beside Mera's readings are a plain add (alone, they land as a reading would).
  const roles = options.map((o) => {
    const reading = readingFor(o);
    const landing =
      !reading && readings.length > 0
        ? false
        : factChoiceFor(o, allStored, { typed: text, skillId: reading?.skillId }).attribute !== null;
    return { landing, skillId: reading?.skillId ?? null, asTyped: !reading };
  });
  const homeRow = roles.findIndex((r) => r.landing);
  const landing =
    homeRow === -1
      ? { attribute: null, replacesFactId: null }
      : factChoiceFor(options[homeRow], allStored, { typed: text, skillId: roles[homeRow].skillId ?? undefined });
  const showCard = matching && !versions.loading && skippedFor !== text;
  // Owner: while Mera writes the card (the pause after typing, then the call), its mark stands in the card's place.
  const writingCard = matching && versions.loading && skippedFor !== text;

  return (
    <View style={[styles.root, frame]} testID="onboarding-facts">
      {keepSaved && answer ? (
        // A tap edits it: the field comes back with the words, the old fact stays until Continue.
        <Pressable
          onPress={() => {
            setTyped(shownAnswer ?? answer.statement);
            setEditing(true);
            setStage('pick');
          }}
          accessibilityRole="button"
          testID="onboarding-fact-answered"
        >
          <TranslatableDynamic
            text={answer.statement}
            textLanguage="en"
            style={{ ...styles.statement, color: colors.ink, ...dir.text }}
            failedGlyph="decorative"
            onDisplayChange={(d) => setShownAnswer(d.displayedText)}
          />
        </Pressable>
      ) : (
        <BlankSentence
          template={factTemplate}
          value={typed}
          onChangeText={(next) => {
            if (stage !== 'pick') undo();
            setTyped(next);
          }}
          fieldLabel={t('onboarding.v2.facts.field')}
          returnKeyType="done"
          onSubmitEditing={() => {
            setNow(text);
            Keyboard.dismiss();
          }}
          testID="onboarding-fact"
        />
      )}
      {/* What people tell Mera, cycling, the same examples as an empty Profile (owner). */}
      {stage === 'pick' && !text ? <ChatSample kind="profile" /> : null}
      {writingCard ? (
        <View
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={t('onboarding.v2.news.reading')}
          style={styles.writing}
          testID="onboarding-fact-writing"
        >
          <MeraLogo size={56} animated scrollCards />
        </View>
      ) : null}
      {showCard ? (
        <FactChoiceCard
          // A new answer is a new card: its selection starts on Mera's first reading.
          key={options.join('\n')}
          groupIndex={0}
          options={options}
          optionRoles={roles}
          questionnaireAttribute={landing.attribute}
          replacesFactId={landing.replacesFactId}
          topicSkillId={top?.skillId ?? null}
          onResolved={resolve(text, (statement) => readingFor(statement)?.skillId)}
        />
      ) : null}
      {stage === 'topics' ? (
        <View style={styles.topics}>
          <Text style={[styles.faint, { color: colors.ink3 }, dir.text]}>{t('onboarding.v2.topics.line')}</Text>
          {topics.status === 'error' ? (
            // Quiet: Continue stays on, and the fact's topics come with the next run anyway.
            <Pressable onPress={topics.retry} accessibilityRole="button" style={styles.retry} testID="onboarding-topics-retry">
              <Text style={[styles.faint, styles.retryText, { color: colors.ink2 }]}>{t('onboarding.v2.news.retry')}</Text>
            </Pressable>
          ) : (
            <Chips items={topics.topics.map((tp) => ({ key: tp.id, label: tp.text }))} testID="onboarding-topics" />
          )}
          {topics.status === 'ready' ? (
            <>
              {moreResult && !findingMore ? (
                <Text style={[styles.faint, { color: colors.ink2 }, dir.text]} testID="onboarding-topics-more-result">
                  {moreResult}
                </Text>
              ) : null}
              {/* The chat's optional pill: a thin neutral outline, a 44 pt frame around a ~30 pt pill. */}
              <Pressable
                onPress={() => void findMore()}
                disabled={findingMore}
                hitSlop={8}
                style={[styles.moreButton, dir.flip ? { alignSelf: dir.rtl ? 'flex-end' : 'flex-start' } : null]}
                accessibilityRole="button"
                accessibilityState={{ disabled: findingMore }}
                accessibilityLabel={findingMore ? t('chatTopics.findingMore') : moreLabel}
                testID="onboarding-topics-more"
              >
                <View style={[styles.morePill, { borderColor: colors.line }]}>
                  <Text style={[styles.moreText, { color: colors.ink3 }]}>{findingMore ? t('chatTopics.findingMore') : moreLabel}</Text>
                </View>
              </Pressable>
            </>
          ) : null}
        </View>
      ) : null}
      {stage === 'thinking' ? <ThinkingMark /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: 18 },
  writing: { alignItems: 'center', paddingVertical: 24 },
  topics: { gap: 12, paddingTop: 8 },
  faint: { fontSize: 14, lineHeight: 20 },
  retry: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  retryText: { textDecorationLine: 'underline' },
  moreButton: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  morePill: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  moreText: { fontSize: 13, lineHeight: 19 },
  // The Question size of the blank it stands in for.
  statement: { fontSize: 30, lineHeight: 45, fontWeight: '600' },
});
