// The fact ask page (boards 57, 57b, 59): "I ___", in three stages.
//   PICK      an empty blank shows the cycling profile examples (ChatSample). As the reader types (from 3
//             characters, about 500 ms after the last key; Return at once) Mera's versions (cleanFact) come
//             back as the chat's own fact card (owner: the same card and flow as chat), the reader's words
//             as written last unless Mera says a reading means the same. A home reading replaces the home on file (the country step's fact), so the
//             card asks Replace or Keep both. Nothing is saved until a tap; Skip saves nothing and keeps the
//             words.
//   THINKING  the card's commit saved the fact, which starts its topics and the feed sync (topics exist
//             only for a saved fact); Mera's mark shows until they land, at least 800 ms.
//   TOPICS    "Mera will track these" with the chat's topics card in its onboarding mode: chips that can be
//             deleted with Undo (never the last), and "Find more topics". If they failed, its retry, and
//             Continue still goes on (the fact is saved; its topics come with the next run).
// Editing the blank in TOPICS, or Back, deletes the fact just saved and returns to PICK with the words; a
// home it replaced is put back.
// A later visit (this page's slot holds a fact) shows the stored statement through translation, as on
// Profile, on TOPICS. A tap edits it; its replacement takes its place on Continue, the old fact goes then.
// Stored statements are English, as matching runs in English; "(as I wrote it)" stores the sentence as shown.
// The app's Add a fact sheet hosts this page too (`host="sheet"`): no page slot, never a later visit, and
// only PICK. Fill-in-the-blank starts stand in for the examples, and the card's Add closes the sheet; the
// new fact's card on Profile shows the rest.
import StateGlyph from '@/components/custom/state-glyph/StateGlyph';
import React, { useRef, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import ChatSample from '@/components/custom/floating-chat/ChatSample';
import ChatTopicsCard from '@/components/custom/floating-chat/ChatTopicsCard';
import { FactChoiceCard, type FactChoiceResolution } from '@/components/custom/floating-chat/FactChoiceCard';
import FactStarters, { useStarterStarts } from '@/components/custom/sheets/FactStarters';
import TranslatableDynamic from '@/components/custom/TranslatableDynamic';
import logger from '@/lib/logger';
import { isHomeEntry } from '@/lib/mera-harness/core/fact-normalise';
import { useColors } from '@/lib/theme/tokens';
import { toastManager } from '@/lib/toast-manager';

import { useCloseOnBack } from '../flow/back';
import { useContinue } from '../flow/continue';
import {
  deleteFact,
  isCountryStepFact,
  saveOnboardingFact,
  useFactTopicSuggestions,
  usePickSlots,
  useReadFacts,
  writeSlot,
} from '../flow/deps';
import { useOnboardingDirection } from '../flow/direction';
import type { StepProps } from '../flow/step-props';
import { useFactReadings } from '../flow/use-fact-readings';
import BlankSentence from '../parts/BlankSentence';
import AskChoiceCard from '@/components/custom/floating-chat/AskChoiceCard';
import ProtocolBadge from '../parts/ProtocolBadge';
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

// The onboarding flow passes every StepProps; the sheet only these.
type FactsStepProps = Pick<StepProps, 'counts' | 'nth' | 'onDone'> & Partial<StepProps> & { host?: 'onboarding' | 'sheet' };

export default function FactsStep({ counts, nth = 1, onDone, host = 'onboarding' }: FactsStepProps) {
  const inSheet = host === 'sheet';
  const { t } = useTranslation();
  const colors = useColors();
  const dir = useOnboardingDirection();
  const code = counts.country ?? '';
  const read = useReadFacts();
  const allStored = read ?? [];
  // The country step's fact is the country, not one of these pages' answers.
  const stored = allStored.filter(
    (f) => !isCountryStepFact({ statement: f.statement, questionnaireAttribute: f.attribute }, code || null),
  );
  const slot = nth === 2 ? 'fact2' : 'fact1';
  const held = usePickSlots()[slot];
  // Decided when the page opens: the live count rises with this page's own save.
  const [later] = useState(() => !inSheet && counts.facts >= nth);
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
  // Mera's question for a missing detail: two per fact at most, and a Skip hides it for those words.
  const [asked, setAsked] = useState(0);
  const [askSkippedFor, setAskSkippedFor] = useState<string | null>(null);

  // The second fact opens with "Let's add one more." (owner).
  const factTemplate = t(nth === 2 ? 'onboarding.v2.facts.sentenceMore' : 'onboarding.v2.facts.sentence');
  const text = typed.trim();
  const keepSaved = !editing;
  // A start on its own is no fact yet: Mera is not asked, and the starts stay.
  const starts = useStarterStarts();
  const startOnly = inSheet && (!text || starts.includes(text));
  const field = useRef<React.ComponentRef<typeof TextInput>>(null);
  const pickStarter = (value: string, cursor: number) => {
    setTyped(value);
    field.current?.focus();
    // After the new value has reached the native field.
    setTimeout(() => field.current?.setSelection?.(cursor, cursor), 0);
  };
  const matching = stage === 'pick' && text.length >= 2 && !startOnly;
  const shownFactId = keepSaved ? (answer?.id ?? null) : factId;
  const shownStatement = keepSaved ? answer?.statement : choice?.statement;
  const topics = useFactTopicSuggestions(shownFactId);

  // The text Mera is asked about at once (Return), without the typing pause.
  const [now, setNow] = useState<string | null>(null);
  const { loading, options, roles, landing, top } = useFactReadings({ text, asking: matching, now, country: counts.country, facts: allStored });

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
    if (inSheet) return onDone();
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

  // Reported by the topics card; a replaced fact's card reports false as it goes.
  const [findingMore, setFindingMore] = useState(false);
  // Hidden, not greyed, until the fact's topics are in (owner): an error still shows it, so nobody is stuck.
  const topicsIn = stage === 'topics' && topics.status !== 'loading' && !findingMore;
  useContinue(
    topicsIn && (keepSaved ? !!answer : factId !== null) ? { enabled: true, onPress: () => void confirm() } : null,
  );

  const showCard = matching && !loading && skippedFor !== text;
  const ask = showCard && asked < 2 && askSkippedFor !== text ? top?.ask : undefined;
  const skipLabel = t('factChoice.dismiss');
  // The answer joins the words, so the next reading writes it into the statement.
  const answerAsk = (option: string) => {
    if (option === skipLabel) return setAskSkippedFor(text);
    const next = `${text}, ${option}`;
    setAsked((n) => n + 1);
    setTyped(next);
    setNow(next);
  };
  // Owner: while Mera writes the card (the pause after typing, then the call), its mark stands in the card's place.
  const writingCard = matching && loading && skippedFor !== text;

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
            // Handing the same words in again brings a skipped card back.
            setSkippedFor(null);
            setNow(text);
            Keyboard.dismiss();
          }}
          ready={matching}
          testID="onboarding-fact"
          inputRef={field}
        />
      )}
      {/* What people tell Mera, cycling, the same examples as an empty Profile (owner). */}
      {inSheet ? (
        <FactStarters
          // Until the facts are read a home is unknown, and "I live in" would flash.
          hidden={!startOnly || !read}
          hasHome={allStored.some((f) => isHomeEntry({ statement: f.statement, questionnaire_attribute: f.attribute ?? '' }))}
          fieldLabel={t('onboarding.v2.facts.field')}
          onPick={pickStarter}
        />
      ) : stage === 'pick' && !text ? (
        <ChatSample />
      ) : null}
      {stage === 'pick' && !text ? <ProtocolBadge /> : null}
      {writingCard ? (
        <View
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={t('onboarding.v2.news.reading')}
          style={styles.writing}
          testID="onboarding-fact-writing"
        >
          <StateGlyph kind="sheet" size={56} color={colors.ink2} moving />
        </View>
      ) : null}
      {ask ? (
        <AskChoiceCard question={ask.question} options={[...ask.options, skipLabel]} answered={false} onSend={answerAsk} />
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
          onResolved={resolve(text, (statement) => roles[options.indexOf(statement)]?.skillId ?? undefined)}
        />
      ) : null}
      {stage === 'topics' ? (
        <View style={styles.topics}>
          <Text style={[styles.faint, { color: colors.ink3 }, dir.text]}>{t('onboarding.v2.topics.line')}</Text>
          {shownFactId && shownStatement ? (
            <ChatTopicsCard
              key={shownFactId}
              factId={shownFactId}
              factStatement={shownStatement}
              topicSkillId={keepSaved ? undefined : choice?.skillId}
              onboarding
              onFindingMoreChange={setFindingMore}
            />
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
  // The Question size of the blank it stands in for.
  statement: { fontSize: 30, lineHeight: 45, fontWeight: '600' },
});
